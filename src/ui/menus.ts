import { getLocale, type CommandId, type MenuId } from './i18n'
import { isFullScreen, view } from './view-settings'

// `checked` may be a function, read each time the menu opens.
export type MenuEntry = { command: CommandId; checked?: boolean | (() => boolean) } | 'separator'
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
      { command: 'showGrid', checked: () => view.get().grid },
      { command: 'snapGrid', checked: () => view.get().snapGrid },
      { command: 'snapObjects', checked: () => view.get().snapObjects },
      'separator',
      { command: 'darkMode', checked: () => view.get().theme === 'dark' },
      { command: 'playfulLogo', checked: () => view.get().playful },
      { command: 'fullScreen', checked: isFullScreen },
      'separator',
      { command: 'languageEnglish', checked: () => getLocale() === 'en' },
      { command: 'languageVietnamese', checked: () => getLocale() === 'vi' },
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
      { command: 'toolbar', checked: () => view.get().toolbar },
      { command: 'pages', checked: () => view.get().pages },
      { command: 'comments', checked: false },
    ],
  },
  {
    id: 'help',
    items: [
      { command: 'shortcuts' },
      { command: 'fileFormat' },
      'separator',
      { command: 'claudeSkill' },
      { command: 'openExample' },
      'separator',
      { command: 'about' },
    ],
  },
]
