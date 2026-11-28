import { decodeBoardFile, missingAssetFiles } from '../format/codec'
import type { Issue } from '../format/validate'
import { documentStore, openDocument } from '../model/document'
import { showIssues, toast } from '../ui/notices'
import { t } from '../ui/i18n'

type PickerWindow = Window & {
  showOpenFilePicker?: (options: unknown) => Promise<{ getFile(): Promise<File> }[]>
}

// A failed open leaves the current board untouched.
export async function openBytes(bytes: Uint8Array, name: string): Promise<boolean> {
  const decoded = await decodeBoardFile(bytes)
  if (!decoded.ok) {
    showIssues(t.notices.couldNotOpen(name), t.notices.notBoardFile, [{ level: 'error', code: 'not-board', path: '', detail: decoded.reason }])
    return false
  }
  // The schema and its validator only load when a file is opened.
  const { parseBoard } = await import('../format/validate')
  const result = parseBoard(decoded.text)
  if (!result.ok) {
    showIssues(t.notices.couldNotOpen(name), result.issues.length ? t.issues[result.issues[0].code] : '', result.issues)
    return false
  }
  const issues: Issue[] = [
    ...result.issues,
    ...missingAssetFiles(result.board.assets, decoded.files).map(
      (id): Issue => ({ level: 'warning', code: 'missing-asset', path: `/assets/${id}` }),
    ),
  ]
  openDocument({ board: result.board, name, files: decoded.files, readOnly: result.readOnly })

  const problems = issues.filter((i) => i.code !== 'newer-version')
  const parts = [t.notices.opened(name)]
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

export async function openFile(file: File): Promise<boolean> {
  return openBytes(new Uint8Array(await file.arrayBuffer()), file.name)
}

// File System Access where the browser has it (Chrome, Edge); a file input elsewhere.
export async function pickAndOpen(): Promise<void> {
  const picker = (window as PickerWindow).showOpenFilePicker
  if (picker) {
    try {
      const [handle] = await picker({
        types: [{ description: 'Board', accept: { 'application/json': ['.board', '.json'], 'application/zip': ['.board', '.zip'] } }],
        multiple: false,
      })
      await openFile(await handle.getFile())
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') throw e
    }
    return
  }
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.board,.json,.zip'
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    if (file) void openFile(file)
  })
  input.click()
}

export async function openExample(): Promise<void> {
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
    const file = e.dataTransfer?.files[0]
    if (file) void openFile(file)
  })
}

export function currentName(): string | null {
  return documentStore.get().doc?.name ?? null
}
