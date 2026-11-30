import type { Element, HtmlElement } from '../format/types'
import { inflate, intersects, type Rect } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore, elementBounds } from '../model/document'
import { arrowsAt } from '../model/arrow-slots'
import { editor, type Change } from '../model/editor'
import { onLocaleChange } from '../ui/i18n'
import { drawnSizes } from './drawn'
import { countVotes, createElementNode, placeEmbed, type RenderContext } from './elements'
import { showsSame } from './embed'
import { createFarView } from './far'
import { FAR_ZOOM } from './viewport'

type Entry = { id: string; index: number; el: Element; bounds: Rect | null }

export type Scene = {
  setMatches(ids: Set<string>): void
  flash(id: string): void
  mountedCount(): number
  node(id: string): HTMLElement | null
  // Elements whose label is hidden while the inline editor covers them.
  setEditing(id: string | null): void
  // The drawn size of an element's content, in world units, for elements that size to their text.
  measure(id: string): { w: number; h: number } | null
  // Whether anything on screen lies within this world rectangle.
  covers(rect: Rect): boolean
  // For trying the far view out: always, never, or by zoom and count (the default).
  farMode(mode: 'auto' | 'always' | 'never'): void
}

// Only elements near the viewport are in the DOM. Bounds are kept per element
// and recomputed only for what changed, so culling on every camera move and
// re-rendering after every edit stay cheap.
export function mountScene(world: HTMLElement, onEmbedSave: (el: HtmlElement, state: unknown) => void): Scene {
  let entries: Entry[] = []
  let ctx: RenderContext | null = null
  const nodes = new Map<string, HTMLElement | null>()
  const bounds = new Map<string, Rect | null>()
  const mounted = new Set<string>()
  let matches = new Set<string>()
  let editing: string | null = null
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
        if (editing === entry.id) node.classList.add('is-editing')
      }
      nodes.set(entry.id, node)
    }
    return nodes.get(entry.id) ?? null
  }

  const drop = (id: string) => {
    nodes.get(id)?.remove()
    nodes.delete(id)
    mounted.delete(id)
    bounds.delete(id)
    far.forget(id)
  }

  // Far out with many elements on screen, one canvas stands in for them all
  // (far.ts); the elements themselves are hidden and no more are made. Not while
  // text is being edited, which needs its element. Two thresholds, so hovering
  // around one does not flip back and forth.
  const FAR_ENTER = 400
  const FAR_LEAVE = 300
  let farOn = false
  let farMode: 'auto' | 'always' | 'never' = 'auto'
  const far = createFarView(world, () => schedule())
  const useFar = (): boolean => {
    if (farMode !== 'auto') return farMode === 'always' && !!ctx
    const cam = camera.get()
    if (cam.z >= FAR_ZOOM || editing || !ctx) return false
    const { w, h } = camera.viewport()
    const screen = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: w / cam.z, h: h / cam.z }
    let shown = 0
    for (const entry of entries) if (entry.bounds && intersects(entry.bounds, screen)) shown++
    return shown > (farOn ? FAR_LEAVE : FAR_ENTER)
  }

  const cull = () => {
    frame = 0
    farOn = useFar()
    world.style.visibility = farOn ? 'hidden' : ''
    if (farOn) {
      far.draw(ctx!.board, entries, matches)
      return
    }
    far.clear()
    const view = visibleRect()
    const grown: [string, HTMLElement][] = []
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
        if (entry.el.type === 'table' || entry.el.type === 'text') grown.push([entry.id, node])
      } else {
        node.remove()
        mounted.delete(entry.id)
      }
    }
    // Read after every node is in, so the browser lays them out once.
    for (const [id, node] of grown) drawnSizes.set(id, node.offsetWidth, node.offsetHeight)
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(cull)
  }

  const indexEntries = () => {
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId) return
    // The page can be gone for a moment when it is deleted, until another page is shown.
    const page = doc.board.pages.find((p) => p.id === pageId)
    if (!page) return
    entries = page.order.map((id, index) => {
      const el = doc.board.elements[id]
      if (!bounds.has(id)) bounds.set(id, elementBounds(doc.board, el))
      return { id, index, el, bounds: bounds.get(id)! }
    })
    for (const entry of entries) {
      const node = nodes.get(entry.id)
      if (node && node.style.zIndex !== String(entry.index)) node.style.zIndex = String(entry.index)
    }
  }

  const rebuild = () => {
    const { doc, pageId } = documentStore.get()
    const key = doc && pageId ? `${pageId}` : null
    if (shown === doc && key === (world.dataset.page ?? null)) return
    shown = doc
    world.replaceChildren()
    far.forgetAll()
    drawnSizes.clear()
    nodes.clear()
    bounds.clear()
    mounted.clear()
    entries = []
    ctx = null
    if (!doc || !pageId) {
      delete world.dataset.page
      return
    }
    world.dataset.page = pageId
    const page = doc.board.pages.find((p) => p.id === pageId)
    if (!page) return
    ctx = { board: doc.board, votes: countVotes(doc.board, page.order), onEmbedSave }
    indexEntries()
    cull()
  }

  // Redraw what an edit touched: the elements themselves, arrows attached to them, and vote badges.
  const apply = (change: Change) => {
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId || !ctx || (!change.ids.size && !change.pages.size)) return
    const board = doc.board
    const affected = new Set(change.ids)
    // Arrows attached to what changed, and the arrows beside them on the same
    // elements: those are spread out together, so a move can shift them all.
    const moved = new Set<string>()
    for (const id of change.ids) {
      const el = board.elements[id]
      if (el?.type === 'arrow') moved.add(id)
      for (const a of arrowsAt(board, id)) moved.add(a.id)
    }
    for (const id of moved) {
      affected.add(id)
      const a = board.elements[id]
      if (a?.type !== 'arrow') continue
      for (const end of [a.from, a.to]) if (typeof end === 'string') for (const near of arrowsAt(board, end)) affected.add(near.id)
    }
    const page = board.pages.find((p) => p.id === pageId)
    if (!page) return
    if ([...change.ids].some((id) => board.elements[id]?.type === 'sticker' || !board.elements[id])) {
      ctx.votes = countVotes(board, page.order)
      for (const id of page.order) if (board.elements[id]?.type === 'sticker') affected.add(id)
    }
    for (const id of affected) {
      const el = board.elements[id]
      const node = nodes.get(id)
      // A moved or resized embed keeps its frame: a new one would load the page inside again.
      if (el?.type === 'html' && node && showsSame(node, el)) {
        placeEmbed(node, el)
        bounds.delete(id)
        far.forget(id)
        continue
      }
      drop(id)
    }
    indexEntries()
    cull()
  }

  documentStore.subscribe(rebuild)
  editor.subscribe(apply)
  camera.subscribe(schedule)
  // A few elements carry words of the interface (a missing picture, a link within the board): drawn again in the new language.
  onLocaleChange(() => {
    for (const entry of entries) if (entry.el.type === 'image' || entry.el.type === 'link') drop(entry.id)
    indexEntries()
    cull()
  })
  rebuild()

  return {
    setMatches(ids) {
      for (const id of matches) nodes.get(id)?.classList.remove('is-match')
      matches = ids
      for (const id of matches) nodes.get(id)?.classList.add('is-match')
      if (farOn) schedule()
    },
    flash(id) {
      const node = nodes.get(id)
      if (!node) return
      node.classList.remove('is-flash')
      void node.offsetWidth
      node.classList.add('is-flash')
    },
    mountedCount: () => mounted.size,
    node: (id) => nodes.get(id) ?? null,
    setEditing(id) {
      if (editing) nodes.get(editing)?.classList.remove('is-editing')
      editing = id
      if (id) nodes.get(id)?.classList.add('is-editing')
      // Editing needs the element itself, so the far view steps aside.
      schedule()
    },
    farMode(mode) {
      farMode = mode
      schedule()
    },
    covers(rect) {
      if (farOn) return entries.some((e) => e.bounds !== null && intersects(e.bounds, rect))
      for (const id of mounted) {
        const b = bounds.get(id)
        if (b && intersects(b, rect)) return true
      }
      return false
    },
    measure(id) {
      const node = nodes.get(id)
      if (!node) return null
      // Layout sizes ignore the world's scale and the element's rotation.
      const min = node.style.minHeight
      node.style.minHeight = '0'
      const size = { w: Math.ceil(node.offsetWidth), h: Math.ceil(node.offsetHeight) }
      node.style.minHeight = min
      return size
    },
  }
}
