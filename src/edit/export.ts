import type { Paper } from '../render/export-pdf'
import type { ExportTheme } from '../render/export-svg'
import { documentStore } from '../model/document'
import { chooseTarget } from '../storage/export-file'
import { fileName } from '../storage/save'
import { createDialog } from '../ui/dialog'
import { t } from '../ui/i18n'
import { progressCard, toast } from '../ui/notices'
import { registerCommand } from '../ui/commands'
import { selection } from './selection'

// File › Export: PNG, SVG, PDF and JSON Canvas, of the current page or the
// selection; a PDF can also hold every page, one board page per PDF page.

type Kind = 'png' | 'svg' | 'pdf' | 'canvas'
type Scope = 'page' | 'selection' | 'all'
type Choice = { scope: Scope; theme: ExportTheme; background: boolean; scale: number; paper: Paper }

const FILE: Record<Kind, { mime: string; ext: string; description: string }> = {
  png: { mime: 'image/png', ext: '.png', description: 'PNG image' },
  svg: { mime: 'image/svg+xml', ext: '.svg', description: 'SVG image' },
  pdf: { mime: 'application/pdf', ext: '.pdf', description: 'PDF document' },
  canvas: { mime: 'application/json', ext: '.canvas', description: 'JSON Canvas' },
}

// A row of buttons where one is chosen.
function choices<T extends string | number>(label: string, options: [T, string][], value: T, disabled: T[] = []): { row: HTMLElement; get(): T } {
  let current = value
  const row = document.createElement('div')
  row.className = 'ui-export-row'
  const name = document.createElement('span')
  name.className = 'ui-export-label'
  name.textContent = label
  const group = document.createElement('div')
  group.className = 'ui-segmented'
  group.setAttribute('role', 'radiogroup')
  group.setAttribute('aria-label', label)
  const buttons = options.map(([v, text]) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = text
    b.setAttribute('role', 'radio')
    b.setAttribute('aria-checked', String(v === current))
    if (disabled.includes(v)) b.disabled = true
    b.addEventListener('click', () => {
      current = v
      for (const [i, other] of buttons.entries()) other.setAttribute('aria-checked', String(options[i][0] === v))
    })
    return b
  })
  group.append(...buttons)
  row.append(name, group)
  return { row, get: () => current }
}

function ask(kind: Kind, selected: number, pages: number, theme: ExportTheme): Promise<Choice | null> {
  const e = t.exporting
  const dialog = createDialog(e.title[kind], { className: 'ui-confirm ui-export', footer: true })
  const heading = document.createElement('h2')
  heading.className = 'ui-dialog-title'
  heading.textContent = e.title[kind]
  const scopes: [Scope, string][] = [['page', e.page], ['selection', e.selection(selected)]]
  if (kind === 'pdf' && pages > 1) scopes.push(['all', e.allPages(pages)])
  const scope = choices<Scope>(e.what, scopes, selected ? 'selection' : 'page', selected ? [] : ['selection'])
  const look = choices<ExportTheme>(e.theme, [['dark', e.dark], ['light', e.light]], theme)
  const bg = choices<'on' | 'off'>(e.background, [['on', e.on], ['off', e.off]], 'on')
  const scale = choices<number>(e.scale, [[1, '1×'], [2, '2×'], [3, '3×']], 2)
  const paper = choices<Paper>(e.paper, [['fit', e.fit], ['a4', 'A4'], ['letter', 'Letter']], 'fit')
  dialog.body.append(heading, scope.row)
  if (kind !== 'canvas') dialog.body.append(look.row)
  // A PDF page always has its background: without it, light words would sit on white paper.
  if (kind === 'png' || kind === 'svg') dialog.body.append(bg.row)
  if (kind === 'pdf') dialog.body.append(paper.row)
  if (kind === 'png' || kind === 'pdf') dialog.body.append(scale.row)
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'ui-button'
  cancel.textContent = t.save.cancel
  const go = document.createElement('button')
  go.type = 'button'
  go.className = 'ui-button ui-button--primary'
  go.textContent = e.export
  dialog.footer!.append(cancel, go)
  return new Promise((resolve) => {
    let result: Choice | null = null
    cancel.addEventListener('click', () => dialog.close())
    go.addEventListener('click', () => {
      result = { scope: scope.get(), theme: look.get(), background: bg.get() === 'on', scale: scale.get(), paper: paper.get() }
      dialog.close()
    })
    dialog.element.addEventListener(
      'close',
      () => {
        dialog.element.remove()
        resolve(result)
      },
      { once: true },
    )
    dialog.open()
    go.focus()
  })
}

async function run(kind: Kind): Promise<void> {
  const { doc, pageId } = documentStore.get()
  if (!doc || !pageId) return
  const page = doc.board.pages.find((p) => p.id === pageId)
  if (!page?.order.length) {
    toast(t.exporting.empty)
    return
  }
  const theme = doc.board.meta.theme ?? (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark')
  const choice = await ask(kind, selection.get().size, doc.board.pages.length, theme)
  if (!choice) return
  const ids = choice.scope === 'selection' ? new Set(selection.ids()) : undefined
  const named = doc.board.pages.length > 1 && choice.scope !== 'all' ? ` - ${page.title}` : ''
  const base = fileName(`${doc.board.meta.title}${named}`).replace(/\.board$/, '')
  const file = FILE[kind]
  // The save dialog first, while the click on Export still counts as the user's.
  const target = await chooseTarget(`${base.replace(/[\\/:*?"<>|]+/g, ' ')}${file.ext}`, file.description, file.mime, file.ext)
  if (target === 'cancel') return
  if (!target) {
    toast(t.exporting.failed)
    return
  }
  // Exports run in slices and the board stays editable meanwhile, so they work
  // on a copy of it as it was (images are shared: edits never change them).
  const board = { ...doc.board, elements: structuredClone(doc.board.elements), pages: structuredClone(doc.board.pages) }
  const job = progressCard(t.exporting.working[kind])
  const common = { theme: choice.theme, files: doc.files, progress: (f: number) => job.set(f * 0.97), signal: job.signal }
  try {
    let blob: Blob | null = null
    if (kind === 'canvas') {
      const { exportCanvas } = await import('../format/canvas')
      const { canvas, skipped } = exportCanvas(board, pageId, ids)
      blob = new Blob([JSON.stringify(canvas)], { type: file.mime })
      if (skipped) toast(t.exporting.skipped(skipped))
    } else if (kind === 'pdf') {
      const { exportPdf } = await import('../render/export-pdf')
      const pages = choice.scope === 'all' ? board.pages.filter((p) => p.order.length).map((p) => p.id) : [pageId]
      const each = pages.map((id) => ({ ...common, board, pageId: id, ids, background: true }))
      blob = await exportPdf(each, { scale: choice.scale, paper: choice.paper, title: board.meta.title })
    } else {
      const { exportPng, exportSvg } = await import('../render/export-svg')
      const opts = { ...common, board, pageId, ids, background: choice.background }
      if (kind === 'svg') {
        const out = await exportSvg(opts)
        blob = out ? new Blob([out.svg], { type: file.mime }) : null
      } else blob = await exportPng(opts, choice.scale)
    }
    if (!blob) throw new Error('nothing drawn')
    job.signal.throwIfAborted()
    await target.write(blob)
    job.close()
    toast(t.exporting.done(target.name))
  } catch (e) {
    job.close()
    if (job.signal.aborted) {
      toast(t.exporting.cancelled)
      return
    }
    console.error(e)
    toast(t.exporting.failed)
  }
}

export function registerExportCommands(): void {
  registerCommand('exportPng', () => void run('png'))
  registerCommand('exportSvg', () => void run('svg'))
  registerCommand('exportPdf', () => void run('pdf'))
  registerCommand('exportJsonCanvas', () => void run('canvas'))
}
