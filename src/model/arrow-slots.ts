import type { ArrowElement, Board, Element } from '../format/types'
import { autoSide, routeArrow, type ArrowPath, type Side } from '../geometry/arrow-route'
import type { Point, Rect } from '../geometry/bounds'

// Several arrows on one side of an element spread out along it, SPACING apart
// around its middle, in the order their other ends lie in, so they neither meet
// in one point nor cross. (The Claude whiteboard spaces them the same way.)
const SPACING = 24
// Kept clear at each corner when a short side has to squeeze its arrows.
const MARGIN = 12

// Which arrows touch which element, rebuilt after any change to the board.
let epoch = 0
export function boardChanged(): void {
  epoch++
}
const cache = new WeakMap<Board['elements'], { epoch: number; byElement: Map<string, ArrowElement[]> }>()

function attachments(board: Board): Map<string, ArrowElement[]> {
  const cached = cache.get(board.elements)
  if (cached?.epoch === epoch) return cached.byElement
  const byElement = new Map<string, ArrowElement[]>()
  for (const el of Object.values(board.elements)) {
    if (el.type !== 'arrow') continue
    for (const end of new Set([el.from, el.to])) {
      if (typeof end !== 'string') continue
      const list = byElement.get(end)
      if (list) list.push(el)
      else byElement.set(end, [el])
    }
  }
  cache.set(board.elements, { epoch, byElement })
  return byElement
}

// The arrows attached to an element.
export const arrowsAt = (board: Board, id: string): readonly ArrowElement[] => attachments(board).get(id) ?? []

const boxOf = (el: Element | undefined): Rect | null => (el && el.type !== 'arrow' ? { x: el.x, y: el.y, w: el.w, h: el.h } : null)
const centerOf = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

type EndName = 'from' | 'to'

// Where an arrow heads from one end: its nearest bend, or its other end.
function toward(board: Board, arrow: ArrowElement, end: EndName): Point | null {
  const bends = arrow.bends ?? []
  const bend = end === 'from' ? bends[0] : bends[bends.length - 1]
  if (bend) return { x: bend[0], y: bend[1] }
  const other = end === 'from' ? arrow.to : arrow.from
  if (typeof other !== 'string') return { x: other[0], y: other[1] }
  const box = boxOf(board.elements[other])
  return box ? centerOf(box) : null
}

// The side an arrow meets an element on, as the router picks it.
function sideAt(board: Board, arrow: ArrowElement, end: EndName, box: Rect): Side | null {
  const side = end === 'from' ? arrow.fromSide : arrow.toSide
  if (side && side !== 'auto') return side
  const at = toward(board, arrow, end)
  return at ? autoSide(box, at) : null
}

function offsetAt(board: Board, arrow: ArrowElement, end: EndName): number {
  const id = arrow[end]
  if (typeof id !== 'string') return 0
  const box = boxOf(board.elements[id])
  if (!box) return 0
  const side = sideAt(board, arrow, end, box)
  if (!side) return 0
  const upright = side === 'left' || side === 'right'
  const sharing: { key: number; id: string; end: EndName }[] = []
  for (const other of arrowsAt(board, id)) {
    for (const e of ['from', 'to'] as const) {
      if (other[e] !== id || sideAt(board, other, e, box) !== side) continue
      const at = toward(board, other, e)
      sharing.push({ key: at ? (upright ? at.y : at.x) : 0, id: other.id, end: e })
    }
  }
  if (sharing.length < 2) return 0
  sharing.sort((a, b) => a.key - b.key || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.end === 'from' ? -1 : 1))
  const index = sharing.findIndex((s) => s.id === arrow.id && s.end === end)
  const room = (upright ? box.h : box.w) - 2 * MARGIN
  const step = Math.max(0, Math.min(SPACING, room / (sharing.length - 1)))
  return (index - (sharing.length - 1) / 2) * step
}

// An arrow's path on its board, with its ends spread out from other arrows on the same sides.
export function routeOnBoard(board: Board, arrow: ArrowElement): ArrowPath | null {
  return routeArrow(arrow, (id) => boxOf(board.elements[id]), { from: offsetAt(board, arrow, 'from'), to: offsetAt(board, arrow, 'to') })
}
