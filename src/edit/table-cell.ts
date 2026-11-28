import { selection } from './selection'

// The table cell last clicked or edited. Row and column edits in the properties
// bar act on it; it is forgotten when its table is no longer the selection.

export type CurrentCell = { id: string; row: string; col: string }

let current: CurrentCell | null = null
const listeners = new Set<() => void>()
const emit = () => {
  for (const fn of listeners) fn()
}

export const tableCell = {
  get: () => current,
  set(cell: CurrentCell | null): void {
    if (cell?.id === current?.id && cell?.row === current?.row && cell?.col === current?.col) return
    current = cell
    emit()
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

selection.subscribe(() => {
  const ids = selection.ids()
  if (current && (ids.length !== 1 || ids[0] !== current.id)) tableCell.set(null)
})
