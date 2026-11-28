import { encodeBoardFile } from '../format/codec'
import { editor } from '../model/editor'
import { currentRevision, documentStore, hasUnsavedWork, markSaved, type OpenDocument } from '../model/document'
import { ask } from '../ui/confirm'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'

// Saving writes over the open file where the browser has File System Access
// (Chrome, Edge) and downloads a copy everywhere else.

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

async function encode(doc: OpenDocument) {
  doc.board.meta.updated = new Date().toISOString()
  return encodeBoardFile(doc.board, doc.files)
}

async function writeTo(doc: OpenDocument, handle: FileSystemFileHandle, adopt: boolean): Promise<boolean> {
  const revision = currentRevision()
  const state = editor.stateId()
  try {
    const { bytes } = await encode(doc)
    const writable = await handle.createWritable()
    await writable.write(bytes as Uint8Array<ArrayBuffer>)
    await writable.close()
    if (adopt) markSaved(doc, { handle, name: handle.name, size: bytes.length, dropped: 0 }, revision, state)
    toast(t.save.saved(handle.name))
    return true
  } catch (e) {
    console.error(e)
    toast(t.save.failed(handle.name))
    return false
  }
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
export async function saveAs(): Promise<boolean> {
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

export async function save(): Promise<boolean> {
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
