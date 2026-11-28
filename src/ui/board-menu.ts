import { runCommand, SHORTCUTS } from './commands'
import { t, type CommandId } from './i18n'
import { formatShortcut } from './shortcut'

// The right-click menu on the board. It looks like the menu bar's menus and runs
// the same commands, so each item shows the shortcut that does the same thing.

// An entry may name itself, and may do its command its own way (`run`), as Paste
// does to land where the menu was opened.
export type BoardMenuEntry = CommandId | { command: CommandId; label?: string; run?: () => void } | 'separator'

let open: { el: HTMLElement; close: () => void } | null = null

export function closeBoardMenu(): void {
  open?.close()
}

export function openBoardMenu(x: number, y: number, entries: BoardMenuEntry[]): void {
  closeBoardMenu()
  const el = document.createElement('div')
  el.className = 'ui-menu ui-board-menu'
  el.setAttribute('role', 'menu')
  el.tabIndex = -1

  for (const entry of entries) {
    if (entry === 'separator') {
      // No separator at the start, at the end, or twice in a row.
      if (!el.lastElementChild || el.lastElementChild.classList.contains('ui-menu-sep')) continue
      const sep = document.createElement('div')
      sep.className = 'ui-menu-sep'
      sep.setAttribute('role', 'separator')
      el.append(sep)
      continue
    }
    const command = typeof entry === 'string' ? entry : entry.command
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'ui-menu-item'
    item.tabIndex = -1
    item.setAttribute('role', 'menuitem')
    item.dataset.command = command
    const label = document.createElement('span')
    label.className = 'ui-menu-label'
    label.textContent = typeof entry === 'string' || !entry.label ? t.commands[command].replace(/…$/, '') : entry.label
    item.append(label)
    const keys = SHORTCUTS[command]
    if (keys) {
      const shortcut = document.createElement('span')
      shortcut.className = 'ui-menu-shortcut'
      shortcut.textContent = formatShortcut(keys)
      item.append(shortcut)
    }
    item.addEventListener('pointermove', () => {
      if (document.activeElement !== item) item.focus({ preventScroll: true })
    })
    item.addEventListener('click', () => {
      close()
      if (typeof entry !== 'string' && entry.run) entry.run()
      else runCommand(command)
    })
    el.append(item)
  }
  if (el.lastElementChild?.classList.contains('ui-menu-sep')) el.lastElementChild.remove()
  if (!el.childElementCount) return

  document.body.append(el)
  // Open towards the board, flipping when it would run off the screen.
  const r = el.getBoundingClientRect()
  el.style.left = `${Math.max(8, x + r.width > innerWidth - 8 ? x - r.width : x)}px`
  el.style.top = `${Math.max(8, y + r.height > innerHeight - 8 ? y - r.height : y)}px`
  el.focus({ preventScroll: true })

  const items = () => [...el.querySelectorAll<HTMLElement>('.ui-menu-item')]
  const onKey = (e: KeyboardEvent) => {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus()
    else if (e.key === 'ArrowUp') list[i <= 0 ? list.length - 1 : i - 1]?.focus()
    else if (e.key === 'Escape' || e.key === 'Tab') close()
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  const onOutside = (e: Event) => {
    if (!el.contains(e.target as Node)) close()
  }
  const close = () => {
    if (open?.el !== el) return
    open = null
    el.remove()
    document.removeEventListener('pointerdown', onOutside, true)
    document.removeEventListener('wheel', onOutside, true)
    window.removeEventListener('blur', close)
  }
  el.addEventListener('keydown', onKey)
  el.addEventListener('pointerleave', () => el.focus({ preventScroll: true }))
  el.addEventListener('contextmenu', (e) => e.preventDefault())
  document.addEventListener('pointerdown', onOutside, true)
  document.addEventListener('wheel', onOutside, true)
  window.addEventListener('blur', close)
  open = { el, close }
}
