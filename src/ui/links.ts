import { hrefKind } from '../format/links'
import { documentStore, flyToElement } from '../model/document'
import { tools } from '../model/tools'

let flash: (id: string) => void = () => {}

export function setFlash(fn: (id: string) => void): void {
  flash = fn
}

// `#id` flies to the element (and becomes the page's deep link); http, https and mailto open in a new tab.
export function followHref(href: string): void {
  const kind = hrefKind(href)
  if (kind === 'external') {
    // A mail link opened in a new tab would leave that tab empty behind the mail app.
    if (/^mailto:/i.test(href)) location.href = href
    else window.open(href, '_blank', 'noopener,noreferrer')
    return
  }
  if (kind !== 'internal') return
  const id = href.slice(1)
  const ms = flyToElement(id)
  if (ms === null) return
  history.replaceState(null, '', `#${id}`)
  window.setTimeout(() => flash(id), ms)
}

// While editing with the Select tool a click selects, so links follow on ⌘/Ctrl+click.
// With the Hand tool, or on a read-only board, a plain click follows them.
export function installLinks(world: HTMLElement): void {
  world.addEventListener('click', (e) => {
    const target = (e.target as Element).closest<HTMLElement>('[data-href]')
    if (!target || target.closest('iframe')) return
    const editable = !!documentStore.get().doc && !documentStore.get().doc!.readOnly
    if (editable && tools.get() === 'toolSelect' && !e.metaKey && !e.ctrlKey) return
    e.preventDefault()
    followHref(target.dataset.href!)
  })

  // A URL ending in #id opens the board at that element.
  const followHash = () => {
    const id = decodeURIComponent(location.hash.slice(1))
    if (id && documentStore.get().doc?.board.elements[id]) followHref(`#${id}`)
  }
  window.addEventListener('hashchange', followHash)
  let lastDoc: unknown = null
  documentStore.subscribe(() => {
    const { doc } = documentStore.get()
    if (doc === lastDoc) return
    const switching = lastDoc !== null
    lastDoc = doc
    // A fragment left over from the previous board means nothing in the next one.
    if (switching) {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search)
      return
    }
    // Wait a frame so the first page is laid out before flying.
    requestAnimationFrame(followHash)
  })
}
