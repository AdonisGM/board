import type { Board, Element } from './types'
import { embedKind, latexOf } from './embed-kinds'
import { hrefKind } from './links'
import { plainText } from './markdown'
import { emptyBoard, hexColor, idMaker, num, parentsFirst, type RawBoard, type RawElement } from './import/shared'

// JSON Canvas 1.0 (jsoncanvas.org), the open format of Obsidian Canvas. A canvas
// is one page of cards (text, file, link and group nodes) joined by edges.

type CanvasNode = {
  id: string
  type: 'text' | 'file' | 'link' | 'group'
  x: number
  y: number
  width: number
  height: number
  color?: string
  text?: string
  file?: string
  url?: string
  label?: string
}
type CanvasEdge = {
  id: string
  fromNode: string
  toNode: string
  fromSide?: string
  toSide?: string
  fromEnd?: 'none' | 'arrow'
  toEnd?: 'none' | 'arrow'
  color?: string
  label?: string
}
export type JsonCanvas = { nodes?: CanvasNode[]; edges?: CanvasEdge[] }

// The six preset colours: red, orange, yellow, green, cyan, purple.
const FILL_OF_PRESET: Record<string, string> = { '1': 'pink', '2': 'peach', '3': 'yellow', '4': 'green', '5': 'blue', '6': 'purple' }
const INK_OF_PRESET: Record<string, string> = { '1': 'terracotta', '2': 'terracotta', '3': 'ink', '4': 'green', '5': 'blue', '6': 'purple' }
const PRESET_OF_FILL: Record<string, string> = { pink: '1', peach: '2', yellow: '3', green: '4', blue: '5', purple: '6' }
const PRESET_OF_INK: Record<string, string> = { terracotta: '1', green: '4', blue: '5', purple: '6' }
const SIDES = new Set(['top', 'right', 'bottom', 'left'])

export const isJsonCanvas = (value: unknown): value is JsonCanvas =>
  typeof value === 'object' &&
  value !== null &&
  !('format' in value) &&
  !('type' in value) &&
  (Array.isArray((value as JsonCanvas).nodes) || Array.isArray((value as JsonCanvas).edges))

export function importCanvas(canvas: JsonCanvas, title: string): RawBoard {
  const board = emptyBoard(title)
  const id = idMaker('n')
  const nodes = (canvas.nodes ?? []).filter((n) => n && typeof n === 'object')
  const els: RawElement[] = []
  const fill = (c?: string) => (c ? (FILL_OF_PRESET[c] ?? hexColor(c)) : undefined)
  const ink = (c?: string) => (c ? (INK_OF_PRESET[c] ?? hexColor(c)) : undefined)

  // Groups first, so they sit under what they hold.
  for (const n of [...nodes].sort((a, b) => Number(b.type === 'group') - Number(a.type === 'group'))) {
    const box = { x: num(n.x), y: num(n.y), w: Math.max(1, num(n.width, 240)), h: Math.max(1, num(n.height, 120)) }
    const nid = id(n.id)
    if (n.type === 'group') {
      els.push({ id: nid, type: 'container', ...box, title: n.label ?? '', color: fill(n.color) })
    } else if (n.type === 'link' && n.url && hrefKind(n.url) === 'external') {
      let host = n.url
      try {
        host = new URL(n.url).hostname.replace(/^www\./, '')
      } catch {
        // Kept as written.
      }
      els.push({ id: nid, type: 'link', ...box, title: host, href: n.url })
    } else {
      // Text cards keep their Markdown; a file card shows its path, since the file itself is not in the canvas.
      const text = n.type === 'file' ? `📄 ${n.file ?? ''}` : n.type === 'link' ? (n.url ?? '') : (n.text ?? '')
      els.push({ id: nid, type: 'shape', kind: 'rounded', ...box, text, color: fill(n.color) ?? 'white', textAlign: 'left' })
    }
  }
  // A node lies in the smallest group that holds it whole.
  const groups = els.filter((e) => e.type === 'container')
  for (const el of els) {
    const inside = groups.filter((g) => g !== el && num(el.x) >= num(g.x) && num(el.y) >= num(g.y) && num(el.x) + num(el.w) <= num(g.x) + num(g.w) && num(el.y) + num(el.h) <= num(g.y) + num(g.h))
    inside.sort((a, b) => num(a.w) * num(a.h) - num(b.w) * num(b.h))
    if (inside[0]) el.parent = inside[0].id
  }
  const byNode = new Set(els.map((e) => e.id))
  for (const e of canvas.edges ?? []) {
    const from = id(e.fromNode)
    const to = id(e.toNode)
    if (!byNode.has(from) || !byNode.has(to)) continue
    const heads = [e.fromEnd === 'arrow' ? 'arrow' : 'none', e.toEnd === 'none' ? 'none' : 'arrow']
    els.push({
      id: id(e.id || `${e.fromNode}-${e.toNode}`),
      type: 'arrow',
      from,
      to,
      fromSide: SIDES.has(e.fromSide ?? '') ? e.fromSide : undefined,
      toSide: SIDES.has(e.toSide ?? '') ? e.toSide : undefined,
      route: 'curve',
      heads: heads[0] === 'none' && heads[1] === 'arrow' ? undefined : heads,
      color: ink(e.color),
      label: e.label || undefined,
    })
  }
  for (const el of els) {
    for (const [k, v] of Object.entries(el)) if (v === undefined) delete el[k]
    board.elements[el.id] = el
  }
  board.pages[0].order = parentsFirst(
    els.map((e) => e.id),
    board.elements,
  )
  return board
}

// Writes one page (or the given elements of it) as JSON Canvas. Things the format
// cannot hold are kept as near as it allows: tables and embeds become text cards,
// arrows need a card at both ends, and pen strokes are left out.
export function exportCanvas(board: Board, pageId: string, only?: Set<string>): { canvas: JsonCanvas; skipped: number } {
  const page = board.pages.find((p) => p.id === pageId)
  const nodes: CanvasNode[] = []
  const edges: CanvasEdge[] = []
  let skipped = 0
  const box = (el: Element) => ({ x: Math.round(el.x ?? 0), y: Math.round(el.y ?? 0), width: Math.round(el.w ?? 0), height: Math.round(el.h ?? 0) })
  const preset = (c: string | undefined, table: Record<string, string>) => (c ? (table[c] ?? (c.startsWith('#') ? c : undefined)) : undefined)
  const ids = (page?.order ?? []).filter((id) => !only || only.has(id))
  const asNode = new Set<string>()

  for (const id of ids) {
    const el = board.elements[id]
    if (!el) continue
    let node: CanvasNode | null = null
    switch (el.type) {
      case 'shape':
        node = { id, type: 'text', ...box(el), text: el.text ?? '', color: preset(el.color, PRESET_OF_FILL) }
        break
      case 'text':
        node = { id, type: 'text', ...box(el), text: el.text, color: preset(el.color, PRESET_OF_INK) }
        break
      case 'container':
        node = { id, type: 'group', ...box(el), label: el.title || undefined, color: preset(el.color, PRESET_OF_FILL) }
        break
      case 'link':
        node = hrefKind(el.href) === 'external' ? { id, type: 'link', ...box(el), url: el.href } : { id, type: 'text', ...box(el), text: `**${el.title}**` }
        break
      case 'table': {
        const cols = Object.entries(el.cols).sort((a, b) => a[1].at - b[1].at).map(([c]) => c)
        const rows = Object.entries(el.rows).sort((a, b) => a[1].at - b[1].at).map(([, r]) => r)
        const line = (cells: string[]) => `| ${cells.map((c) => plainText(c).replace(/\|/g, '\\|')).join(' | ')} |`
        const text = rows.map((r, i) => line(cols.map((c) => r.cells[c] ?? '')) + (i === 0 ? `\n${line(cols.map(() => '---'))}` : '')).join('\n')
        node = { id, type: 'text', ...box(el), text }
        break
      }
      case 'image':
        node = { id, type: 'text', ...box(el), text: el.alt ? `🖼 ${el.alt}` : '🖼' }
        break
      case 'html':
        // A formula stays one where Markdown reads LaTeX between $$.
        node = { id, type: 'text', ...box(el), text: embedKind(el) === 'latex' ? `$$\n${latexOf(el)}\n$$` : '‹HTML›' }
        break
      case 'sticker':
        node = { id, type: 'text', ...box(el), text: el.emoji }
        break
      default:
        break
    }
    if (node) {
      for (const [k, v] of Object.entries(node)) if (v === undefined) delete (node as Record<string, unknown>)[k]
      nodes.push(node)
      asNode.add(id)
    } else if (el.type !== 'arrow') skipped++
  }
  for (const id of ids) {
    const el = board.elements[id]
    if (el?.type !== 'arrow') continue
    if (typeof el.from !== 'string' || typeof el.to !== 'string' || !asNode.has(el.from) || !asNode.has(el.to)) {
      skipped++
      continue
    }
    const [start, end] = el.heads ?? ['none', 'arrow']
    const edge: CanvasEdge = {
      id,
      fromNode: el.from,
      toNode: el.to,
      fromSide: el.fromSide && el.fromSide !== 'auto' ? el.fromSide : undefined,
      toSide: el.toSide && el.toSide !== 'auto' ? el.toSide : undefined,
      fromEnd: start === 'none' ? undefined : 'arrow',
      toEnd: end === 'none' ? 'none' : undefined,
      color: preset(el.color, PRESET_OF_INK),
      label: el.label || undefined,
    }
    for (const [k, v] of Object.entries(edge)) if (v === undefined) delete (edge as Record<string, unknown>)[k]
    edges.push(edge)
  }
  return { canvas: { nodes, edges }, skipped }
}
