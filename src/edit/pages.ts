import type { Board } from '../format/types'
import { newId, type Transaction } from '../model/editor'
import { deleteElements } from './ops'

// Page edits. Each runs inside a transaction, so it is one undo step.

export function addPage(tx: Transaction, title: string, index = tx.board.pages.length): string {
  const id = newId(tx.board, 'p')
  tx.editPages((pages) => pages.splice(index, 0, { id, title, order: [] }))
  return id
}

export function renamePage(tx: Transaction, pageId: string, title: string): void {
  const next = title.trim()
  if (!next) return
  tx.editPages((pages) => {
    const page = pages.find((p) => p.id === pageId)
    if (page && page.title !== next) page.title = next
  })
}

// Moves a page to `index` in the final list.
export function movePage(tx: Transaction, pageId: string, index: number): void {
  const from = tx.board.pages.findIndex((p) => p.id === pageId)
  if (from < 0) return
  const to = Math.max(0, Math.min(tx.board.pages.length - 1, index))
  if (from === to) return
  tx.editPages((pages) => {
    const [page] = pages.splice(from, 1)
    pages.splice(to, 0, page)
  })
}

const pageHolding = (board: Board, id: string) => board.pages.find((p) => p.order.includes(id))?.id

// Removes a page with everything on it. Comments on the page go too, and links to
// the page lose their target: link cards are removed, other elements lose the link.
// The last page cannot be removed.
export function deletePage(tx: Transaction, pageId: string): boolean {
  const board = tx.board
  const page = board.pages.find((p) => p.id === pageId)
  if (!page || board.pages.length <= 1) return false
  deleteElements(tx, [...page.order], pageId)
  for (const [id, comment] of Object.entries(board.comments)) {
    if ('page' in comment.at && comment.at.page === pageId) tx.setComment(id, null)
  }
  const cards = new Map<string, string[]>()
  for (const el of Object.values(board.elements)) {
    if (el.href !== `#${pageId}`) continue
    if (el.type !== 'link') {
      tx.set(el.id, { href: undefined })
      continue
    }
    const holder = pageHolding(board, el.id)
    if (holder) cards.set(holder, [...(cards.get(holder) ?? []), el.id])
  }
  for (const [holder, ids] of cards) deleteElements(tx, ids, holder)
  tx.editPages((pages) => pages.splice(pages.findIndex((p) => p.id === pageId), 1))
  return true
}
