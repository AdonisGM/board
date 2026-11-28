import { createBrandMark } from './brand/brand'
import { createMenubar } from './menubar'
import { createNavbar } from './navbar'
import { createSearch } from './search'
import { createToolbar } from './toolbar'

type DockPosition = 'top-left' | 'bottom-center' | 'bottom-right'

// Layout boxes are called panels so they are never confused with card elements on the board.
export function mountLayout(root: HTMLElement): void {
  const ui = document.createElement('div')
  ui.className = 'ui'

  const topLeft = createDock('top-left', { fade: true })
  // Keep the dock lit while a menu is open, even if the pointer wanders off.
  const menubar = createMenubar((open) => topLeft.classList.toggle('is-active', open))
  topLeft.append(
    createPanel('ui-panel--brand', createBrandMark()),
    createPanel('ui-panel--bar', menubar),
  )

  const bottomCenter = createDock('bottom-center', { fade: true })
  bottomCenter.append(
    createPanel('ui-panel--bar', createToolbar()),
    createPanel('ui-panel--bar ui-panel--search', createSearch()),
  )

  const bottomRight = createDock('bottom-right', { fade: true })
  bottomRight.append(createPanel('ui-panel--column', createNavbar()))

  ui.append(topLeft, bottomCenter, bottomRight)
  root.append(ui)
}

function createDock(position: DockPosition, opts: { fade?: boolean } = {}): HTMLElement {
  const el = document.createElement('div')
  el.className = `ui-dock ui-dock--${position}`
  if (opts.fade) el.classList.add('ui-fade')
  return el
}

function createPanel(modifier: string, ...children: HTMLElement[]): HTMLElement {
  const el = document.createElement('div')
  el.className = `ui-panel ${modifier}`
  el.append(...children)
  return el
}
