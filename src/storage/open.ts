import { decodeBoardFile, missingAssetFiles } from '../format/codec'
import { isEncrypted, type Seal } from '../format/crypt'
import type { Issue } from '../format/validate'
import { camera } from '../model/camera'
import { documentStore, openDocument, showPage } from '../model/document'
import { showIssues, toast } from '../ui/notices'
import { t } from '../ui/i18n'
import { confirmDiscard } from './save'
import { askToUnlock, lockProblem, unlockWithOpenKey } from './lock'
import { insertBpmn, insertImages, isImage } from '../edit/insert'
import { toWorld } from '../edit/select-tool'

type PickerWindow = Window & {
  showOpenFilePicker?: (options: unknown) => Promise<FileSystemFileHandle[]>
}

type HandleItem = DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> }

type OpenOptions = {
  // With a handle, Save writes back to the same file.
  handle?: FileSystemFileHandle | null
  // The file's last-modified time, with its handle.
  modified?: number
  // Said instead of "Opened …".
  notice?: (name: string) => string
  // Gives up on a file locked with a password the open board does not hold, without asking for it.
  quiet?: boolean
}

// A failed open leaves the current board untouched.
export async function openBytes(bytes: Uint8Array, name: string, options: OpenOptions = {}): Promise<boolean> {
  let handle = options.handle ?? null
  const size = bytes.length
  // A board locked with a password is opened with its key, then read as any other.
  let seal: Seal | undefined
  if (isEncrypted(bytes)) {
    const problem = lockProblem(bytes)
    if (problem) {
      if (!options.quiet) toast(`${t.notices.couldNotOpen(name)}: ${problem}`)
      return false
    }
    const unlocked =
      (await unlockWithOpenKey(bytes)) ?? (options.quiet ? null : await askToUnlock(bytes, { title: t.lock.unlockTitle(name), note: t.lock.unlockNote }))
    if (!unlocked) return false
    bytes = unlocked.plain
    seal = unlocked.seal
  }
  const decoded = await decodeBoardFile(bytes)
  if (!decoded.ok) {
    showIssues(t.notices.couldNotOpen(name), '', [{ level: 'error', code: 'not-board', path: '', detail: decoded.reason }])
    return false
  }
  // The schema and its validator only load when a file is opened.
  const { parseBoard, loadBoard } = await import('../format/validate')
  // A file from another app (Excalidraw, JSON Canvas, the Claude whiteboard, BPMN) becomes a
  // new, unsaved board; its file is never written over.
  const foreign = decoded.zipped ? null : await importedBoard(decoded.text, name)
  if (foreign) {
    handle = null
    name = `${baseName(name)}.board`
  } else if (!decoded.zipped && decoded.text.trimStart().startsWith('<')) {
    // XML that is not a diagram this app reads.
    showIssues(t.notices.couldNotOpen(name), '', [{ level: 'error', code: 'not-board', path: '' }])
    return false
  }
  const result = foreign ? loadBoard(foreign.board) : parseBoard(decoded.text)
  if (!result.ok) {
    showIssues(t.notices.couldNotOpen(name), '', result.issues)
    return false
  }
  const issues: Issue[] = [
    ...result.issues,
    ...missingAssetFiles(result.board.assets, decoded.files).map(
      (id): Issue => ({ level: 'warning', code: 'missing-asset', path: `/assets/${id}` }),
    ),
  ]
  openDocument({
    board: result.board,
    name,
    files: decoded.files,
    readOnly: result.readOnly,
    size,
    saved: !foreign,
    handle,
    modified: handle ? options.modified : undefined,
    dropped: foreign ? 0 : result.dropped.length,
    seal: foreign ? undefined : seal,
  })

  const problems = issues.filter((i) => i.code !== 'newer-version')
  const parts = [foreign ? t.notices.imported(t.notices.sources[foreign.source]) : (options.notice ?? t.notices.opened)(name)]
  if (result.readOnly) parts.push(t.notices.readOnly)
  if (problems.length) parts.push(t.notices.fixed(problems.length))
  toast(
    parts.join(' · '),
    problems.length
      ? { label: t.notices.details, run: () => showIssues(t.notices.problemsTitle(name), t.notices.problemsNote, problems) }
      : undefined,
  )
  return true
}

// The name without its extension; a BPMN file's is often two (plan.bpmn20.xml).
const baseName = (name: string) => name.replace(/(\.bpmn\d*)?\.[^.]+$/i, '')

async function importedBoard(text: string, name: string) {
  if (text.trimStart().startsWith('<')) {
    const { importForeignXml } = await import('../format/import')
    return importForeignXml(text, baseName(name))
  }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof value === 'object' && value !== null && (value as { format?: unknown }).format === 'board') return null
  const { importForeign } = await import('../format/import')
  return importForeign(value, baseName(name))
}

export async function openFile(file: File, handle: FileSystemFileHandle | null = null): Promise<boolean> {
  return openBytes(new Uint8Array(await file.arrayBuffer()), file.name, { handle, modified: file.lastModified })
}

// Reads the open file again from disk, after something else changed it, keeping
// the page and the view where they were. Quietly, a file locked with another
// password is left for someone to choose to reload.
export async function reopenFile(handle: FileSystemFileHandle, quiet = false): Promise<boolean> {
  const { pageId } = documentStore.get()
  const view = camera.get()
  let file: File
  try {
    file = await handle.getFile()
  } catch {
    toast(t.notices.couldNotOpen(handle.name))
    return false
  }
  const ok = await openBytes(new Uint8Array(await file.arrayBuffer()), file.name, { handle, modified: file.lastModified, notice: t.notices.reloaded, quiet })
  if (ok && pageId && documentStore.get().doc?.board.pages.some((p) => p.id === pageId)) {
    showPage(pageId, true)
    camera.show(view)
  }
  return ok
}

const BOARD_TYPE = { description: 'Board', accept: { 'application/json': ['.board', '.json'], 'application/zip': ['.board', '.zip'] } }
const FOREIGN_TYPE = {
  description: 'Excalidraw, JSON Canvas, Claude whiteboard, BPMN',
  accept: { 'application/json': ['.excalidraw', '.canvas', '.json'], 'application/xml': ['.bpmn', '.xml'] },
}

// File System Access where the browser has it (Chrome, Edge); a file input elsewhere.
// Import offers other apps' files first; both open anything this app can read.
export async function pickAndOpen(kind: 'open' | 'import' = 'open'): Promise<void> {
  if (!(await confirmDiscard())) return
  const picker = (window as PickerWindow).showOpenFilePicker
  if (picker) {
    try {
      const [handle] = await picker({
        types: kind === 'import' ? [FOREIGN_TYPE, BOARD_TYPE] : [BOARD_TYPE, FOREIGN_TYPE],
        multiple: false,
      })
      await openFile(await handle.getFile(), handle)
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') throw e
    }
    return
  }
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.board,.json,.zip,.excalidraw,.canvas,.bpmn,.xml'
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void openFile(file)
  })
  input.click()
}

export async function openExample(): Promise<void> {
  if (!(await confirmDiscard())) return
  const { default: text } = await import('../../examples/showcase.board?raw')
  await openBytes(new TextEncoder().encode(text), 'showcase.board')
}

export function installDrop(target: HTMLElement): void {
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
  let depth = 0
  window.addEventListener('dragenter', (e) => {
    if (!hasFiles(e)) return
    depth++
    target.classList.add('is-dropping')
  })
  window.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1)
    if (depth === 0) target.classList.remove('is-dropping')
  })
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault()
  })
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    depth = 0
    target.classList.remove('is-dropping')
    const files = [...(e.dataTransfer?.files ?? [])]
    // Images dropped on an open board are added to it where they land.
    if (files.length && files.every(isImage) && documentStore.get().doc) {
      void insertImages(files, toWorld(e.clientX, e.clientY))
      return
    }
    const file = files[0]
    if (!file) return
    // The handle has to be asked for while the drop event is still running.
    const item = [...(e.dataTransfer?.items ?? [])].find((i) => i.kind === 'file') as HandleItem | undefined
    const handle = item?.getAsFileSystemHandle?.().catch(() => null) ?? Promise.resolve(null)
    const at = toWorld(e.clientX, e.clientY)
    void (async () => {
      // A BPMN diagram dropped on an open board is drawn there, in a frame; File › Import makes a board of it.
      if (documentStore.get().doc && /\.(bpmn|xml)$/i.test(file.name) && (await insertBpmn(await file.text(), at))) return
      if (!(await confirmDiscard())) return
      const h = await handle
      await openFile(file, h?.kind === 'file' ? (h as FileSystemFileHandle) : null)
    })()
  })
}

export function currentName(): string | null {
  return documentStore.get().doc?.name ?? null
}
