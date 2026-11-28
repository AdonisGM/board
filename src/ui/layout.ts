import { createBoardTitle } from './board-title'
import { installBuddy } from './brand/buddy'
import { createBrandButton } from './brand/surprise'
import { createEmptyState } from './empty'
import { createMenubar } from './menubar'
import { createNavbar } from './navbar'
import { createPageTabs } from './pages'
import { createSearch } from './search'
import { createToolbar } from './toolbar'
import { onLocaleChange } from './i18n'
import { own, scoped } from './scope'
import { view } from './view-settings'

type DockPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right' | 'context'

export type LayoutHooks = {
  onSearchMatches(ids: Set<string>): void
  // The properties bar for the selection; it reports when it has something to show.
  createProperties(onVisible: (visible: boolean) => void): HTMLElement
}

const rebuilt = new Set<() => void>()

// Told after the panels were built again, for code that keeps hold of them.
export function onPanelsRebuilt(fn: () => void): () => void {
  rebuilt.add(fn)
  return () => rebuilt.delete(fn)
}

// Layout boxes are called panels so they are never confused with card elements on the board.
export function mountLayout(root: HTMLElement, hooks: LayoutHooks): void {
  const ui = document.createElement('div')
  ui.className = 'ui'
  // The logo outlives rebuilds: it has no words in it, and it carries its own play.
  const brand = createBrandButton()

  // A new language rebuilds the panels in place. The board, the camera, the
  // selection and undo live outside them, so nothing else changes; toasts and
  // other things added to .ui later stay where they are.
  let panels: HTMLElement[] = []
  const build = () => {
    const take = scoped(() => (panels = createPanels(brand, hooks)))
    ui.prepend(...panels)
    return take
  }
  let takeDown = build()
  root.append(ui)
  installBuddy(brand)
  onLocaleChange(() =>
    // After the click that chose the language has finished with the old menus.
    queueMicrotask(() => {
      takeDown()
      for (const panel of panels) panel.remove()
      takeDown = build()
      for (const fn of rebuilt) fn()
    }),
  )
}

function createPanels(brand: HTMLElement, hooks: LayoutHooks): HTMLElement[] {
  const topLeft = createDock('top-left', { fade: true })
  // Keep the dock lit while a menu is open, even if the pointer wanders off.
  const menubar = createMenubar((open) => topLeft.classList.toggle('is-active', open))
  topLeft.append(createPanel('ui-panel--brand', brand), createPanel('ui-panel--bar', menubar))

  const topRight = createDock('top-right', { fade: true })
  topRight.append(createPanel('ui-panel--bar', createBoardTitle((visible) => topRight.toggleAttribute('hidden', !visible))))

  const bottomLeft = createDock('bottom-left', { fade: true })
  let hasBoard = false
  const syncPages = () => bottomLeft.toggleAttribute('hidden', !hasBoard || !view.get().pages)
  bottomLeft.append(
    createPanel(
      'ui-panel--bar',
      createPageTabs((visible) => {
        hasBoard = visible
        syncPages()
      }),
    ),
  )

  const bottomCenter = createDock('bottom-center', { fade: true })
  const toolbar = createPanel('ui-panel--bar', createToolbar())
  bottomCenter.append(toolbar, createPanel('ui-panel--bar ui-panel--search', createSearch(hooks.onSearchMatches)))

  // Shown only while there is something to style, so it stays lit instead of fading.
  const context = createDock('context')
  context.hidden = true
  context.append(createPanel('ui-panel--bar ui-panel--props', hooks.createProperties((visible) => (context.hidden = !visible))))

  const bottomRight = createDock('bottom-right', { fade: true })
  bottomRight.append(createPanel('ui-panel--column', createNavbar()))

  const syncView = () => {
    toolbar.toggleAttribute('hidden', !view.get().toolbar)
    syncPages()
  }
  own(view.subscribe(syncView))
  syncView()

  return [createEmptyState(), topLeft, topRight, bottomLeft, bottomCenter, context, bottomRight]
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
