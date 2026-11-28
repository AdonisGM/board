import { createElement, X } from 'lucide'
import { t } from './i18n'

export type Dialog = { open(): void; close(): void; body: HTMLElement }

// Built on <dialog>, so focus trapping, Escape and the top layer come from the browser.
export function createDialog(label: string, className = ''): Dialog {
  const el = document.createElement('dialog')
  el.className = `ui-dialog ${className}`.trim()
  el.setAttribute('aria-label', label)
  el.tabIndex = -1

  const body = document.createElement('div')
  body.className = 'ui-dialog-body'

  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ui-dialog-close'
  close.setAttribute('aria-label', t.close)
  close.append(createElement(X, { 'aria-hidden': 'true' }))
  close.addEventListener('click', () => el.close())

  // A click that lands on the <dialog> itself is on the backdrop, outside the body.
  el.addEventListener('click', (e) => {
    if (e.target === el) el.close()
  })

  el.append(body, close)
  document.body.append(el)

  return {
    body,
    // Focus the dialog itself rather than its first button, so no focus ring lands on the close button.
    open: () => {
      if (el.open) return
      el.showModal()
      el.focus()
    },
    close: () => el.close(),
  }
}

export function isModalOpen(): boolean {
  return document.querySelector('dialog[open]') !== null
}
