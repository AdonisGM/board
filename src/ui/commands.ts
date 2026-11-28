import type { CommandId } from './i18n'
import type { Shortcut } from './shortcut'

// One table so menus, tooltips and (later) key handling never disagree.
// Single-key shortcuts are reserved for tools; everything else needs a modifier.
export const SHORTCUTS: Partial<Record<CommandId, Shortcut>> = {
  open: 'mod+o',
  save: 'mod+s',
  saveAs: 'shift+mod+s',
  exportPng: 'shift+mod+e',
  undo: 'mod+z',
  redo: 'shift+mod+z',
  cut: 'mod+x',
  copy: 'mod+c',
  paste: 'mod+v',
  duplicate: 'mod+d',
  delete: 'delete',
  selectAll: 'mod+a',
  find: 'mod+f',
  zoomIn: 'mod+=',
  zoomOut: 'mod+-',
  zoomActual: 'mod+0',
  zoomFit: 'shift+1',
  zoomSelection: 'shift+2',
  centerView: 'shift+0',
  showGrid: "mod+'",
  snapGrid: "shift+mod+'",
  darkMode: 'alt+shift+d',
  // Browsers keep F11 for their own full screen, so the page uses Ctrl+Shift+F there.
  fullScreen: { mac: 'ctrl+mod+f', other: 'shift+mod+f' },
  bringToFront: 'alt+mod+]',
  bringForward: 'mod+]',
  sendBackward: 'mod+[',
  sendToBack: 'alt+mod+[',
  group: 'mod+g',
  ungroup: 'shift+mod+g',
  lock: 'shift+mod+l',
  shortcuts: 'mod+/',
  toolSelect: 'v',
  toolHand: 'h',
  toolNote: 'n',
  toolShape: 'r',
  toolText: 't',
  toolSection: 'f',
  toolArrow: 'a',
  toolPen: 'p',
  toolImage: 'i',
  toolTable: 'b',
  toolEmbed: 'e',
  toolLink: 'k',
  toolSticker: 's',
  toolComment: 'c',
}

const handlers = new Map<CommandId, () => void>()

export function registerCommand(id: CommandId, run: () => void): void {
  handlers.set(id, run)
}

export function hasCommand(id: CommandId): boolean {
  return handlers.has(id)
}

export function runCommand(id: CommandId): boolean {
  const run = handlers.get(id)
  run?.()
  return !!run
}
