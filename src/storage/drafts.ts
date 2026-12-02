import { decodeBoardFile, encodeBoardFile } from '../format/codec'
import { encrypt } from '../format/crypt'
import type { Board } from '../format/types'
import { camera, type Camera } from '../model/camera'
import { documentStore, hasUnsavedWork, openDocument, showPage, type OpenDocument } from '../model/document'
import { editor } from '../model/editor'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'
import { askToUnlock } from './lock'

// The open board is kept in IndexedDB as it changes, so a closed or crashed tab
// comes back where it was, unsaved changes included.
//
// Each tab keeps its own draft. A reload finds its tab's draft again; a new tab
// takes over the newest draft left by a tab that has closed, never one still open.
// A tab marks itself as open by holding a Web Lock for as long as it lives.
//
// A board locked with a password is kept as its encrypted file, never as the
// board itself, and its key is not kept at all: coming back to it asks for the
// password again.

type Draft = {
  board?: Board
  files?: Record<string, Uint8Array>
  // The board's file encrypted with its password, in place of board and files.
  locked?: Uint8Array
  name: string
  readOnly: boolean
  size: number
  saved: boolean
  handle: FileSystemFileHandle | null
  modified?: number
  dropped: number
  pageId: string | null
  camera: Camera
  // When the draft was written (ms), to pick the newest one.
  at?: number
}

const DB = 'board'
const STORE = 'drafts'
const DELAY = 800
const TAB = 'board.tab'
// Drafts of closed tabs older than this are dropped, unless they hold unsaved work.
const KEEP_MS = 30 * 86_400_000

const randomId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`)

// Survives reloads of this tab (sessionStorage), but a duplicated tab copies it; see claimTab().
let tabId = sessionStorage.getItem(TAB) ?? randomId()
sessionStorage.setItem(TAB, tabId)
const keyOf = (id: string) => `tab:${id}`
const lockOf = (id: string) => `board-tab-${id}`

type Locks = { request(name: string, fn: () => Promise<void>): Promise<void>; query(): Promise<{ held?: { name?: string }[] }> }
const locks = (navigator as Navigator & { locks?: Locks }).locks

// Takes this tab's lock, first moving to a new id if another tab (a duplicate) already holds it.
async function claimTab(): Promise<Set<string>> {
  const held = new Set((await locks?.query().catch(() => null))?.held?.map((l) => l.name ?? '') ?? [])
  if (held.has(lockOf(tabId))) {
    tabId = randomId()
    sessionStorage.setItem(TAB, tabId)
  }
  void locks?.request(lockOf(tabId), () => new Promise<void>(() => {}))
  return held
}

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

// Encrypting takes a moment, so a write may finish after a later one has started; only the latest is kept.
let writes = 0
// While a locked draft waits for its password, nothing is open, and that must not count as closing it.
let unlocking = false

function write(): void {
  const { doc, pageId } = documentStore.get()
  const turn = ++writes
  if (!doc) {
    if (unlocking) return
    void run('readwrite', (s) => s.delete(keyOf(tabId))).catch(() => {})
    return
  }
  const draft: Draft = {
    name: doc.name,
    readOnly: doc.readOnly,
    size: doc.size,
    saved: doc.saved,
    handle: doc.handle ?? null,
    modified: doc.modified,
    dropped: doc.dropped ?? 0,
    pageId,
    camera: camera.get(),
    at: Date.now(),
  }
  const key = keyOf(tabId)
  const put = (value: Draft) => run('readwrite', (s) => s.put(value, key))
  if (!doc.seal) {
    // put() copies the board when it runs. Edits apply in whole synchronous steps, so the copy is never half-changed.
    void put({ ...draft, board: doc.board, files: doc.files }).catch((e) => console.warn('Draft not saved', e))
    return
  }
  // encodeBoardFile serializes the board before its first await, so this is a copy of it as it is now.
  const seal = doc.seal
  void encodeBoardFile(doc.board, doc.files)
    .then(({ bytes }) => encrypt(bytes, seal))
    .then((locked) => (turn === writes ? put({ ...draft, locked }) : undefined))
    .catch((e) => console.warn('Draft not saved', e))
}

// A locked draft opened with its password, or null if the dialog was closed.
async function unlockDraft(draft: Draft, discard: () => void): Promise<Pick<Draft, 'board' | 'files'> & { seal: NonNullable<OpenDocument['seal']> } | null> {
  const unlocked = await askToUnlock(
    draft.locked!,
    { title: t.lock.draftTitle(draft.name), note: t.lock.draftNote },
    { label: t.lock.discardDraft, run: discard },
  )
  if (!unlocked) return null
  const decoded = await decodeBoardFile(unlocked.plain)
  if (!decoded.ok) return null
  return { board: JSON.parse(decoded.text) as Board, files: decoded.files, seal: unlocked.seal }
}

let timer = 0

// Writes the draft now, as when something has gone wrong.
export function saveDraftNow(): void {
  clearTimeout(timer)
  timer = 0
  write()
}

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

// Opens this tab's draft after a reload, or else the newest draft of a closed tab.
export async function restoreDraft(): Promise<boolean> {
  let keys: IDBValidKey[]
  let drafts: Draft[]
  let held: Set<string>
  try {
    held = await claimTab()
    keys = await run('readonly', (s) => s.getAllKeys())
    drafts = await run<Draft[]>('readonly', (s) => s.getAll() as IDBRequest<Draft[]>)
  } catch {
    return false
  }
  const entries = keys.map((key, i) => ({ key: String(key), draft: drafts[i] }))
  const now = Date.now()
  // A draft is free when its tab is gone: no lock is held for it (or it predates per-tab drafts).
  const free = (key: string) => !key.startsWith('tab:') || !held.has(lockOf(key.slice(4)))
  for (const { key, draft } of entries) {
    if (key !== keyOf(tabId) && free(key) && draft.saved && now - (draft.at ?? 0) > KEEP_MS) void run('readwrite', (s) => s.delete(key)).catch(() => {})
  }
  const own = entries.find((e) => e.key === keyOf(tabId))
  const orphan = entries
    .filter((e) => e.key !== keyOf(tabId) && free(e.key) && (!e.draft.saved || now - (e.draft.at ?? 0) <= KEEP_MS))
    .sort((a, b) => (b.draft.at ?? 0) - (a.draft.at ?? 0))[0]
  const chosen = own ?? orphan
  const draft = chosen?.draft
  if (!(draft?.board || draft?.locked) || documentStore.get().doc) return false
  let opened: Pick<Draft, 'board' | 'files'> & { seal?: OpenDocument['seal'] } = draft
  if (draft.locked) {
    let discarded = false
    unlocking = true
    const unlocked = await unlockDraft(draft, () => (discarded = true)).finally(() => (unlocking = false))
    if (discarded) {
      await run('readwrite', (s) => s.delete(chosen.key)).catch(() => {})
      return false
    }
    if (!unlocked) {
      // Left for later: as the draft of a closed tab, offered again the next time Board starts.
      if (chosen === own) {
        await run('readwrite', (s) => s.put(draft, keyOf(randomId()))).catch(() => {})
        await run('readwrite', (s) => s.delete(chosen.key)).catch(() => {})
      }
      return false
    }
    if (documentStore.get().doc) return false
    opened = unlocked
  }
  const board = opened.board!
  // A closed tab's draft now belongs to this tab.
  if (chosen !== own) {
    await run('readwrite', (s) => s.put(draft, keyOf(tabId))).catch(() => {})
    await run('readwrite', (s) => s.delete(chosen.key)).catch(() => {})
  }
  openDocument({
    board,
    name: draft.name,
    files: opened.files ?? {},
    readOnly: draft.readOnly,
    size: draft.size,
    saved: draft.saved,
    handle: draft.handle,
    modified: draft.modified,
    dropped: draft.dropped,
    seal: opened.seal,
  })
  if (draft.pageId && board.pages.some((p) => p.id === draft.pageId)) showPage(draft.pageId)
  if (draft.camera) camera.show(draft.camera)
  if (!draft.saved) toast(t.save.restored(draft.handle ? draft.name : board.meta.title))
  return true
}
