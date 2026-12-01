import type { HtmlElement } from './types'

// An embed may ask the app for a viewer it carries instead of holding code of
// its own (FORMAT.md, section 8.8). The page is only the mark and a line for
// apps without the viewer; the state holds what the viewer shows:
// - bpmn: a BPMN diagram's XML, { "bpmn": "<definitions …>" }
// - latex: a formula in LaTeX, { "latex": "e^{i\\pi} + 1 = 0" }

export type EmbedKind = 'bpmn' | 'latex'

const note = (text: string) => `<p style="font:14px system-ui,sans-serif;color:#6b6b6b;margin:12px">${text}</p>`

export const BPMN_EMBED_HTML = `<meta name="board-embed" content="bpmn">\n${note('A BPMN diagram, drawn by Board 1.8 and later.')}`
export const LATEX_EMBED_HTML = `<meta name="board-embed" content="latex">\n${note('A formula in LaTeX, drawn by Board 1.9 and later.')}`

// The margin a formula's frame keeps around it.
export const FORMULA_MARGIN = 12

const MARK = /<meta\s+name=["']board-embed["']\s+content=["']([a-z]+)["']/i

export function embedKind(el: HtmlElement): EmbedKind | null {
  const kind = MARK.exec(el.html)?.[1].toLowerCase()
  return kind === 'bpmn' || kind === 'latex' ? kind : null
}

const stateText = (el: HtmlElement, key: string): string => {
  const state = el.state as Record<string, unknown> | null | undefined
  const value = typeof state === 'object' && state !== null ? state[key] : undefined
  return typeof value === 'string' ? value : ''
}

export const bpmnOf = (el: HtmlElement): string => stateText(el, 'bpmn')
export const latexOf = (el: HtmlElement): string => stateText(el, 'latex')
