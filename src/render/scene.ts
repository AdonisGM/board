import type { Element, HtmlElement } from '../format/types'
import { inflate, intersects, type Rect } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore, elementBounds } from '../model/document'
import { countVotes, createElementNode, type RenderContext } from './elements'

type Entry = { id: string; index: number; el: Element; bounds: Rect | null }

export type Scene = {
  setMatches(ids: Set<string>): void
  flash(id: string): void
  mountedCount(): number
}

// Only elements near the viewport are in the DOM. Bounds are computed once per
// page, so culling on every camera move is a cheap rectangle test per element.
export function mountScene(world: HTMLElement, onEmbedSave: (el: HtmlElement, state: unknown) => void): Scene {
  let entries: Entry[] = []
  let ctx: RenderContext | null = null
  const nodes = new Map<string, HTMLElement | null>()
  const mounted = new Set<string>()
  let matches = new Set<string>()
  let frame = 0
  let shown: unknown = null

  const visibleRect = (): Rect => {
    const { x, y, z } = camera.get()
    const { w, h } = camera.viewport()
    const r = { x: -x / z, y: -y / z, w: w / z, h: h / z }
    return inflate(r, r.w * 0.25, r.h * 0.25)
  }

  const nodeFor = (entry: Entry): HTMLElement | null => {
    if (!nodes.has(entry.id) && ctx) {
      const node = createElementNode(entry.el, ctx)
      if (node) {
        node.style.zIndex = String(entry.index)
        if (matches.has(entry.id)) node.classList.add('is-match')
      }
      nodes.set(entry.id, node)
    }
    return nodes.get(entry.id) ?? null
  }

  const cull = () => {
    frame = 0
    const view = visibleRect()
    for (const entry of entries) {
      const visible = entry.bounds !== null && intersects(entry.bounds, view)
      if (visible === mounted.has(entry.id)) continue
      // An embed stays mounted once shown: removing its frame would reload the page inside and lose unsaved state.
      if (!visible && entry.el.type === 'html') continue
      const node = nodeFor(entry)
      if (!node) continue
      if (visible) {
        world.append(node)
        mounted.add(entry.id)
      } else {
        node.remove()
        mounted.delete(entry.id)
      }
    }
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(cull)
  }

  const rebuild = () => {
    const { doc, pageId } = documentStore.get()
    const key = doc && pageId ? `${pageId}` : null
    if (shown === doc && key === (world.dataset.page ?? null)) return
    shown = doc
    world.replaceChildren()
    nodes.clear()
    mounted.clear()
    entries = []
    ctx = null
    if (!doc || !pageId) {
      delete world.dataset.page
      return
    }
    world.dataset.page = pageId
    const page = doc.board.pages.find((p) => p.id === pageId)!
    ctx = { board: doc.board, votes: countVotes(doc.board, page.order), onEmbedSave }
    entries = page.order.map((id, index) => {
      const el = doc.board.elements[id]
      return { id, index, el, bounds: elementBounds(doc.board, el) }
    })
    cull()
  }

  documentStore.subscribe(rebuild)
  camera.subscribe(schedule)
  rebuild()

  return {
    setMatches(ids) {
      for (const id of matches) nodes.get(id)?.classList.remove('is-match')
      matches = ids
      for (const id of matches) nodes.get(id)?.classList.add('is-match')
    },
    flash(id) {
      const node = nodes.get(id)
      if (!node) return
      node.classList.remove('is-flash')
      void node.offsetWidth
      node.classList.add('is-flash')
    },
    mountedCount: () => mounted.size,
  }
}
