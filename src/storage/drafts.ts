import type { Board } from '../format/types'
import { camera, type Camera } from '../model/camera'
import { documentStore, hasUnsavedWork, openDocument, showPage } from '../model/document'
import { editor } from '../model/editor'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'

// The open board is kept in IndexedDB as it changes, so a closed or crashed tab
// comes back where it was, unsaved changes included. There is one draft per
// browser profile: the last tab to change a board writes it.

type Draft = {
  board: Board
  name: string
  files: Record<string, Uint8Array>
  readOnly: boolean
  size: number
  saved: boolean
  handle: FileSystemFileHandle | null
  dropped: number
  pageId: string | null
  camera: Camera
}

const DB = 'board'
const STORE = 'drafts'
const KEY = 'current'
const DELAY = 800

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

let db: Promise<IDBDatabase> | null = null
const database = () => (db ??= openDb())

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const store = (await database()).transaction(STORE, mode).objectStore(STORE)
  return new Promise((resolve, reject) => {
    const request = fn(store)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function write(): void {
  const { doc, pageId } = documentStore.get()
  if (!doc) {
    void run('readwrite', (s) => s.delete(KEY)).catch(() => {})
    return
  }
  const draft: Draft = {
    board: doc.board,
    name: doc.name,
    files: doc.files,
    readOnly: doc.readOnly,
    size: doc.size,
    saved: doc.saved,
    handle: doc.handle ?? null,
    dropped: doc.dropped ?? 0,
    pageId,
    camera: camera.get(),
  }
  // put() copies the board when it runs. Edits apply in whole synchronous steps, so the copy is never half-changed.
  void run('readwrite', (s) => s.put(draft, KEY)).catch((e) => console.warn('Draft not saved', e))
}

let timer = 0

// Writes the draft shortly after the last of a burst of changes.
export function scheduleDraft(): void {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = 0
    write()
  }, DELAY)
}

export function installDrafts(): void {
  const schedule = scheduleDraft
  documentStore.subscribe(schedule)
  editor.subscribe((change) => {
    if (change.content) schedule()
  })
  // The camera and any pending change are written as the tab goes away.
  window.addEventListener('pagehide', () => {
    clearTimeout(timer)
    write()
  })
  window.addEventListener('beforeunload', (e) => {
    if (hasUnsavedWork(documentStore.get().doc)) e.preventDefault()
  })
}

// Opens the draft left by the last session, if there is one.
export async function restoreDraft(): Promise<boolean> {
  let draft: Draft | undefined
  try {
    draft = await run<Draft | undefined>('readonly', (s) => s.get(KEY) as IDBRequest<Draft | undefined>)
  } catch {
    return false
  }
  if (!draft?.board || documentStore.get().doc) return false
  openDocument({
    board: draft.board,
    name: draft.name,
    files: draft.files,
    readOnly: draft.readOnly,
    size: draft.size,
    saved: draft.saved,
    handle: draft.handle,
    dropped: draft.dropped,
  })
  if (draft.pageId && draft.board.pages.some((p) => p.id === draft.pageId)) showPage(draft.pageId)
  if (draft.camera) camera.show(draft.camera)
  if (!draft.saved) toast(t.save.restored(draft.handle ? draft.name : draft.board.meta.title))
  return true
}
