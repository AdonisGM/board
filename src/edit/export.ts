import type { ExportTheme } from '../render/export-svg'
import { documentStore } from '../model/document'
import { chooseTarget } from '../storage/export-file'
import { fileName } from '../storage/save'
import { createDialog } from '../ui/dialog'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'
import { registerCommand } from '../ui/commands'
import { selection } from './selection'

// File › Export: PNG, SVG and JSON Canvas, of the current page or the selection.

type Kind = 'png' | 'svg' | 'canvas'
type Choice = { scope: 'page' | 'selection'; theme: ExportTheme; background: boolean; scale: number }

const FILE: Record<Kind, { mime: string; ext: string; description: string }> = {
  png: { mime: 'image/png', ext: '.png', description: 'PNG image' },
  svg: { mime: 'image/svg+xml', ext: '.svg', description: 'SVG image' },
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

function ask(kind: Kind, selected: number, theme: ExportTheme): Promise<Choice | null> {
  const e = t.exporting
  const dialog = createDialog(e.title[kind], { className: 'ui-confirm ui-export', footer: true })
  const heading = document.createElement('h2')
  heading.className = 'ui-dialog-title'
  heading.textContent = e.title[kind]
  const scope = choices<'page' | 'selection'>(e.what, [['page', e.page], ['selection', e.selection(selected)]], selected ? 'selection' : 'page', selected ? [] : ['selection'])
  const look = choices<ExportTheme>(e.theme, [['dark', e.dark], ['light', e.light]], theme)
  const bg = choices<'on' | 'off'>(e.background, [['on', e.on], ['off', e.off]], 'on')
  const scale = choices<number>(e.scale, [[1, '1×'], [2, '2×'], [3, '3×']], 2)
  dialog.body.append(heading, scope.row)
  if (kind !== 'canvas') dialog.body.append(look.row, bg.row)
  if (kind === 'png') dialog.body.append(scale.row)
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
      result = { scope: scope.get(), theme: look.get(), background: bg.get() === 'on', scale: scale.get() }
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
  const choice = await ask(kind, selection.get().size, theme)
  if (!choice) return
  const ids = choice.scope === 'selection' ? new Set(selection.ids()) : undefined
  const base = fileName(`${doc.board.meta.title}${doc.board.pages.length > 1 ? ` - ${page.title}` : ''}`).replace(/\.board$/, '')
  const file = FILE[kind]
  // The save dialog first, while the click on Export still counts as the user's.
  const target = await chooseTarget(`${base.replace(/[\\/:*?"<>|]+/g, ' ')}${file.ext}`, file.description, file.mime, file.ext)
  if (target === 'cancel') return
  if (!target) {
    toast(t.exporting.failed)
    return
  }
  try {
    let blob: Blob | null = null
    if (kind === 'canvas') {
      const { exportCanvas } = await import('../format/canvas')
      const { canvas, skipped } = exportCanvas(doc.board, pageId, ids)
      blob = new Blob([JSON.stringify(canvas)], { type: file.mime })
      if (skipped) toast(t.exporting.skipped(skipped))
    } else {
      const { exportPng, exportSvg } = await import('../render/export-svg')
      const opts = { board: doc.board, pageId, ids, theme: choice.theme, background: choice.background, files: doc.files }
      if (kind === 'svg') {
        const out = await exportSvg(opts)
        blob = out ? new Blob([out.svg], { type: file.mime }) : null
      } else blob = await exportPng(opts, choice.scale)
    }
    if (!blob) throw new Error('nothing drawn')
    await target.write(blob)
    toast(t.exporting.done(target.name))
  } catch (e) {
    console.error(e)
    toast(t.exporting.failed)
  }
}

export function registerExportCommands(): void {
  registerCommand('exportPng', () => void run('png'))
  registerCommand('exportSvg', () => void run('svg'))
  registerCommand('exportJsonCanvas', () => void run('canvas'))
}
