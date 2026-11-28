export const TOOL_IDS = [
  'toolSelect',
  'toolHand',
  'toolNote',
  'toolShape',
  'toolText',
  'toolSection',
  'toolArrow',
  'toolPen',
  'toolImage',
  'toolTable',
  'toolEmbed',
  'toolLink',
  'toolSticker',
  'toolComment',
] as const

export type ToolId = (typeof TOOL_IDS)[number]

let current: ToolId = 'toolSelect'
// A held tool stays picked after it draws, until another tool is picked.
let held = false
const listeners = new Set<(tool: ToolId) => void>()
const emit = () => {
  for (const fn of listeners) fn(current)
}

export const tools = {
  get: (): ToolId => current,
  held: (): boolean => held,
  set(tool: ToolId): void {
    if (tool === current) return
    current = tool
    held = false
    emit()
  },
  // Picks a tool and keeps it after each use, like double-clicking a tool in most drawing apps.
  hold(tool: ToolId): void {
    current = tool
    held = tool !== 'toolSelect' && tool !== 'toolHand'
    emit()
  },
  // After a tool has drawn something: back to Select, unless the tool is held.
  done(): void {
    if (!held) tools.set('toolSelect')
  },
  subscribe(fn: (tool: ToolId) => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}
