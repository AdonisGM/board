import { embedKind, latexOf } from '../format/embed-kinds'
import { documentStore } from '../model/document'
import { editor } from '../model/editor'
import { askEmbed } from './dialogs'
import { frameFor, scaleIn } from './latex-embed'
import { canEdit } from './select-tool'

// Changing a formula, from its button or a double-click. Its frame keeps its
// corner and takes the new formula's shape, drawn as large as the old one was.
export async function editFormula(id: string): Promise<void> {
  const before = documentStore.get().doc?.board.elements[id]
  if (before?.type !== 'html' || embedKind(before) !== 'latex') return
  const old = latexOf(before)
  const input = await askEmbed({ kind: 'latex', text: old })
  if (input?.kind !== 'latex' || input.formula.latex === old) return
  const oldSize = old ? await import('../render/latex').then(({ measureLatex }) => measureLatex(old)).catch(() => null) : null
  // The board may have changed while the dialog was open.
  const el = documentStore.get().doc?.board.elements[id]
  if (el?.type !== 'html' || el.locked || !canEdit()) return
  const size = frameFor(input.formula, oldSize ? scaleIn(el, oldSize) : undefined)
  editor.transact('Edit formula', (tx) => tx.set(id, { state: { latex: input.formula.latex }, ...size, updatedAt: new Date().toISOString() }))
}
