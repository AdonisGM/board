import { createElement, TriangleAlert, X } from 'lucide'
import type { Issue, IssueCode } from '../format/validate'
import { createDialog } from './dialog'
import { t } from './i18n'

const TOAST_MS = 8000

// Every issue code must have a message; a missing one fails the type check here.
// Read when shown, so it is in the language in use at that moment.
const issueMessage = (code: IssueCode): string => (t.issues satisfies Record<IssueCode, string>)[code]

let host: HTMLElement | null = null
let timer = 0

function toastHost(): HTMLElement {
  if (host) return host
  host = document.createElement('div')
  host.className = 'ui-toasts'
  host.setAttribute('role', 'status')
  host.setAttribute('aria-live', 'polite')
  document.querySelector('.ui')?.append(host)
  return host
}

export function toast(message: string, action?: { label: string; run(): void }): void {
  const root = toastHost()
  const box = document.createElement('div')
  box.className = 'ui-panel ui-toast'
  const text = document.createElement('span')
  text.className = 'ui-toast-text'
  text.textContent = message
  box.append(text)
  if (action) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'ui-toast-action'
    button.textContent = action.label
    button.addEventListener('click', () => {
      box.remove()
      action.run()
    })
    box.append(button)
  }
  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ui-toast-close'
  close.setAttribute('aria-label', t.close)
  close.append(createElement(X, { 'aria-hidden': 'true' }))
  close.addEventListener('click', () => box.remove())
  box.append(close)
  root.replaceChildren(box)
  window.clearTimeout(timer)
  timer = window.setTimeout(() => box.remove(), TOAST_MS)
}

function issueList(issues: Issue[]): HTMLElement {
  const list = document.createElement('ul')
  list.className = 'ui-issues'
  for (const issue of issues) {
    const item = document.createElement('li')
    item.className = `ui-issue ui-issue--${issue.level}`
    const message = document.createElement('span')
    message.textContent = issueMessage(issue.code)
    const where = document.createElement('code')
    where.textContent = [issue.path, issue.detail].filter(Boolean).join(' · ')
    item.append(message)
    if (where.textContent) item.append(where)
    list.append(item)
  }
  return list
}

export function showIssues(title: string, note: string, issues: Issue[]): void {
  const dialog = createDialog(title, { className: 'ui-issues-dialog', header: true })
  const head = dialog.header!
  const icon = document.createElement('span')
  icon.className = 'ui-issues-icon'
  icon.append(createElement(TriangleAlert, { 'aria-hidden': 'true' }))
  const heading = document.createElement('h2')
  heading.className = 'ui-dialog-title'
  heading.textContent = title
  head.append(icon, heading)
  if (note) {
    const p = document.createElement('p')
    p.className = 'ui-issues-note'
    p.textContent = note
    dialog.body.append(p)
  }
  dialog.body.append(issueList(issues))
  dialog.open()
  // One-off dialogs remove themselves once closed.
  dialog.element.addEventListener('close', () => dialog.element.remove(), { once: true })
}
