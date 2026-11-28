import type { Board, Element } from '../format/types'
import { routeArrow } from '../geometry/arrow-route'
import { rotatedBounds, SECTION_TITLE_BAND, type Point, type Rect } from '../geometry/bounds'
import { elementBounds, elementBox } from '../model/document'
import { drawnSize } from '../render/drawn'

// Hit testing in world coordinates, top-most element first.

function toLocal(el: { x: number; y: number; w: number; h: number; rotation?: number }, p: Point): Point {
  if (!el.rotation) return p
  const cx = el.x + el.w / 2
  const cy = el.y + el.h / 2
  const a = (-el.rotation * Math.PI) / 180
  const dx = p.x - cx
  const dy = p.y - cy
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) }
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = dx * dx + dy * dy
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function arrowPoints(board: Board, el: Extract<Element, { type: 'arrow' }>): Point[] {
  return (
    routeArrow(el, (id) => {
      const t = board.elements[id]
      return t ? elementBox(t) : null
    })?.points ?? []
  )
}

// `slop` is the pick radius in world units (a few screen pixels at the current zoom).
export function hits(board: Board, el: Element, p: Point, slop: number): boolean {
  if (el.type === 'arrow') {
    const pts = arrowPoints(board, el)
    for (let i = 1; i < pts.length; i++) if (distanceToSegment(p, pts[i - 1], pts[i]) <= slop + (el.width ?? 2)) return true
    return false
  }
  const { w, h } = drawnSize(el)
  const q = toLocal({ ...el, w, h }, p)
  const inside = q.x >= el.x - slop && q.x <= el.x + w + slop && q.y >= el.y - slop && q.y <= el.y + h + slop
  if (el.type !== 'container') return inside
  // A section is picked by its title band or its frame, so the space inside stays free for selecting its contents.
  const band = q.x >= el.x && q.x <= el.x + el.w && q.y >= el.y - SECTION_TITLE_BAND && q.y < el.y
  const innerX = q.x > el.x + slop * 2 && q.x < el.x + el.w - slop * 2
  const innerY = q.y > el.y + slop * 2 && q.y < el.y + el.h - slop * 2
  return band || (inside && !(innerX && innerY))
}

export function hitTest(board: Board, order: string[], p: Point, slop: number, includeLocked = false): string | null {
  for (let i = order.length - 1; i >= 0; i--) {
    const el = board.elements[order[i]]
    if (!el || (el.locked && !includeLocked)) continue
    if (hits(board, el, p, slop)) return el.id
  }
  return null
}

// The box marquee selection tests: what is drawn, with no padding. An arrow is its
// path, a section its frame, text and tables their drawn size.
export function visibleBounds(board: Board, el: Element): Rect | null {
  if (el.type === 'arrow') {
    const pts = arrowPoints(board, el)
    if (!pts.length) return null
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    const x = Math.min(...xs)
    const y = Math.min(...ys)
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  }
  if (el.type === 'container') return { x: el.x, y: el.y, w: el.w, h: el.h }
  if (el.type === 'text' || el.type === 'table') {
    // Drawn boxes turn about their own centre, as the renderer rotates them.
    const { w, h } = drawnSize(el)
    return rotatedBounds({ x: el.x, y: el.y, w, h }, el.rotation ?? 0)
  }
  return elementBounds(board, el)
}

// Elements lying entirely inside a rectangle (marquee selection), judged by what is drawn.
export function elementsIn(board: Board, order: string[], r: Rect, includeLocked = false): string[] {
  return order.filter((id) => {
    const el = board.elements[id]
    if (!el || (el.locked && !includeLocked)) return false
    const b = visibleBounds(board, el)
    return !!b && b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h
  })
}
