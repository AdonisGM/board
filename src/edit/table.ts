import type { Element } from '../format/types'

// Table structure edits. Each returns a patch for the table element (or null when
// the edit is not possible), keeping spans, fills and heat in step with the rows
// and columns that remain.

export type Table = Extract<Element, { type: 'table' }>
type Patch = Record<string, unknown>

export const MIN_COL = 40
const ROW = 'r'
const COL = 'c'

const sorted = (map: Record<string, { at: number }>) =>
  Object.entries(map)
    .sort((a, b) => a[1].at - b[1].at)
    .map(([id]) => id)

export const rowIds = (t: Table) => sorted(t.rows)
export const colIds = (t: Table) => sorted(t.cols)

function freshId(map: Record<string, unknown>, prefix: string): string {
  for (let n = Object.keys(map).length + 1; ; n++) if (!(`${prefix}-${n}` in map)) return `${prefix}-${n}`
}

const width = (cols: Table['cols']) => Object.values(cols).reduce((sum, c) => sum + c.w, 0)
const orEmpty = <T>(value: T[] | undefined) => (value && value.length ? value : undefined)

// Adds a row after `after` (at the end without one). Spans that run across the gap grow.
export function insertRow(t: Table, after?: string): { patch: Patch; id: string } {
  const order = rowIds(t)
  const id = freshId(t.rows, ROW)
  const at = after && order.includes(after) ? order.indexOf(after) + 1 : order.length
  order.splice(at, 0, id)
  const rows: Table['rows'] = {}
  order.forEach((r, i) => (rows[r] = r === id ? { at: i, cells: {} } : { ...t.rows[r], at: i }))
  const spans = t.spans?.map((s) => {
    const start = order.indexOf(s.row)
    return start < at && start + s.rows > at ? { ...s, rows: s.rows + 1 } : s
  })
  return { patch: { rows, spans: orEmpty(spans) }, id }
}

export function insertCol(t: Table, after?: string, w = 120): { patch: Patch; id: string } {
  const order = colIds(t)
  const id = freshId(t.cols, COL)
  const at = after && order.includes(after) ? order.indexOf(after) + 1 : order.length
  order.splice(at, 0, id)
  const cols: Table['cols'] = {}
  order.forEach((c, i) => (cols[c] = c === id ? { at: i, w } : { ...t.cols[c], at: i }))
  const spans = t.spans?.map((s) => {
    const start = order.indexOf(s.col)
    return start < at && start + s.cols > at ? { ...s, cols: s.cols + 1 } : s
  })
  return { patch: { cols, spans: orEmpty(spans), w: width(cols) }, id }
}

// Removes a row and everything that refers to it. The last row stays.
export function deleteRow(t: Table, row: string): Patch | null {
  const order = rowIds(t)
  const index = order.indexOf(row)
  if (index < 0 || order.length <= 1) return null
  const rows = { ...t.rows }
  delete rows[row]
  const fills = t.fills ? { ...t.fills } : undefined
  if (fills) delete fills[row]
  // A span that starts on the row goes; one that only runs through it gets shorter.
  const spans = t.spans
    ?.filter((s) => s.row !== row)
    .map((s) => {
      const start = order.indexOf(s.row)
      return start < index && start + s.rows > index ? { ...s, rows: s.rows - 1 } : s
    })
    .filter((s) => s.rows > 1 || s.cols > 1)
  const heat = t.heat?.axis === 'row' && t.heat.id === row ? undefined : t.heat
  return { rows, fills: fills && Object.keys(fills).length ? fills : undefined, spans: orEmpty(spans), heat }
}

export function deleteCol(t: Table, col: string): Patch | null {
  const order = colIds(t)
  const index = order.indexOf(col)
  if (index < 0 || order.length <= 1) return null
  const cols = { ...t.cols }
  delete cols[col]
  const rows: Table['rows'] = {}
  for (const [id, r] of Object.entries(t.rows)) {
    const cells = { ...r.cells }
    delete cells[col]
    rows[id] = { ...r, cells }
  }
  let fills: Table['fills'] | undefined
  if (t.fills) {
    fills = {}
    for (const [rowId, byCol] of Object.entries(t.fills)) {
      const rest = { ...byCol }
      delete rest[col]
      if (Object.keys(rest).length) fills[rowId] = rest
    }
  }
  const spans = t.spans
    ?.filter((s) => s.col !== col)
    .map((s) => {
      const start = order.indexOf(s.col)
      return start < index && start + s.cols > index ? { ...s, cols: s.cols - 1 } : s
    })
    .filter((s) => s.rows > 1 || s.cols > 1)
  const heat = t.heat?.axis === 'col' && t.heat.id === col ? undefined : t.heat
  return { cols, rows, fills: fills && Object.keys(fills).length ? fills : undefined, spans: orEmpty(spans), heat, w: width(cols) }
}

export function resizeCol(t: Table, col: string, w: number): Patch {
  const cols = { ...t.cols, [col]: { ...t.cols[col], w: Math.max(MIN_COL, Math.round(w)) } }
  return { cols, w: width(cols) }
}

// Every column scaled together, for resizing the whole table from its frame.
export function scaleCols(t: Table, factor: number): Patch {
  const cols: Table['cols'] = {}
  for (const [id, c] of Object.entries(t.cols)) cols[id] = { ...c, w: Math.max(MIN_COL, Math.round(c.w * factor)) }
  return { cols, w: width(cols) }
}
