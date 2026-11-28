import type { CommandId, MenuId } from './i18n'

export type MenuEntry = { command: CommandId; checked?: boolean } | 'separator'
export type MenuDef = { id: MenuId; items: MenuEntry[] }

// Commands are not wired yet; this is the menu layout only.
export const MENUS: MenuDef[] = [
  {
    id: 'file',
    items: [
      { command: 'newBoard' },
      { command: 'open' },
      'separator',
      { command: 'save' },
      { command: 'saveAs' },
      { command: 'rename' },
      'separator',
      { command: 'import' },
      { command: 'exportPng' },
      { command: 'exportSvg' },
      { command: 'exportJsonCanvas' },
    ],
  },
  {
    id: 'edit',
    items: [
      { command: 'undo' },
      { command: 'redo' },
      'separator',
      { command: 'cut' },
      { command: 'copy' },
      { command: 'paste' },
      { command: 'duplicate' },
      { command: 'delete' },
      'separator',
      { command: 'selectAll' },
      { command: 'find' },
    ],
  },
  {
    id: 'view',
    items: [
      { command: 'zoomIn' },
      { command: 'zoomOut' },
      { command: 'zoomActual' },
      { command: 'zoomFit' },
      { command: 'zoomSelection' },
      'separator',
      { command: 'centerView' },
      { command: 'goBack' },
      'separator',
      { command: 'showGrid', checked: true },
      { command: 'snapGrid', checked: true },
      { command: 'snapObjects', checked: true },
      'separator',
      { command: 'darkMode', checked: true },
      { command: 'fullScreen' },
    ],
  },
  {
    id: 'arrange',
    items: [
      { command: 'bringToFront' },
      { command: 'bringForward' },
      { command: 'sendBackward' },
      { command: 'sendToBack' },
      'separator',
      { command: 'group' },
      { command: 'ungroup' },
      'separator',
      { command: 'lock' },
    ],
  },
  {
    id: 'window',
    items: [
      { command: 'toolbar', checked: true },
      { command: 'pages', checked: false },
      { command: 'comments', checked: false },
    ],
  },
  {
    id: 'help',
    items: [{ command: 'shortcuts' }, { command: 'fileFormat' }, 'separator', { command: 'about' }],
  },
]
