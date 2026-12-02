import type { Seal } from '../format/crypt'
import type { Board, Element } from '../format/types'
import { SECTION_TITLE_BAND, rotatedBounds, union, type Rect } from '../geometry/bounds'
import { routeOnBoard } from './arrow-slots'
import { camera, type Camera } from './camera'
import { editor, type Change } from './editor'

export type OpenDocument = {
  board: Board
  name: string
  // Files from a zipped board, keyed by their path in the zip.
  files: Record<string, Uint8Array>
  readOnly: boolean
  // Size of the file in bytes as opened, or of the serialized board when it has never been saved.
  size: number
  saved: boolean
  // Where the board is saved; only browsers with File System Access give one.
  handle?: FileSystemFileHandle | null
  // The file's last-modified time (ms) when this app last read or wrote it, to
  // notice when something else has changed it since.
  modified?: number
  // How many damaged entries were left out on load; the first save over the original asks first.
  dropped?: number
  // The key of a board locked with a password: saves and drafts are encrypted with it.
  seal?: Seal
}

type State = { doc: OpenDocument | null; pageId: string | null }

const state: State = { doc: null, pageId: null }
const listeners = new Set<() => void>()
// The camera of each page visited in this session, so switching back returns to the same view.
const pageCameras = new Map<string, Camera>()

const emit = () => {
  for (const fn of listeners) fn()
}

export const documentStore = {
  get: () => state,
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

export function elementBox(el: Element): Rect | null {
  if (el.type === 'arrow') return null
  return { x: el.x, y: el.y, w: el.w, h: el.h }
}

// Everything an element draws, in world units: rotation, a section's title band and an arrow's route.
export function elementBounds(board: Board, el: Element): Rect | null {
  if (el.type === 'arrow') {
    return routeOnBoard(board, el)?.bounds ?? null
  }
  const box = { x: el.x, y: el.y, w: el.w, h: el.h }
  if (el.type === 'container') return { ...box, y: box.y - SECTION_TITLE_BAND, h: box.h + SECTION_TITLE_BAND }
  return rotatedBounds(box, el.rotation)
}

export function pageBounds(board: Board, pageId: string): Rect | null {
  const page = board.pages.find((p) => p.id === pageId)
  if (!page) return null
  return union(page.order.flatMap((id) => elementBounds(board, board.elements[id]) ?? []))
}

export function pageOf(board: Board, id: string): string | null {
  return board.pages.find((p) => p.order.includes(id))?.id ?? null
}

export function currentBounds(): Rect | null {
  const { doc, pageId } = state
  return doc && pageId ? pageBounds(doc.board, pageId) : null
}

export function openDocument(doc: OpenDocument): void {
  // A board opens in the editor's starting state, 0; it matches the file when it came from one unchanged.
  savedState = doc.saved ? 0 : null
  outOfBand = false
  state.doc = doc
  state.pageId = doc.board.pages[0].id
  pageCameras.clear()
  camera.clearHistory()
  emit()
  camera.show(camera.fitting(pageBounds(doc.board, state.pageId)))
}

// Back to the start screen, with nothing open. The tab's draft goes with it.
export function closeDocument(): void {
  if (!state.doc) return
  savedState = null
  outOfBand = false
  state.doc = null
  state.pageId = null
  pageCameras.clear()
  camera.clearHistory()
  emit()
}

export function newBoardDocument(title: string, pageTitle: string): OpenDocument {
  const now = new Date().toISOString()
  const board: Board = {
    format: 'board',
    version: 1,
    meta: { title, created: now, updated: now },
    pages: [{ id: 'p-1', title: pageTitle, order: [] }],
    elements: {},
    assets: {},
    comments: {},
  }
  const size = new TextEncoder().encode(JSON.stringify(board)).length
  return { board, name: 'untitled.board', files: {}, readOnly: false, size, saved: false }
}

// Every change to the board bumps the revision, so a save that finishes after
// further edits does not mark those edits as saved.
let revision = 0
export const currentRevision = () => revision
// The editor state the file on disk matches, or null when it matches none (never saved).
let savedState: number | null = null
// Changes the editor cannot undo (an embed's state) since the last save.
let outOfBand = false

function setSaved(saved: boolean): void {
  const { doc } = state
  if (!doc || doc.saved === saved) return
  doc.saved = saved
  emit()
}

// `outside` is for changes made outside the editor, which undo cannot take back.
export function markDirty(outside = false): void {
  revision++
  if (outside) outOfBand = true
  setSaved(false)
}

// Edits make the board unsaved; undo and redo make it saved again exactly when
// they bring it back to the state that was saved.
export function noteChange(change: Change): void {
  if (change.content) revision++
  if (change.content && !change.replay) setSaved(false)
  else setSaved(!outOfBand && savedState !== null && editor.stateId() === savedState)
}

// Unsaved changes worth a warning: an empty board that was never saved has nothing to lose.
export function hasUnsavedWork(doc: OpenDocument | null): boolean {
  if (!doc || doc.saved || doc.readOnly) return false
  return !!doc.handle || Object.keys(doc.board.elements).length > 0 || doc.board.pages.length > 1
}

export function markSaved(doc: OpenDocument, patch: Partial<OpenDocument>, atRevision: number, atState: number): void {
  Object.assign(doc, patch)
  if (revision === atRevision) {
    doc.saved = true
    savedState = atState
    outOfBand = false
  }
  emit()
}

// Locks the board with a new password, or unlocks it. The file changes on the next save, so the board
// is unsaved until then; undo does not take it back.
export function setSeal(doc: OpenDocument, seal: Seal | undefined): void {
  doc.seal = seal
  if (doc !== state.doc) return
  markDirty(true)
  emit()
}

// The size shown for the board, worked out again after edits.
export function setSize(doc: OpenDocument, size: number): void {
  if (doc.size === size) return
  doc.size = size
  if (doc === state.doc) emit()
}

// Renames the open board, as one undo step. A blank title keeps the old one.
export function renameBoard(title: string): void {
  const { doc } = state
  const next = title.trim()
  if (!doc || doc.readOnly || !next || next === doc.board.meta.title) return
  editor.transact('Rename board', (tx) => tx.setMeta({ title: next }))
  emit()
}

// After the page list changes (a page added, removed, renamed or moved): redraw what
// lists pages, and if the page on screen is gone, show the first one.
export function pagesChanged(): void {
  const { doc } = state
  if (!doc) return
  if (doc.board.pages.some((p) => p.id === state.pageId)) {
    emit()
    return
  }
  state.pageId = null
  showPage(doc.board.pages[0].id)
}

// The first visit to a page fits its content; later visits restore the last view.
export function showPage(pageId: string, keepCamera = false): void {
  const { doc } = state
  if (!doc || pageId === state.pageId || !doc.board.pages.some((p) => p.id === pageId)) return
  if (state.pageId) pageCameras.set(state.pageId, camera.get())
  state.pageId = pageId
  emit()
  if (keepCamera) return
  camera.show(pageCameras.get(pageId) ?? camera.fitting(pageBounds(doc.board, pageId)))
}

camera.setHistoryScope({
  current: () => state.pageId ?? undefined,
  restore: (pageId) => showPage(pageId, true),
})

// Flies to an element, switching page first if needed. Returns the flight time in ms, or null.
export function flyToElement(id: string): number | null {
  const { doc } = state
  if (!doc) return null
  const el = doc.board.elements[id]
  const pageId = pageOf(doc.board, id)
  const bounds = el ? elementBounds(doc.board, el) : null
  if (!el || !pageId || !bounds) return null
  return flyToView(pageId, camera.fitting(bounds, 160, 1))
}

// Flies to a view of a page, switching page first if needed. Returns the flight time in ms, or null.
export function flyToView(pageId: string, target: Camera): number | null {
  const { doc } = state
  if (!doc || !doc.board.pages.some((p) => p.id === pageId)) return null
  if (pageId === state.pageId) return camera.flyTo(target)
  // Record the old page before switching, then fly on from the same coordinates.
  camera.remember()
  const here = camera.get()
  showPage(pageId, true)
  camera.show(here)
  return camera.flyTo(target, false)
}
