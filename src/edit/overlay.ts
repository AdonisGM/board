import type { Element } from '../format/types'
import { SECTION_TITLE_BAND, union, type Point, type Rect } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore, elementBounds } from '../model/document'
import { editor } from '../model/editor'
import { arrowPoints } from './hit'
import { selection } from './selection'

// Selection outlines, handles, the marquee and snap guides, drawn in screen space
// so their size does not change with zoom. Only the handles take pointer events.

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate' | 'connect'
// A line to show while snapping: an alignment line, or a measured gap (`kind: 'gap'`).
export type Guide = { x1: number; y1: number; x2: number; y2: number; kind?: 'gap' }

// The box the handles sit on, in world units, rotated by `rotation` degrees around its centre.
export type Frame = { x: number; y: number; w: number; h: number; rotation: number; single: Element | null }

const SVG = 'http://www.w3.org/2000/svg'
const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const HANDLE_POS: Record<Exclude<Handle, 'rotate' | 'connect'>, [number, number]> = {
  nw: [0, 0],
  n: [0.5, 0],
  ne: [1, 0],
  e: [1, 0.5],
  se: [1, 1],
  s: [0.5, 1],
  sw: [0, 1],
  w: [0, 0.5],
}
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize']

// Arrows start from these elements' connection points.
export const connectable = (el: Element) => el.type !== 'arrow' && el.type !== 'stroke' && el.type !== 'sticker'

const CONNECT_GAP = 16

export type Overlay = {
  frame(): Frame | null
  hover(): string | null
  setMarquee(rect: Rect | null): void
  setGuides(guides: Guide[]): void
  setHover(id: string | null): void
  // The element an arrow being drawn would attach to: outlined, without connection points.
  setTarget(id: string | null): void
  setHidden(hidden: boolean): void
  render(): void
}

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

export function rotatePoint(p: Point, c: Point, degrees: number): Point {
  if (!degrees) return p
  const a = (degrees * Math.PI) / 180
  const dx = p.x - c.x
  const dy = p.y - c.y
  return { x: c.x + dx * Math.cos(a) - dy * Math.sin(a), y: c.y + dx * Math.sin(a) + dy * Math.cos(a) }
}

export function selectionFrame(ids: string[]): Frame | null {
  const board = documentStore.get().doc?.board
  if (!board || !ids.length) return null
  const els = ids.map((id) => board.elements[id]).filter(Boolean)
  if (els.length === 1 && els[0].type !== 'arrow') {
    const el = els[0]
    return { x: el.x, y: el.y, w: el.w, h: el.h, rotation: el.rotation ?? 0, single: el }
  }
  const box = union(els.flatMap((el) => elementBounds(board, el) ?? []))
  return box ? { ...box, rotation: 0, single: null } : null
}

export function mountOverlay(board: HTMLElement): Overlay {
  const root = svg('svg', { class: 'board-overlay' })
  board.append(root)
  let marquee: Rect | null = null
  let guides: Guide[] = []
  let hover: string | null = null
  let target: string | null = null
  let hidden = false
  let frame = 0

  const toScreen = (p: Point): Point => {
    const c = camera.get()
    return { x: p.x * c.z + c.x, y: p.y * c.z + c.y }
  }

  const poly = (pts: Point[], cls: string, closed = true) =>
    svg(closed ? 'polygon' : 'polyline', { points: pts.map((p) => toScreen(p)).map((p) => `${p.x},${p.y}`).join(' '), class: cls })

  const outline = (el: Element, cls: string) => {
    const board = documentStore.get().doc?.board
    if (!board) return null
    if (el.type === 'arrow') return poly(arrowPoints(board, el), cls, false)
    const top = el.type === 'container' ? el.y - SECTION_TITLE_BAND : el.y
    const c = { x: el.x + el.w / 2, y: el.y + el.h / 2 }
    const corners = [
      { x: el.x, y: top },
      { x: el.x + el.w, y: top },
      { x: el.x + el.w, y: el.y + el.h },
      { x: el.x, y: el.y + el.h },
    ].map((p) => rotatePoint(p, c, el.rotation ?? 0))
    return poly(corners, cls)
  }

  const render = () => {
    frame = 0
    root.replaceChildren()
    const doc = documentStore.get().doc
    if (!doc || hidden) return
    const board = doc.board
    const ids = selection.ids().filter((id) => board.elements[id])

    for (const id of new Set([hover, target])) {
      if (!id || selection.has(id) || !board.elements[id]) continue
      const node = outline(board.elements[id], 'ov-hover')
      if (node) root.append(node)
    }
    if (ids.length > 1 || (ids.length === 1 && board.elements[ids[0]].type === 'arrow')) {
      for (const id of ids) {
        const node = outline(board.elements[id], 'ov-member')
        if (node) root.append(node)
      }
    }

    const f = selectionFrame(ids)
    if (f && !(ids.length === 1 && board.elements[ids[0]].type === 'arrow')) {
      const c = { x: f.x + f.w / 2, y: f.y + f.h / 2 }
      const corner = (u: number, v: number) => rotatePoint({ x: f.x + f.w * u, y: f.y + f.h * v }, c, f.rotation)
      root.append(poly([corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], 'ov-frame'))
      const locked = ids.some((id) => board.elements[id].locked)
      if (!doc.readOnly && !locked) {
        const sticker = f.single?.type === 'sticker'
        for (const h of HANDLES) {
          if (sticker && h.length === 1) continue
          const [u, v] = HANDLE_POS[h as Exclude<Handle, 'rotate' | 'connect'>]
          const p = toScreen(corner(u, v))
          // Pick a resize cursor that matches the handle's direction after rotation.
          const angle = (((Math.atan2(v - 0.5, u - 0.5) * 180) / Math.PI + f.rotation + 360 + 22.5) % 180) / 45
          root.append(svg('rect', { x: p.x - 4.5, y: p.y - 4.5, width: 9, height: 9, rx: 2, class: 'ov-handle', 'data-handle': h, style: `cursor:${CURSORS[(Math.floor(angle) + 2) % 4]}` }))
        }
        if (f.single && f.single.type !== 'container') {
          // The rotate handle sits off the top-right corner, clear of the connection points.
          const tip = toScreen(corner(1, 0))
          const centre = toScreen(c)
          const len = Math.hypot(tip.x - centre.x, tip.y - centre.y) || 1
          const p = { x: tip.x + ((tip.x - centre.x) / len) * 18, y: tip.y + ((tip.y - centre.y) / len) * 18 }
          root.append(svg('circle', { cx: p.x, cy: p.y, r: 5.5, class: 'ov-handle ov-rotate', 'data-handle': 'rotate' }))
        }
      }
    }

    // Connection points on the element under the pointer: drag one to draw an arrow from it.
    const over = hover ? board.elements[hover] : null
    if (over && !doc.readOnly && connectable(over)) {
      const top = over.type === 'container' ? over.y - SECTION_TITLE_BAND : over.y
      const c = { x: over.x + over.w / 2, y: over.y + over.h / 2 }
      const sides: [number, number, number, number][] = [
        [over.x + over.w / 2, top, 0, -1],
        [over.x + over.w, over.y + over.h / 2, 1, 0],
        [over.x + over.w / 2, over.y + over.h, 0, 1],
        [over.x, over.y + over.h / 2, -1, 0],
      ]
      for (const [x, y, nx, ny] of sides) {
        const p = toScreen(rotatePoint({ x, y }, c, over.rotation ?? 0))
        const n = rotatePoint({ x: nx, y: ny }, { x: 0, y: 0 }, over.rotation ?? 0)
        root.append(
          svg('circle', { cx: p.x + n.x * CONNECT_GAP, cy: p.y + n.y * CONNECT_GAP, r: 5, class: 'ov-handle ov-connect', 'data-handle': 'connect', 'data-id': over.id }),
        )
      }
    }

    if (marquee) {
      const a = toScreen({ x: marquee.x, y: marquee.y })
      const b = toScreen({ x: marquee.x + marquee.w, y: marquee.y + marquee.h })
      root.append(svg('rect', { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y, class: 'ov-marquee' }))
    }
    for (const g of guides) {
      const a = toScreen({ x: g.x1, y: g.y1 })
      const b = toScreen({ x: g.x2, y: g.y2 })
      if (g.kind !== 'gap') {
        root.append(svg('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'ov-guide' }))
        continue
      }
      // A gap: a line between the two edges with a short tick at each end.
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1
      const nx = (-(b.y - a.y) / len) * 5
      const ny = ((b.x - a.x) / len) * 5
      root.append(
        svg('path', {
          d: `M${a.x},${a.y}L${b.x},${b.y}M${a.x + nx},${a.y + ny}L${a.x - nx},${a.y - ny}M${b.x + nx},${b.y + ny}L${b.x - nx},${b.y - ny}`,
          class: 'ov-gap',
        }),
      )
    }
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render)
  }
  selection.subscribe(schedule)
  editor.subscribe(schedule)
  camera.subscribe(schedule)
  documentStore.subscribe(schedule)

  return {
    frame: () => selectionFrame(selection.ids()),
    hover: () => hover,
    setMarquee(r) {
      marquee = r
      schedule()
    },
    setGuides(g) {
      guides = g
      schedule()
    },
    setHover(id) {
      if (id === hover) return
      hover = id
      schedule()
    },
    setTarget(id) {
      if (id === target) return
      target = id
      schedule()
    },
    setHidden(h) {
      hidden = h
      schedule()
    },
    render,
  }
}
