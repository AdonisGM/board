import type { Element } from '../format/types'
import type { ToolId } from '../model/tools'

// The style each creation tool gives what it draws: a fill, a text size, an arrow
// route… Set from the properties bar while the tool is picked, kept in the browser.

export type ToolStyle = Record<string, unknown>

const KEY = 'board.toolStyles'

// The tools whose style can be set before drawing.
export const STYLED_TOOLS: ToolId[] = ['toolNote', 'toolShape', 'toolText', 'toolSection', 'toolArrow', 'toolPen', 'toolTable']

function read(): Partial<Record<ToolId, ToolStyle>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<ToolId, ToolStyle>>
  } catch {
    return {}
  }
}

let styles = read()
const listeners = new Set<() => void>()

export const toolStyles = {
  get: (tool: ToolId): ToolStyle => styles[tool] ?? {},
  // Merges a patch in; undefined values go back to the default.
  set(tool: ToolId, patch: ToolStyle): void {
    const next = { ...styles[tool] }
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete next[key]
      else next[key] = value
    }
    styles = { ...styles, [tool]: next }
    try {
      localStorage.setItem(KEY, JSON.stringify(styles))
    } catch {
      // Without storage the choice lasts until the page closes.
    }
    for (const fn of listeners) fn()
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

// The fields a new element takes from its tool's style; anything else in the
// stored style is ignored, so an old or hand-edited entry cannot break an element.
const FIELDS: Partial<Record<ToolId, string[]>> = {
  toolNote: ['color', 'size', 'textAlign'],
  toolShape: ['kind', 'color', 'size', 'textAlign'],
  toolText: ['color', 'size', 'textAlign'],
  toolSection: ['color'],
  toolArrow: ['color', 'route', 'heads', 'dash', 'width'],
  toolPen: ['color', 'width'],
  toolTable: ['size', 'textAlign'],
}

export function styleFor(tool: ToolId): ToolStyle {
  const style = toolStyles.get(tool)
  const out: ToolStyle = {}
  for (const key of FIELDS[tool] ?? []) if (style[key] !== undefined) out[key] = style[key]
  return out
}

// A stand-in element showing what the tool will draw, for the properties bar to read.
export function sampleFor(tool: ToolId): Element | null {
  const base = { id: 'tool', x: 0, y: 0, w: 100, h: 100 }
  const style = styleFor(tool)
  switch (tool) {
    case 'toolNote':
      return { ...base, type: 'shape', kind: 'note', ...style } as Element
    case 'toolShape':
      return { ...base, type: 'shape', kind: 'rounded', ...style } as Element
    case 'toolText':
      return { ...base, type: 'text', text: '', ...style } as Element
    case 'toolSection':
      return { ...base, type: 'container', title: '', ...style } as Element
    case 'toolArrow':
      return { ...base, type: 'arrow', from: [0, 0], to: [100, 0], ...style } as Element
    case 'toolPen':
      return { ...base, type: 'stroke', points: [0, 0, 100, 0], color: 'ink', width: 3, ...style } as Element
    case 'toolTable':
      return { ...base, type: 'table', cols: {}, rows: {}, ...style } as Element
    default:
      return null
  }
}
