import { documentStore, renameBoard } from '../model/document'
import { editor } from '../model/editor'
import { createElement, Lock } from 'lucide'
import { registerCommand, runCommand } from './commands'
import { t, DEFAULT_LOCALE } from './i18n'
import { createDivider } from './widgets'
import { own } from './scope'

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  return `${new Intl.NumberFormat(DEFAULT_LOCALE, { maximumFractionDigits: digits }).format(value)} ${units[unit]}`
}

// The open board's title, element count and file size, and a lock when it has a password.
// Click the title to rename it, the lock to lock the board until its password is given.
export function createBoardTitle(onVisibility: (visible: boolean) => void): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-board-info'

  const title = document.createElement('button')
  title.type = 'button'
  title.className = 'ui-board-title'
  title.dataset.tip = t.viewer.rename
  // The text clips with an ellipsis inside its own span, so the button can still show its tooltip.
  const titleText = document.createElement('span')
  titleText.className = 'ui-board-title-text'
  title.append(titleText)

  const input = document.createElement('input')
  input.className = 'ui-board-title-input'
  input.type = 'text'
  input.maxLength = 200
  input.spellcheck = false
  input.setAttribute('aria-label', t.commands.rename.replace(/…$/, ''))
  input.hidden = true

  const items = document.createElement('span')
  items.className = 'ui-board-meta'
  const size = document.createElement('span')
  size.className = 'ui-board-meta'
  const badge = document.createElement('span')
  badge.className = 'ui-board-badge'
  const lock = document.createElement('button')
  lock.type = 'button'
  lock.className = 'ui-board-lock'
  lock.dataset.tip = t.lock.lockNow
  lock.setAttribute('aria-label', `${t.lock.lockNow} · ${t.lock.protected}`)
  lock.append(createElement(Lock, { 'aria-hidden': 'true' }))
  lock.addEventListener('click', () => runCommand('lockBoard'))

  bar.append(title, input, createDivider(), items, createDivider(), size, lock, badge)

  let editing = false
  const startRename = () => {
    const { doc } = documentStore.get()
    if (!doc || doc.readOnly) return
    editing = true
    input.value = doc.board.meta.title
    title.hidden = true
    input.hidden = false
    input.style.width = `${Math.max(160, title.offsetWidth + 24)}px`
    input.focus()
    input.select()
  }
  const finish = (commit: boolean) => {
    if (!editing) return
    editing = false
    if (commit) renameBoard(input.value)
    input.hidden = true
    title.hidden = false
    render()
  }

  title.addEventListener('click', startRename)
  input.addEventListener('keydown', (e) => {
    // Enter and Escape belong to the input method while a word is being composed (Vietnamese Telex, say).
    if (e.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      finish(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      finish(false)
    }
  })
  input.addEventListener('blur', () => finish(true))

  const render = () => {
    const { doc } = documentStore.get()
    onVisibility(!!doc)
    if (!doc) return
    titleText.textContent = doc.board.meta.title
    title.disabled = doc.readOnly
    items.textContent = t.viewer.items(Object.keys(doc.board.elements).length)
    size.textContent = formatBytes(doc.size)
    lock.hidden = !doc.seal
    badge.textContent = doc.readOnly ? t.viewer.readOnly : doc.saved ? '' : t.viewer.notSaved
    badge.hidden = !badge.textContent
  }
  own(
    documentStore.subscribe(() => {
      if (!editing) render()
    }),
  )
  own(
    editor.subscribe(() => {
      if (!editing) render()
    }),
  )
  render()

  registerCommand('rename', startRename)
  return bar
}
