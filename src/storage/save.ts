import { encodeBoardFile } from '../format/codec'
import { encrypt } from '../format/crypt'
import { editor } from '../model/editor'
import { currentRevision, documentStore, hasUnsavedWork, markSaved, type OpenDocument } from '../model/document'
import { ask } from '../ui/confirm'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'

// Saving writes over the open file where the browser has File System Access
// (Chrome, Edge) and downloads a copy everywhere else. Before writing over it,
// Save checks that nothing else has changed the file since Board last read or
// wrote it, and asks what to do if something has.

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
}

type SaveWindow = Window & {
  showSaveFilePicker?: (options: unknown) => Promise<FileSystemFileHandle>
}

const TYPES = [{ description: 'Board', accept: { 'application/json': ['.board'] } }]

export const fileName = (name: string) => `${name.replace(/\.(board|json|zip)$/i, '').trim() || 'untitled'}.board`

// A title that is safe to use as a file name.
const suggestedName = (doc: OpenDocument) =>
  doc.handle ? doc.name : fileName(doc.board.meta.title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || doc.name)

// Asks for write access only when it is not already granted; asking needs the user's click or key press.
async function canWrite(handle: FileSystemFileHandle): Promise<boolean> {
  const h = handle as PermissionHandle
  if (!h.queryPermission) return true
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true
  return (await h.requestPermission?.({ mode: 'readwrite' })) === 'granted'
}

// A board locked with a password is written encrypted, with a fresh IV each time.
async function encode(doc: OpenDocument) {
  doc.board.meta.updated = new Date().toISOString()
  const seal = doc.seal
  const file = await encodeBoardFile(doc.board, doc.files)
  return seal ? { ...file, bytes: await encrypt(file.bytes, seal) } : file
}

// While a save is under way (its questions, the save picker, the writing), any
// change to the file on disk is Board's own doing, and the window coming back
// from the picker is not a return to the tab.
let busy = 0
export const isSaving = () => busy > 0

async function whileSaving<T>(fn: () => Promise<T>): Promise<T> {
  busy++
  try {
    return await fn()
  } finally {
    busy--
  }
}

async function writeTo(doc: OpenDocument, handle: FileSystemFileHandle, adopt: boolean): Promise<boolean> {
  const revision = currentRevision()
  const state = editor.stateId()
  try {
    const { bytes } = await encode(doc)
    const writable = await handle.createWritable()
    await writable.write(bytes as Uint8Array<ArrayBuffer>)
    await writable.close()
    const modified = await handle.getFile().then((f) => f.lastModified, () => undefined)
    if (adopt) markSaved(doc, { handle, name: handle.name, size: bytes.length, dropped: 0, modified }, revision, state)
    toast(t.save.saved(handle.name))
    return true
  } catch (e) {
    console.error(e)
    toast(t.save.failed(handle.name))
    return false
  }
}

// The open file's last-modified time on disk when something other than this tab
// has changed it since it was last read or written here; null when it has not,
// or when it cannot be read (moved, deleted, or no access given yet).
export async function changedOnDisk(doc: OpenDocument): Promise<number | null> {
  if (!doc.handle || doc.modified === undefined) return null
  try {
    const { lastModified } = await doc.handle.getFile()
    return lastModified !== doc.modified ? lastModified : null
  } catch {
    return null
  }
}

let reopen: (handle: FileSystemFileHandle) => Promise<unknown> = async () => {}

// Reading the file again lives with opening files (open.ts), which this module cannot import.
export function setReopen(fn: (handle: FileSystemFileHandle) => Promise<unknown>): void {
  reopen = fn
}

// The file on disk has changed since Board read it: write over it, save this
// board elsewhere, or open the file as it is now. Asked on Save, where saving a
// copy is the safe default, and from the notice that it changed, where the
// notice offered to reload.
export function resolveConflict(doc: OpenDocument, from: 'save' | 'notice'): Promise<boolean> {
  return whileSaving(() => resolve(doc, from))
}

async function resolve(doc: OpenDocument, from: 'save' | 'notice'): Promise<boolean> {
  // A save since the notice may have settled it already.
  if (from === 'notice' && (await changedOnDisk(doc)) === null) return false
  const choice = await ask(t.save.changedTitle(doc.name), t.save.changedBody, [
    { id: 'cancel', label: t.save.cancel },
    { id: 'over', label: t.save.saveOverDisk },
    { id: 'copy', label: t.save.saveCopy, primary: from === 'save' },
    { id: 'reload', label: t.save.openDisk, primary: from === 'notice' },
  ])
  if (documentStore.get().doc !== doc || !doc.handle) return false
  if (choice === 'reload') {
    await reopen(doc.handle)
    return false
  }
  if (choice === 'copy') return saveAs()
  if (choice !== 'over') return false
  if (!(await canWrite(doc.handle))) return saveAs()
  return writeTo(doc, doc.handle, true)
}

async function download(doc: OpenDocument, adopt: boolean): Promise<boolean> {
  const revision = currentRevision()
  const state = editor.stateId()
  const name = suggestedName(doc)
  const { bytes } = await encode(doc)
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  if (adopt) markSaved(doc, { name, size: bytes.length, dropped: 0 }, revision, state)
  toast(t.save.downloaded(name))
  return true
}

// Saves under a new name. A read-only board is saved as a copy and stays read-only.
export function saveAs(): Promise<boolean> {
  return whileSaving(saveAsNow)
}

async function saveAsNow(): Promise<boolean> {
  const doc = documentStore.get().doc
  if (!doc) return false
  const adopt = !doc.readOnly
  const picker = (window as SaveWindow).showSaveFilePicker
  if (!picker) return download(doc, adopt)
  let handle: FileSystemFileHandle
  try {
    handle = await picker({ suggestedName: suggestedName(doc), types: TYPES })
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return false
    // Some pages may not show the picker (an iframe, a policy); a download still works.
    return download(doc, adopt)
  }
  const ok = await writeTo(doc, handle, adopt)
  if (ok && doc.readOnly) toast(t.save.readOnlyCopy)
  return ok
}

export function save(): Promise<boolean> {
  return whileSaving(saveNow)
}

async function saveNow(): Promise<boolean> {
  const doc = documentStore.get().doc
  if (!doc) return false
  if (doc.readOnly || !doc.handle) return saveAs()
  if (doc.dropped) {
    // Parts of the original were damaged and left out; writing over it removes them for good.
    const choice = await ask(t.save.droppedTitle, t.save.droppedBody(doc.dropped), [
      { id: 'cancel', label: t.save.cancel },
      { id: 'copy', label: t.save.saveCopy },
      { id: 'over', label: t.save.saveOver, primary: true },
    ])
    if (choice === 'copy') return saveAs()
    if (choice !== 'over') return false
  }
  if (!(await canWrite(doc.handle))) return saveAs()
  if ((await changedOnDisk(doc)) !== null) return resolveConflict(doc, 'save')
  return writeTo(doc, doc.handle, true)
}

// Before the open board is replaced: offers to save unsaved changes. Resolves to false to stop.
export async function confirmDiscard(): Promise<boolean> {
  const doc = documentStore.get().doc
  if (!doc || !hasUnsavedWork(doc)) return true
  const name = doc.handle ? doc.name : doc.board.meta.title
  const choice = await ask(t.save.unsavedTitle(name), t.save.unsavedBody, [
    { id: 'discard', label: t.save.discard },
    { id: 'cancel', label: t.save.cancel },
    { id: 'save', label: t.save.save, primary: true },
  ])
  if (choice === 'discard') return true
  if (choice === 'save') return save()
  return false
}
