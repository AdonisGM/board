import { createElement, type IconNode } from 'lucide'
import { hasCommand, runCommand, SHORTCUTS } from './commands'
import { t, type CommandId } from './i18n'
import { formatShortcut } from './shortcut'

export function createDivider(): HTMLElement {
  const el = document.createElement('span')
  el.className = 'ui-divider'
  el.setAttribute('aria-hidden', 'true')
  return el
}

export function setTooltip(el: HTMLElement, command: CommandId): void {
  const label = t.commands[command]
  const keys = SHORTCUTS[command]
  el.setAttribute('aria-label', label)
  el.dataset.tip = keys ? `${label}  ${formatShortcut(keys)}` : label
  if (keys) el.setAttribute('aria-keyshortcuts', typeof keys === 'string' ? keys : keys.other)
}

export function createIconButton(icon: IconNode, command: CommandId): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'ui-icon-btn'
  button.dataset.command = command
  button.append(createElement(icon, { 'aria-hidden': 'true' }))
  button.addEventListener('click', () => runCommand(command))
  setTooltip(button, command)
  // Commands not built yet: greyed out, with a note in the tooltip. Checked once the page has set up.
  queueMicrotask(() => {
    if (hasCommand(command)) return
    button.setAttribute('aria-disabled', 'true')
    button.dataset.tip = `${t.commands[command]} · ${t.soon}`
  })
  return button
}
