import { documentStore } from '../model/document'
import { editor } from '../model/editor'

// The ids of the selected elements on the current page.
let selected = new Set<string>()
const listeners = new Set<() => void>()

const emit = () => {
  for (const fn of listeners) fn()
}

export const selection = {
  get: (): ReadonlySet<string> => selected,
  ids: (): string[] => [...selected],
  has: (id: string) => selected.has(id),
  set(ids: Iterable<string>): void {
    const next = new Set(ids)
    if (next.size === selected.size && [...next].every((id) => selected.has(id))) return
    selected = next
    emit()
  },
  add(ids: Iterable<string>): void {
    selection.set([...selected, ...ids])
  },
  remove(ids: Iterable<string>): void {
    const drop = new Set(ids)
    selection.set([...selected].filter((id) => !drop.has(id)))
  },
  clear(): void {
    selection.set([])
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

// A new board or page starts with nothing selected; deleted elements leave the selection.
let lastDoc: unknown = null
let lastPage: string | null = null
documentStore.subscribe(() => {
  const { doc, pageId } = documentStore.get()
  if (doc === lastDoc && pageId === lastPage) return
  lastDoc = doc
  lastPage = pageId
  selection.clear()
})
editor.subscribe(() => {
  const board = documentStore.get().doc?.board
  if (board && selection.ids().some((id) => !board.elements[id])) selection.set(selection.ids().filter((id) => board.elements[id]))
})
