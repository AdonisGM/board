import { getLocale, t, type CommandId, type MenuId, type SubmenuId } from './i18n'
import { AUTO_LOCK_MINUTES, autoLockCommand, isFullScreen, view } from './view-settings'

// `checked` and `label` may be functions, read each time the menu opens; `label`
// replaces the command's own name where the menu around it already says it.
export type MenuCommand = { command: CommandId; checked?: boolean | (() => boolean); label?: () => string }
export type SubmenuEntry = { submenu: SubmenuId; items: (MenuCommand | 'separator')[] }
export type MenuEntry = MenuCommand | SubmenuEntry | 'separator'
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
      { command: 'password' },
      { command: 'lockBoard' },
      {
        submenu: 'autoLock',
        items: AUTO_LOCK_MINUTES.map((minutes) => ({
          command: autoLockCommand(minutes),
          checked: () => view.get().autoLock === minutes,
          label: () => t.lock.after[minutes || 'off'],
        })),
      },
      'separator',
      { command: 'import' },
      {
        submenu: 'export',
        items: [
          { command: 'exportPng', label: () => t.exporting.menu.png },
          { command: 'exportSvg', label: () => t.exporting.menu.svg },
          { command: 'exportPdf', label: () => t.exporting.menu.pdf },
          'separator',
          { command: 'exportJsonCanvas', label: () => t.exporting.menu.canvas },
        ],
      },
      'separator',
      { command: 'closeBoard' },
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
