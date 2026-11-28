import { TOOL_IDS } from '../model/tools'
import { hasCommand, registerCommand, SHORTCUTS } from './commands'
import { createDialog } from './dialog'
import { t, type CommandId } from './i18n'
import { MENUS } from './menus'
import { IS_MAC, shortcutKeys } from './shortcut'

type Row = { label: string; keys?: string[]; text?: string }
type Group = { title: string; rows: Row[] }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const label = (id: CommandId) => t.commands[id].replace(/…$/, '')

// Built from the same shortcut table as the menus and tooltips, grouped the way the menus are.
function groups(): Group[] {
  const fromCommands = (title: string, ids: readonly CommandId[]): Group => ({
    title,
    rows: ids.flatMap((id) => {
      const shortcut = SHORTCUTS[id]
      return shortcut && hasCommand(id) ? [{ label: label(id), keys: shortcutKeys(shortcut) }] : []
    }),
  })

  const h = t.shortcutsHelp
  const navigation: Group = {
    title: h.navigation,
    rows: [
      { label: h.pan, keys: ['Space'], text: `+ ${h.drag}` },
      { label: h.panMouse, text: h.mouseDrag },
      { label: h.panTrackpad, text: h.twoFingers },
      { label: h.zoom, text: h.wheelOrPinch },
    ],
  }

  const shift = IS_MAC ? '⇧' : 'Shift'
  const alt = IS_MAC ? '⌥' : 'Alt'
  const mod = IS_MAC ? '⌘' : 'Ctrl'
  const editing: Group = {
    title: h.editing,
    rows: [
      { label: h.keepTool, text: h.doubleClickTool },
      { label: h.leaveTool, keys: ['Esc'], text: h.escOrRight },
      { label: h.contextMenu, text: h.rightClick },
      { label: h.addToSelection, keys: [shift], text: `+ ${h.click}` },
      { label: h.selectInGroup, text: h.clickAgain },
      { label: h.selectArea, text: h.dragEmpty },
      { label: h.moveGrid, keys: [shift], text: `+ ${h.drag}` },
      { label: h.moveFree, keys: [alt], text: `+ ${h.drag}` },
      { label: h.resizeGrid, keys: [shift], text: `+ ${h.dragHandle}` },
      { label: h.resizeRatio, keys: [mod], text: `+ ${h.dragHandle}` },
      { label: h.resizeCentre, keys: [alt], text: `+ ${h.dragHandle}` },
      { label: h.rotateSteps, keys: [shift], text: `+ ${h.drag}` },
      { label: h.square, keys: [shift], text: `+ ${h.drag}` },
      { label: h.nudge, text: h.arrows },
      { label: h.editText, keys: ['Enter'], text: h.doubleClick },
      { label: h.nextCell, keys: ['Tab'] },
      { label: h.openLink, keys: [mod], text: `+ ${h.click}` },
      { label: h.drawArrow, text: h.connectPoint },
      { label: h.reconnect, text: h.dragEnd },
      { label: h.addBend, text: h.dragMidpoint },
      { label: h.removeBend, text: h.doubleClickBend },
      { label: h.pickCell, text: h.clickCell },
      { label: h.resizeColumn, text: h.dragColumnLine },
    ],
  }

  const menus = MENUS.map((menu) =>
    fromCommands(
      t.menu[menu.id],
      menu.items.flatMap((entry) =>
        entry === 'separator' ? [] : 'submenu' in entry ? entry.items.flatMap((sub) => (sub === 'separator' ? [] : [sub.command])) : [entry.command],
      ),
    ),
  )

  return [fromCommands(h.tools, TOOL_IDS), navigation, editing, ...menus].filter((g) => g.rows.length > 0)
}

function renderRow(row: Row): HTMLElement {
  const item = el('div', 'ui-keys-row')
  item.append(el('dt', 'ui-keys-label', row.label))
  const value = el('dd', 'ui-keys-value')
  for (const key of row.keys ?? []) value.append(el('kbd', 'ui-kbd', key))
  if (row.text) value.append(el('span', 'ui-keys-text', row.text))
  item.append(value)
  return item
}

export function registerShortcutsHelp(): void {
  const dialog = createDialog(t.shortcutsHelp.title, { className: 'ui-shortcuts', header: true })
  const head = dialog.header!
  head.append(el('h2', 'ui-dialog-title', t.shortcutsHelp.title), el('p', 'ui-shortcuts-note', t.shortcutsHelp.note))

  const grid = el('div', 'ui-shortcuts-grid')
  for (const group of groups()) {
    const section = el('section', 'ui-keys-group')
    const list = el('dl', 'ui-keys-list')
    for (const row of group.rows) list.append(renderRow(row))
    section.append(el('h3', 'ui-keys-title', group.title), list)
    grid.append(section)
  }

  dialog.body.append(grid)
  // The note talks about ⌘; on other platforms the keycaps already say Ctrl.
  if (!IS_MAC) head.querySelector('.ui-shortcuts-note')?.remove()
  registerCommand('shortcuts', dialog.open)
}
