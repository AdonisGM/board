import type { CommandId } from './i18n'
import { hasCommand, runCommand, SHORTCUTS } from './commands'
import { isModalOpen } from './dialog'
import { IS_MAC, type Shortcut } from './shortcut'

const CODES: Record<string, string[]> = {
  '=': ['Equal', 'NumpadAdd'],
  '-': ['Minus', 'NumpadSubtract'],
  "'": ['Quote'],
  '[': ['BracketLeft'],
  ']': ['BracketRight'],
  '/': ['Slash'],
  delete: ['Delete', 'Backspace'],
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  escape: ['Escape'],
  enter: ['Enter'],
}

function keyMatches(e: KeyboardEvent, key: string): boolean {
  if (CODES[key]) return CODES[key].includes(e.code)
  if (/^\d$/.test(key)) return e.code === `Digit${key}` || e.code === `Numpad${key}`
  if (/^[a-z]$/.test(key)) {
    // Prefer the typed letter so other layouts work; fall back to the physical
    // key when a modifier (⌥ on Mac) turns the letter into a symbol.
    const typed = e.key.toLowerCase()
    return /^[a-z]$/.test(typed) ? typed === key : e.code === `Key${key.toUpperCase()}`
  }
  return e.key.toLowerCase() === key
}

function matches(e: KeyboardEvent, shortcut: Shortcut): boolean {
  const spec = typeof shortcut === 'string' ? shortcut : IS_MAC ? shortcut.mac : shortcut.other
  const parts = spec.split('+')
  const key = parts.pop() ?? ''
  const mods = new Set(parts)
  const wantMeta = IS_MAC && mods.has('mod')
  const wantCtrl = IS_MAC ? mods.has('ctrl') : mods.has('mod') || mods.has('ctrl')
  if (e.metaKey !== wantMeta || e.ctrlKey !== wantCtrl || e.altKey !== mods.has('alt')) return false
  // ⌘+ is typed as ⌘⇧= on most layouts, so Shift is optional for '='.
  if (key !== '=' && e.shiftKey !== mods.has('shift')) return false
  return keyMatches(e, key)
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select'))
}

// Only commands that have a handler take their key, so unwired shortcuts like ⌘S keep the browser default.
// Copy, cut and paste stay with the browser so its clipboard events fire; the editor listens to those.
const NATIVE = new Set<CommandId>(['copy', 'cut', 'paste'])

export function installKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || isEditable(e.target) || isModalOpen()) return
    for (const [id, shortcut] of Object.entries(SHORTCUTS) as [CommandId, Shortcut][]) {
      if (NATIVE.has(id) || !hasCommand(id) || !matches(e, shortcut)) continue
      e.preventDefault()
      runCommand(id)
      return
    }
  })
}
