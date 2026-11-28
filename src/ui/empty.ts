import { createElement, FolderOpen, LayoutDashboard } from 'lucide'
import { documentStore } from '../model/document'
import { runCommand } from './commands'
import { t } from './i18n'
import { formatShortcut } from './shortcut'
import { SHORTCUTS } from './commands'

// Shown in the middle of the board while nothing is open.
export function createEmptyState(): HTMLElement {
  const box = document.createElement('div')
  box.className = 'ui-empty'

  const title = document.createElement('h1')
  title.className = 'ui-empty-title'
  title.textContent = t.viewer.emptyTitle
  const body = document.createElement('p')
  body.className = 'ui-empty-body'
  body.textContent = t.viewer.emptyBody

  const actions = document.createElement('div')
  actions.className = 'ui-empty-actions'
  const button = (label: string, icon: typeof FolderOpen, run: () => void, hint?: string) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'ui-empty-button'
    b.append(createElement(icon, { 'aria-hidden': 'true' }), document.createTextNode(label))
    if (hint) {
      const kbd = document.createElement('kbd')
      kbd.textContent = hint
      b.append(kbd)
    }
    b.addEventListener('click', run)
    return b
  }
  actions.append(
    button(t.viewer.open, FolderOpen, () => runCommand('open'), SHORTCUTS.open && formatShortcut(SHORTCUTS.open)),
    button(t.viewer.openExample, LayoutDashboard, () => runCommand('openExample')),
  )
  box.append(title, body, actions)

  const sync = () => box.toggleAttribute('hidden', !!documentStore.get().doc)
  documentStore.subscribe(sync)
  sync()
  return box
}
