import { registerCommand } from './commands'
import { createDialog, type Dialog } from './dialog'
import { t } from './i18n'

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')

// FORMAT.md and the Markdown library load only when the dialog is first opened.
export function registerFileFormat(): void {
  let dialog: Dialog | null = null

  registerCommand('fileFormat', async () => {
    if (!dialog) {
      const [{ marked }, { default: source }] = await Promise.all([import('marked'), import('../../FORMAT.md?raw')])
      dialog = createDialog(t.viewer.fileFormat, { className: 'ui-doc-dialog', header: true })
      const body = document.createElement('article')
      body.className = 'ui-doc'
      // FORMAT.md ships with the app, so its HTML is trusted; board content never goes through here.
      body.innerHTML = marked.parse(source, { async: false })
      // The document's own title moves into the fixed header.
      const title = document.createElement('h2')
      title.className = 'ui-dialog-title'
      title.textContent = body.querySelector('h1')?.textContent ?? t.viewer.fileFormat
      body.querySelector('h1')?.remove()
      dialog.header!.append(title)
      // GitHub-style ids, so the table of contents links work inside the dialog.
      for (const h of body.querySelectorAll('h1, h2, h3')) h.id = slug(h.textContent ?? '')
      body.addEventListener('click', (e) => {
        const a = (e.target as Element).closest('a')
        const href = a?.getAttribute('href')
        if (!a || !href) return
        e.preventDefault()
        if (href.startsWith('#')) body.querySelector(`[id="${CSS.escape(href.slice(1))}"]`)?.scrollIntoView({ block: 'start' })
        else if (/^https?:/.test(href)) window.open(href, '_blank', 'noopener,noreferrer')
      })
      dialog.body.append(body)
    }
    dialog.open()
  })
}
