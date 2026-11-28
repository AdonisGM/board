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
const listeners = new Set<(tool: ToolId) => void>()

export const tools = {
  get: (): ToolId => current,
  set(tool: ToolId): void {
    if (tool === current) return
    current = tool
    for (const fn of listeners) fn(tool)
  },
  subscribe(fn: (tool: ToolId) => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}
