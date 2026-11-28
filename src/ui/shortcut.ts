export type Shortcut = string | { mac: string; other: string }

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)

const MAC_ORDER = ['ctrl', 'alt', 'shift', 'mod'] as const
const MAC_SYMBOLS: Record<(typeof MAC_ORDER)[number], string> = {
  ctrl: '⌃',
  alt: '⌥',
  shift: '⇧',
  mod: '⌘',
}

const KEY_NAMES: Record<string, { mac: string; other: string }> = {
  '=': { mac: '+', other: '=' },
  delete: { mac: '⌫', other: 'Del' },
  enter: { mac: '↩', other: 'Enter' },
  escape: { mac: '⎋', other: 'Esc' },
  left: { mac: '←', other: '←' },
  right: { mac: '→', other: '→' },
}

// Spec format: modifiers then key, joined by '+', e.g. 'shift+mod+s'. 'mod' is ⌘ on Mac, Ctrl elsewhere.
export function shortcutKeys(shortcut: Shortcut): string[] {
  const spec = typeof shortcut === 'string' ? shortcut : IS_MAC ? shortcut.mac : shortcut.other
  const parts = spec.split('+')
  const key = parts.pop() ?? ''
  const mods = new Set(parts)
  const keyLabel = KEY_NAMES[key]?.[IS_MAC ? 'mac' : 'other'] ?? key.toUpperCase()

  if (IS_MAC) return [...MAC_ORDER.filter((m) => mods.has(m)).map((m) => MAC_SYMBOLS[m]), keyLabel]

  const labels: string[] = []
  if (mods.has('ctrl') || mods.has('mod')) labels.push('Ctrl')
  if (mods.has('alt')) labels.push('Alt')
  if (mods.has('shift')) labels.push('Shift')
  return [...labels, keyLabel]
}

export function formatShortcut(shortcut: Shortcut): string {
  return shortcutKeys(shortcut).join(IS_MAC ? '' : '+')
}
