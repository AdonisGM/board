import type { HtmlElement } from './types'

// An embed may ask the app for a viewer it carries instead of holding code of
// its own (FORMAT.md, section 8.8). A BPMN diagram is the one kind so far: the
// page is only the mark and a line for apps without the viewer, and the state
// holds the diagram's XML, { "bpmn": "<definitions …>" }.

export const BPMN_EMBED_HTML =
  '<meta name="board-embed" content="bpmn">\n<p style="font:14px system-ui,sans-serif;color:#6b6b6b;margin:12px">A BPMN diagram, drawn by Board 1.8 and later.</p>'

const BPMN_MARK = /<meta\s+name=["']board-embed["']\s+content=["']bpmn["']/i

export const isBpmnEmbed = (el: HtmlElement): boolean => BPMN_MARK.test(el.html)

export function bpmnOf(el: HtmlElement): string {
  const state = el.state as { bpmn?: unknown } | null | undefined
  return typeof state?.bpmn === 'string' ? state.bpmn : ''
}
