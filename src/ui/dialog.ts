import { createElement, X } from 'lucide'
import { createCard } from './card'
import { t } from './i18n'

export type DialogOptions = { className?: string; header?: boolean; footer?: boolean }

export type Dialog = {
  open(): void
  close(): void
  element: HTMLDialogElement
  // Present only when asked for in the options; they stay in place while the body scrolls.
  header: HTMLElement | null
  body: HTMLElement
  footer: HTMLElement | null
}

// Built on <dialog>, so focus trapping, Escape and the top layer come from the browser.
export function createDialog(label: string, opts: DialogOptions = {}): Dialog {
  const el = document.createElement('dialog')
  el.className = `ui-dialog ${opts.className ?? ''}`.trim()
  el.setAttribute('aria-label', label)
  el.tabIndex = -1

  const card = createCard({ header: opts.header, footer: opts.footer })

  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ui-dialog-close'
  close.setAttribute('aria-label', t.close)
  close.append(createElement(X, { 'aria-hidden': 'true' }))
  close.addEventListener('click', () => el.close())

  // The close button sits at the end of the header, or floats in the corner without one.
  let header: HTMLElement | null = null
  if (card.header) {
    header = document.createElement('div')
    header.className = 'ui-card-title'
    card.header.append(header, close)
  } else {
    close.classList.add('ui-dialog-close--floating')
    card.root.append(close)
  }

  // A click that lands on the <dialog> itself is on the backdrop, outside the card.
  el.addEventListener('click', (e) => {
    if (e.target === el) el.close()
  })

  el.append(card.root)
  document.body.append(el)

  return {
    element: el,
    header,
    body: card.body,
    footer: card.footer,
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
