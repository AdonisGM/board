import type { Point } from '../geometry/bounds'
import type { Element, HtmlElement } from '../format/types'
import { FORMULA_MARGIN as PAD, LATEX_EMBED_HTML } from '../format/embed-kinds'
import { t } from '../ui/i18n'

// A formula on the board, drawn in a frame by KaTeX (render/latex.ts): an html
// element whose state holds the LaTeX.

// `w` and `h`: the formula's own size, before its frame scales it.
export type Formula = { latex: string; w: number; h: number }

// How large a new formula is drawn, against its own size.
export const FORMULA_SCALE = 1.25

// Delimiters copied along with the formula are not part of it.
export function stripDelimiters(text: string): string {
  const s = text.trim()
  const m = /^\$\$([\s\S]*)\$\$$/.exec(s) ?? /^\\\[([\s\S]*)\\\]$/.exec(s) ?? /^\\\(([\s\S]*)\\\)$/.exec(s) ?? /^\$([^$]+)\$$/.exec(s)
  return (m ? m[1] : s).trim()
}

// The formula and its size, or why it cannot be drawn.
export async function readLatex(text: string): Promise<{ formula: Formula } | { error: string }> {
  const latex = stripDelimiters(text)
  if (!latex) return { error: t.insert.latexEmpty }
  const { renderLatex, latexError, measureLatex } = await import('../render/latex')
  try {
    renderLatex(latex)
  } catch (e) {
    return { error: `${t.insert.latexInvalid} ${latexError(e)}` }
  }
  const size = await measureLatex(latex)
  return { formula: { latex, w: size?.w ?? 160, h: size?.h ?? 40 } }
}

// The frame that shows a formula `scale` times its size.
export function frameFor(formula: Formula, scale = FORMULA_SCALE): { w: number; h: number } {
  return { w: Math.max(64, Math.round(formula.w * scale + 2 * PAD)), h: Math.max(48, Math.round(formula.h * scale + 2 * PAD)) }
}

// How large a frame shows a formula of this size: what it keeps when the formula changes.
export function scaleIn(el: HtmlElement, size: { w: number; h: number }): number {
  const k = Math.min((el.w - 2 * PAD) / size.w, (el.h - 2 * PAD) / size.h)
  return Number.isFinite(k) && k > 0 ? k : FORMULA_SCALE
}

export function latexElement(id: string, formula: Formula, centre: Point, at: string): Element {
  const { w, h } = frameFor(formula)
  return {
    id,
    type: 'html',
    x: Math.round(centre.x - w / 2),
    y: Math.round(centre.y - h / 2),
    w,
    h,
    html: LATEX_EMBED_HTML,
    state: { latex: formula.latex },
    createdAt: at,
    updatedAt: at,
  }
}
