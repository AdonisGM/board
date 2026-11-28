import { documentStore, showPage } from '../model/document'
import { t } from './i18n'

// One tab per page, in file order. The dock hides itself while no board is open.
export function createPageTabs(onVisibility: (visible: boolean) => void): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-pages'
  bar.setAttribute('role', 'tablist')
  bar.setAttribute('aria-label', t.viewer.pages)

  const render = () => {
    const { doc, pageId } = documentStore.get()
    onVisibility(!!doc)
    if (!doc) {
      bar.replaceChildren()
      return
    }
    bar.replaceChildren(
      ...doc.board.pages.map((page) => {
        const tab = document.createElement('button')
        tab.type = 'button'
        tab.className = 'ui-page-tab'
        tab.setAttribute('role', 'tab')
        tab.setAttribute('aria-selected', String(page.id === pageId))
        tab.textContent = page.title
        tab.addEventListener('click', () => showPage(page.id))
        return tab
      }),
    )
  }
  documentStore.subscribe(render)
  render()
  return bar
}
