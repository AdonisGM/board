import { createElement, Search, X } from 'lucide'
import { registerCommand } from './commands'
import { t } from './i18n'
import { createIconButton } from './widgets'

// A single cell that grows into a text field when opened and shrinks back once it is empty and left.
export function createSearch(): HTMLElement {
  const root = document.createElement('div')
  root.className = 'ui-search'
  root.setAttribute('role', 'search')

  const input = document.createElement('input')
  input.type = 'search'
  input.id = 'ui-search-input'
  input.className = 'ui-search-input'
  input.placeholder = t.searchPlaceholder
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('aria-label', t.searchPlaceholder)

  const toggle = createIconButton(Search, 'find')
  toggle.classList.add('ui-search-toggle')
  toggle.setAttribute('aria-controls', input.id)
  toggle.setAttribute('aria-expanded', 'false')

  const clear = document.createElement('button')
  clear.type = 'button'
  clear.className = 'ui-search-clear'
  clear.setAttribute('aria-label', t.clearSearch)
  clear.append(createElement(X, { 'aria-hidden': 'true' }))

  const setOpen = (open: boolean) => {
    root.classList.toggle('is-open', open)
    toggle.setAttribute('aria-expanded', String(open))
  }

  registerCommand('find', () => {
    setOpen(true)
    input.focus()
    input.select()
  })

  clear.addEventListener('click', () => {
    input.value = ''
    input.focus()
  })

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    e.preventDefault()
    input.value = ''
    setOpen(false)
    toggle.focus()
  })

  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node | null) && !input.value) setOpen(false)
  })

  root.append(toggle, input, clear)
  return root
}
