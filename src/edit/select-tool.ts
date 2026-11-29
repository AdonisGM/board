import type { Board, Element } from '../format/types'
import type { Point, Rect } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { editor, type Transaction } from '../model/editor'
import { tools } from '../model/tools'
import { DOUBLE_TAP_REACH, DOUBLE_TAP_TIME, FINGER_REACH, LONG_PRESS, TAP_TIME, TOUCH_SLOP, touch } from '../render/touch'
import type { BoardContext } from '../render/viewport'
import { view } from '../ui/view-settings'
import { elementsIn, hits, hitTest, visibleBounds } from './hit'
import { GRID, groupMates, moveBy, reparent, snap, withDependents } from './ops'
import { connectable, rotatePoint, type Frame, type Guide, type Handle, type Overlay } from './overlay'
import { selection } from './selection'
import { resizeCol, scaleCols } from './table'
import { tableCell } from './table-cell'

const DRAG_START = 3
const SNAP_PX = 6
const MIN_SIZE = 8

type Drag =
  // `again`: the press was on a group that was already selected (a click then picks the one element).
  // `finger`: a finger's press, which selects only once it turns out to be a tap or a drag.
  | {
      kind: 'pending'
      start: Point
      screen: Point
      hit: string | null
      shift: boolean
      deselect?: string[]
      again?: boolean
      finger?: { id: number; timer: number }
    }
  | { kind: 'move'; start: Point; tx: Transaction; applied: Point; startBox: Rect; targets: { xs: number[]; ys: number[]; boxes: Rect[] } }
  | { kind: 'marquee'; start: Point; base: string[] }
  | { kind: 'resize'; handle: Handle; tx: Transaction; frame: Frame; originals: Map<string, Element>; targets: Targets }
  | { kind: 'rotate'; tx: Transaction; frame: Frame; startAngle: number; original: number }
  | { kind: 'arrow'; id: string; part: 'from' | 'to' | 'bend'; index: number; tx: Transaction }
  | { kind: 'column'; id: string; col: string; startX: number; startW: number; tx: Transaction }

export function toWorld(clientX: number, clientY: number): Point {
  const c = camera.get()
  return { x: (clientX - c.x) / c.z, y: (clientY - c.y) / c.z }
}

export const canEdit = () => {
  const doc = documentStore.get().doc
  return !!doc && !doc.readOnly
}

const pageOrder = () => {
  const { doc, pageId } = documentStore.get()
  return doc?.board.pages.find((p) => p.id === pageId)?.order ?? []
}

// Edges and centres of everything visible that is not moving, for object snapping.
function snapTargets(moving: Set<string>): { xs: number[]; ys: number[]; boxes: Rect[] } {
  const board = documentStore.get().doc!.board
  const c = camera.get()
  const { w, h } = camera.viewport()
  const view = { x: -c.x / c.z, y: -c.y / c.z, w: w / c.z, h: h / c.z }
  const xs: number[] = []
  const ys: number[] = []
  const boxes: Rect[] = []
  for (const id of pageOrder()) {
    if (moving.has(id)) continue
    const el = board.elements[id]
    if (!el || el.type === 'arrow' || el.type === 'sticker') continue
    const b = visibleBounds(board, el)
    if (!b || b.x > view.x + view.w || b.y > view.y + view.h || b.x + b.w < view.x || b.y + b.h < view.y) continue
    boxes.push(b)
    xs.push(b.x, b.x + b.w / 2, b.x + b.w)
    ys.push(b.y, b.y + b.h / 2, b.y + b.h)
  }
  return { xs, ys, boxes }
}

function selectionBox(ids: Iterable<string>): Rect | null {
  const board = documentStore.get().doc?.board
  if (!board) return null
  const boxes = [...ids].flatMap((id) => (board.elements[id] ? (visibleBounds(board, board.elements[id]) ?? []) : []))
  if (!boxes.length) return null
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  return { x: x0, y: y0, w: Math.max(...boxes.map((b) => b.x + b.w)) - x0, h: Math.max(...boxes.map((b) => b.y + b.h)) - y0 }
}

type Targets = { xs: number[]; ys: number[]; boxes: Rect[] }
type Candidate = { d: number; marks: (box: Rect) => Guide[] }

const right = (b: Rect) => b.x + b.w
const bottom = (b: Rect) => b.y + b.h

// A measured gap between two boxes along one axis, drawn at the middle of where they overlap across it.
function gapMark(axis: 'x' | 'y', a: Rect, b: Rect, from: number, to: number): Guide {
  if (axis === 'x') {
    const y = (Math.max(a.y, b.y) + Math.min(bottom(a), bottom(b))) / 2
    return { x1: from, y1: y, x2: to, y2: y, kind: 'gap' }
  }
  const x = (Math.max(a.x, b.x) + Math.min(right(a), right(b))) / 2
  return { x1: x, y1: from, x2: x, y2: to, kind: 'gap' }
}

// Positions along `axis` that space the box evenly: halfway between its neighbours, or
// as far from one neighbour as that neighbour is from the next. Like draw.io's spacing guides.
function spacing(axis: 'x' | 'y', box: Rect, boxes: Rect[], limit: number): Candidate | null {
  const [pos, size, end] = axis === 'x' ? ([(b: Rect) => b.x, (b: Rect) => b.w, right] as const) : ([(b: Rect) => b.y, (b: Rect) => b.h, bottom] as const)
  const across = (o: Rect) => (axis === 'x' ? o.y < bottom(box) && bottom(o) > box.y : o.x < right(box) && right(o) > box.x)
  const line = boxes.filter(across)
  const mid = pos(box) + size(box) / 2
  const before = line.filter((o) => end(o) <= mid).sort((a, b) => end(b) - end(a))
  const after = line.filter((o) => pos(o) >= mid).sort((a, b) => pos(a) - pos(b))
  const options: { at: number; marks: (b: Rect) => Guide[] }[] = []
  const prev = before[0]
  const next = after[0]
  if (prev && next) {
    const at = (end(prev) + pos(next) - size(box)) / 2
    if (at >= end(prev) && at + size(box) <= pos(next)) options.push({ at, marks: (b) => [gapMark(axis, prev, b, end(prev), pos(b)), gapMark(axis, b, next, end(b), pos(next))] })
  }
  if (prev) {
    const prev2 = line.filter((o) => end(o) <= pos(prev)).sort((a, b) => end(b) - end(a))[0]
    if (prev2) {
      const at = end(prev) + (pos(prev) - end(prev2))
      options.push({ at, marks: (b) => [gapMark(axis, prev2, prev, end(prev2), pos(prev)), gapMark(axis, prev, b, end(prev), pos(b))] })
    }
  }
  if (next) {
    const next2 = line.filter((o) => pos(o) >= end(next)).sort((a, b) => pos(a) - pos(b))[0]
    if (next2) {
      const at = pos(next) - (pos(next2) - end(next)) - size(box)
      options.push({ at, marks: (b) => [gapMark(axis, b, next, end(b), pos(next)), gapMark(axis, next, next2, end(next), pos(next2))] })
    }
  }
  let best: Candidate | null = null
  for (const o of options) {
    const d = o.at - pos(box)
    if (Math.abs(d) <= limit && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, marks: o.marks }
  }
  return best
}

// Moving is free. Near other elements the box clicks into line with their edges and
// centres, or into even spacing; Shift steps along the grid instead (also when Snap to
// Grid is on); Alt turns all of it off.
function snapMove(box: Rect, dx: number, dy: number, targets: Targets, keys: { free: boolean; grid: boolean }) {
  const guides: Guide[] = []
  if (keys.free) return { dx, dy, guides }
  const s = view.get()
  if (keys.grid || s.snapGrid) return { dx: snap(box.x + dx) - box.x, dy: snap(box.y + dy) - box.y, guides }
  if (!s.snapObjects) return { dx, dy, guides }
  const limit = SNAP_PX / camera.get().z
  const moved = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h }

  const align = (axis: 'x' | 'y'): (Candidate & { line: number }) | null => {
    const marks = axis === 'x' ? [moved.x, moved.x + moved.w / 2, right(moved)] : [moved.y, moved.y + moved.h / 2, bottom(moved)]
    let best: (Candidate & { line: number }) | null = null
    for (const t of axis === 'x' ? targets.xs : targets.ys)
      for (const m of marks) {
        const d = t - m
        if (Math.abs(d) > limit || (best && Math.abs(d) >= Math.abs(best.d))) continue
        best = {
          d,
          line: t,
          marks: (b) => {
            const near = targets.boxes.filter((o) => (axis === 'x' ? [o.x, o.x + o.w / 2, right(o)] : [o.y, o.y + o.h / 2, bottom(o)]).some((v) => Math.abs(v - t) < 0.01))
            if (axis === 'x') {
              const ys = [b.y, bottom(b), ...near.flatMap((o) => [o.y, bottom(o)])]
              return [{ x1: t, y1: Math.min(...ys), x2: t, y2: Math.max(...ys) }]
            }
            const xs = [b.x, right(b), ...near.flatMap((o) => [o.x, right(o)])]
            return [{ x1: Math.min(...xs), y1: t, x2: Math.max(...xs), y2: t }]
          },
        }
      }
    return best
  }

  // Lining up wins over spacing when both are as close.
  const pick = (a: Candidate | null, b: Candidate | null) => (a && (!b || Math.abs(a.d) <= Math.abs(b.d)) ? a : b)
  const onX = pick(align('x'), spacing('x', moved, targets.boxes, limit))
  const onY = pick(align('y'), spacing('y', moved, targets.boxes, limit))
  if (onX) dx += onX.d
  if (onY) dy += onY.d
  const final = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h }
  if (onX) guides.push(...onX.marks(final))
  if (onY) guides.push(...onY.marks(final))
  return { dx, dy, guides }
}

// Resizing snaps each moving edge to the edges and centres of other elements
// nearby, as moving does, with the same guides. Not while keeping proportions or
// resizing from the centre, where one edge decides another.
function snapResize(box: Rect, handle: Handle, targets: Targets): { box: Rect; guides: Guide[] } {
  const guides: Guide[] = []
  if (!view.get().snapObjects) return { box, guides }
  const limit = SNAP_PX / camera.get().z
  const nearest = (v: number, lines: number[]) => {
    let best: number | null = null
    for (const t of lines) if (Math.abs(t - v) <= limit && (best === null || Math.abs(t - v) < Math.abs(best - v))) best = t
    return best
  }
  let x0 = box.x
  let y0 = box.y
  let x1 = right(box)
  let y1 = bottom(box)
  const xs: number[] = []
  const ys: number[] = []
  const tx0 = handle.includes('w') ? nearest(x0, targets.xs) : null
  const tx1 = handle.includes('e') ? nearest(x1, targets.xs) : null
  const ty0 = handle.includes('n') ? nearest(y0, targets.ys) : null
  const ty1 = handle.includes('s') ? nearest(y1, targets.ys) : null
  if (tx0 !== null && x1 - tx0 >= MIN_SIZE) xs.push((x0 = tx0))
  if (tx1 !== null && tx1 - x0 >= MIN_SIZE) xs.push((x1 = tx1))
  if (ty0 !== null && y1 - ty0 >= MIN_SIZE) ys.push((y0 = ty0))
  if (ty1 !== null && ty1 - y0 >= MIN_SIZE) ys.push((y1 = ty1))
  const out = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
  // Each guide runs along the snapped edge, across this box and the ones it lines up with.
  const on = (t: number, o: Rect, axis: 'x' | 'y') => (axis === 'x' ? [o.x, o.x + o.w / 2, right(o)] : [o.y, o.y + o.h / 2, bottom(o)]).some((v) => Math.abs(v - t) < 0.01)
  for (const t of xs) {
    const span = [out.y, bottom(out), ...targets.boxes.filter((o) => on(t, o, 'x')).flatMap((o) => [o.y, bottom(o)])]
    guides.push({ x1: t, y1: Math.min(...span), x2: t, y2: Math.max(...span) })
  }
  for (const t of ys) {
    const span = [out.x, right(out), ...targets.boxes.filter((o) => on(t, o, 'y')).flatMap((o) => [o.x, right(o)])]
    guides.push({ x1: Math.min(...span), y1: t, x2: Math.max(...span), y2: t })
  }
  return { box: out, guides }
}

// New box for a frame when one handle is dragged to `p`, keeping the opposite side fixed.
function resizedFrame(frame: Frame, handle: Handle, p: Point, keepRatio: boolean, fromCentre: boolean): Rect {
  const c = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 }
  const local = rotatePoint(p, c, -frame.rotation)
  let x0 = frame.x
  let y0 = frame.y
  let x1 = frame.x + frame.w
  let y1 = frame.y + frame.h
  if (handle.includes('w')) x0 = Math.min(local.x, x1 - MIN_SIZE)
  if (handle.includes('e')) x1 = Math.max(local.x, x0 + MIN_SIZE)
  if (handle.includes('n')) y0 = Math.min(local.y, y1 - MIN_SIZE)
  if (handle.includes('s')) y1 = Math.max(local.y, y0 + MIN_SIZE)
  if (fromCentre) {
    if (handle.includes('w')) x1 = frame.x + frame.w + (frame.x - x0)
    if (handle.includes('e')) x0 = frame.x - (x1 - frame.x - frame.w)
    if (handle.includes('n')) y1 = frame.y + frame.h + (frame.y - y0)
    if (handle.includes('s')) y0 = frame.y - (y1 - frame.y - frame.h)
  }
  if (keepRatio && frame.w && frame.h) {
    const ratio = frame.w / frame.h
    let w = x1 - x0
    let h = y1 - y0
    if (handle.length === 1) {
      if (handle === 'n' || handle === 's') w = h * ratio
      else h = w / ratio
    } else if (w / h > ratio) h = w / ratio
    else w = h * ratio
    if (handle.includes('w')) x0 = x1 - w
    else x1 = x0 + w
    if (handle.includes('n')) y0 = y1 - h
    else y1 = y0 + h
  }
  // The new box is in the frame's rotated space; put its centre back in world space.
  const w = x1 - x0
  const h = y1 - y0
  const centre = rotatePoint({ x: x0 + w / 2, y: y0 + h / 2 }, c, frame.rotation)
  return { x: centre.x - w / 2, y: centre.y - h / 2, w, h }
}

function applyResize(tx: Transaction, frame: Frame, originals: Map<string, Element>, box: Rect): void {
  if (frame.single) {
    const el = originals.get(frame.single.id)!
    const patch: Record<string, unknown> = { x: box.x, y: box.y, w: box.w, h: box.h }
    if (el.type === 'table') {
      // A table's width is its columns; they stretch together. Its height follows its rows.
      Object.assign(patch, scaleCols(el, box.w / (el.w || 1)))
      delete patch.h
    }
    if (el.type === 'text') {
      // A text box's width is where its lines wrap; its height follows the text.
      patch.wrap = box.w
      delete patch.h
    }
    if (el.type === 'stroke') {
      const sx = box.w / (el.w || 1)
      const sy = box.h / (el.h || 1)
      patch.points = el.points.map((v, i) => (i % 2 ? v * sy : v * sx))
    }
    tx.set(el.id, patch)
    return
  }
  // Several elements scale as one picture inside the selection box.
  const sx = box.w / (frame.w || 1)
  const sy = box.h / (frame.h || 1)
  const mapX = (x: number) => box.x + (x - frame.x) * sx
  const mapY = (y: number) => box.y + (y - frame.y) * sy
  for (const el of originals.values()) {
    if (el.type === 'arrow') {
      const end = (e: string | [number, number]) => (typeof e === 'string' ? e : [mapX(e[0]), mapY(e[1])])
      tx.set(el.id, { from: end(el.from), to: end(el.to), bends: el.bends?.map(([x, y]) => [mapX(x), mapY(y)]) })
      continue
    }
    const patch: Record<string, unknown> = { x: mapX(el.x), y: mapY(el.y), w: el.w * sx, h: el.h * sy }
    if (el.type === 'sticker') {
      const size = el.w * Math.min(sx, sy)
      Object.assign(patch, { w: size, h: size })
    }
    if (el.type === 'text') {
      patch.wrap = el.w * sx
      delete patch.h
    }
    if (el.type === 'stroke') patch.points = el.points.map((v, i) => (i % 2 ? v * sy : v * sx))
    tx.set(el.id, patch)
  }
}

export type SelectHooks = {
  // `cell` is the table cell that was double-clicked, if any.
  editText(id: string, cell?: { row: string; col: string }): void
  measure(id: string): { w: number; h: number } | null
  // Starts drawing an arrow from an element's connection point.
  beginArrow(fromId: string, e: PointerEvent): void
}

// How far outside an element the pointer can go and keep it hovered, in screen pixels,
// so its connection points can be reached.
const HOVER_REACH = 26

// What a press does to the selection. A press on a grouped element takes its whole
// group; a click on it once the group is selected takes the one element (see
// clickSelect). Inside a group (one of its elements alone selected), a press takes
// the one element pressed. Shift on something already selected removes it only if
// the press turns out to be a click, so Shift can also be held from the start of a
// drag along the grid. (⌘-click is not used to reach in: it opens an element's link.)
function pressSelect(board: Board, hit: string | null, shift: boolean): { deselect?: string[]; again: boolean } {
  let deselect: string[] | undefined
  let again = false
  if (hit) {
    const group = groupMates(board, hit)
    const chosen = selection.ids()
    const inside = group.length > 1 && chosen.length === 1 && chosen[0] !== hit && group.includes(chosen[0])
    const mates = inside ? [hit] : group
    again = group.length > 1 && chosen.length === group.length && group.every((id) => selection.has(id))
    if (shift) {
      if (selection.has(hit)) deselect = mates
      else selection.add(mates)
    } else if (!selection.has(hit)) selection.set(mates)
  } else if (!shift) {
    selection.clear()
  }
  return { deselect, again }
}

// What a click does once the press has: a plain click on one member of a
// multi-selection narrows the selection to it, to its group or, when that group
// was already selected, to the element itself.
function clickSelect(board: Board, hit: string | null, shift: boolean, press: { deselect?: string[]; again?: boolean }): void {
  if (press.deselect) selection.remove(press.deselect)
  if (hit && !shift && selection.get().size > 1) {
    const mates = groupMates(board, hit)
    if (mates.length < selection.get().size) selection.set(mates)
    else if (press.again) selection.set([hit])
  }
}

export function installSelectTool(board: HTMLElement, overlay: Overlay, hooks: SelectHooks): void {
  const { measure } = hooks
  let pressedBend: { index: number; at: number } | null = null
  let drag: Drag | null = null
  // A finger's press, to tell taps (and double taps) from drags and long presses.
  let press: { id: number; x: number; y: number; at: number; far: boolean } | null = null
  let lastTap: { x: number; y: number; at: number } | null = null

  // A second finger belongs to the pinch, never to the tool.
  const active = (e: PointerEvent) =>
    tools.get() === 'toolSelect' &&
    e.button === 0 &&
    !(e.pointerType === 'touch' && touch.fingers() > 1) &&
    !board.classList.contains('is-space') &&
    !!documentStore.get().doc

  // A finger held still on the board opens the menu a right-click would. It stays
  // the tool's until it lifts, so moving it then does not pan under the menu.
  const longPress = (pointerId: number, at: Point) => {
    if (drag?.kind !== 'pending' || drag.finger?.id !== pointerId) return
    drag = null
    press = null
    lastTap = null
    touch.claim(pointerId, () => {})
    touch.swallowClicks(Infinity)
    const lift = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return
      board.removeEventListener('pointerup', lift)
      board.removeEventListener('pointercancel', lift)
      touch.swallowClicks(e.timeStamp + 400)
    }
    board.addEventListener('pointerup', lift)
    board.addEventListener('pointercancel', lift)
    board.dispatchEvent(new CustomEvent<BoardContext>('board-context', { detail: { x: at.x, y: at.y, finger: true } }))
  }

  board.addEventListener('pointerdown', (e) => {
    if (!active(e)) return
    const doc = documentStore.get().doc!
    const p = toWorld(e.clientX, e.clientY)
    const handle = (e.target as globalThis.Element).closest?.('[data-handle]')?.getAttribute('data-handle') as Handle | null
    const finger = e.pointerType === 'touch'
    e.preventDefault()
    press = finger ? { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, far: false } : null
    // A finger on a handle drags it; a second finger cancels that drag.
    if (finger && handle && handle !== 'connect') touch.claim(e.pointerId, () => finish(true))

    // The line between two table columns sets the width of the column on its left.
    if (handle === 'column' && canEdit()) {
      const id = selection.ids()[0]
      const el = doc.board.elements[id]
      const col = (e.target as globalThis.Element).getAttribute('data-col')
      if (el?.type !== 'table' || !col || !el.cols[col]) return
      board.setPointerCapture(e.pointerId)
      drag = { kind: 'column', id, col, startX: p.x, startW: el.cols[col].w, tx: editor.begin('Resize column') }
      return
    }

    // A selected arrow's ends, bends and the points that add a bend.
    if ((handle === 'from' || handle === 'to' || handle === 'bend' || handle === 'add-bend') && canEdit()) {
      const id = selection.ids()[0]
      const el = doc.board.elements[id]
      if (el?.type !== 'arrow') return
      board.setPointerCapture(e.pointerId)
      const index = Number((e.target as globalThis.Element).getAttribute('data-index') ?? 0)
      // Pointer capture sends the double-click to the board, so remember which bend was pressed.
      pressedBend = handle === 'bend' ? { index, at: e.timeStamp } : null
      const tx = editor.begin('Edit arrow')
      if (handle === 'add-bend') {
        const bends = [...(el.bends ?? [])]
        bends.splice(index, 0, [p.x, p.y])
        tx.set(id, { bends })
        drag = { kind: 'arrow', id, part: 'bend', index, tx }
      } else drag = { kind: 'arrow', id, part: handle, index, tx }
      return
    }

    if (handle === 'connect' && canEdit()) {
      const id = (e.target as globalThis.Element).getAttribute('data-id')
      overlay.setHover(null)
      if (id) hooks.beginArrow(id, e)
      return
    }

    if (handle && canEdit()) {
      board.setPointerCapture(e.pointerId)
      const frame = overlay.frame()
      if (!frame) return
      const ids = frame.single ? [frame.single.id] : [...withDependents(doc.board, selection.ids())]
      const originals = new Map(ids.map((id) => [id, structuredClone(doc.board.elements[id])]))
      if (handle === 'rotate') {
        const c = { x: frame.x + frame.w / 2, y: frame.y + frame.h / 2 }
        drag = { kind: 'rotate', tx: editor.begin('Rotate'), frame, startAngle: Math.atan2(p.y - c.y, p.x - c.x), original: frame.rotation }
      } else {
        drag = { kind: 'resize', handle, tx: editor.begin('Resize'), frame, originals, targets: snapTargets(new Set(ids)) }
      }
      return
    }

    const hit = hitTest(doc.board, pageOrder(), p, (finger ? FINGER_REACH : 4) / camera.get().z)
    // Clicking a table remembers the cell, for row and column edits.
    const cellNode = (e.target as globalThis.Element).closest?.<HTMLElement>('[data-row][data-col]')
    if (hit && doc.board.elements[hit]?.type === 'table' && cellNode?.closest('[data-id]')?.getAttribute('data-id') === hit) {
      queueMicrotask(() => tableCell.set({ id: hit, row: cellNode.dataset.row!, col: cellNode.dataset.col! }))
    }
    const screen = { x: e.clientX, y: e.clientY }
    if (finger) {
      // Two fingers often land a moment apart: nothing is selected until this one taps or drags.
      const id = e.pointerId
      const timer = window.setTimeout(() => longPress(id, screen), LONG_PRESS)
      drag = { kind: 'pending', start: p, screen, hit, shift: false, finger: { id, timer } }
      touch.claim(id, () => finish(true))
      return
    }
    drag = { kind: 'pending', start: p, screen, hit, shift: e.shiftKey, ...pressSelect(doc.board, hit, e.shiftKey) }
  })

  board.addEventListener('pointermove', (e) => {
    const doc = documentStore.get().doc
    if (!doc) return
    const p = toWorld(e.clientX, e.clientY)
    if (press?.id === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= TOUCH_SLOP) press.far = true
    if (!drag) {
      if (tools.get() !== 'toolSelect' || e.buttons !== 0) return
      const z = camera.get().z
      const hit = hitTest(doc.board, pageOrder(), p, 4 / z)
      const held = overlay.hover()
      const el = held ? doc.board.elements[held] : null
      // Keep the element hovered while the pointer heads for its connection points.
      const near = !hit && el && !doc.readOnly && (hits(doc.board, el, p, HOVER_REACH / z) || (e.target as globalThis.Element).closest?.('[data-handle=connect]'))
      overlay.setHover(near ? held : hit)
      return
    }

    if (drag.kind === 'pending') {
      if (drag.finger && drag.finger.id !== e.pointerId) return
      if (Math.hypot(e.clientX - drag.screen.x, e.clientY - drag.screen.y) < (drag.finger ? TOUCH_SLOP : DRAG_START)) return
      if (drag.finger) {
        // A finger takes along an element it may move, selecting it as a press would;
        // anywhere else it pans, from where it went down.
        window.clearTimeout(drag.finger.timer)
        const el = drag.hit ? doc.board.elements[drag.hit] : null
        if (drag.hit && el && !el.locked && canEdit()) pressSelect(doc.board, drag.hit, false)
        const movable = !!drag.hit && selection.has(drag.hit) && canEdit() && !selection.ids().some((id) => doc.board.elements[id]?.locked)
        if (!movable) {
          touch.release(e.pointerId)
          camera.panBy(e.clientX - drag.screen.x, e.clientY - drag.screen.y)
          drag = null
          return
        }
      }
      // Capture only once a drag starts, so a plain click still lands on what was clicked (a link, say).
      board.setPointerCapture(e.pointerId)
      overlay.setHover(null)
      if (drag.hit && selection.has(drag.hit) && canEdit() && !selection.ids().some((id) => doc.board.elements[id]?.locked)) {
        const moving = withDependents(doc.board, selection.ids())
        drag = {
          kind: 'move',
          start: drag.start,
          tx: editor.begin('Move'),
          applied: { x: 0, y: 0 },
          startBox: selectionBox(selection.ids())!,
          targets: snapTargets(moving),
        }
      } else if (!drag.hit) {
        drag = { kind: 'marquee', start: drag.start, base: drag.shift ? selection.ids() : [] }
      } else {
        return
      }
    }

    if (drag.kind === 'column') {
      const el = doc.board.elements[drag.id]
      if (el?.type !== 'table') return
      const w = drag.startW + p.x - drag.startX
      drag.tx.set(drag.id, resizeCol(el, drag.col, e.shiftKey ? snap(w) : w))
      return
    }
    if (drag.kind === 'arrow') {
      const el = doc.board.elements[drag.id]
      if (el?.type !== 'arrow') return
      if (drag.part === 'bend') {
        // Free, or on the grid with Shift, like everything else.
        const bends = [...(el.bends ?? [])]
        bends[drag.index] = e.shiftKey ? [snap(p.x), snap(p.y)] : [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]
        drag.tx.set(drag.id, { bends })
      } else {
        // An end attaches to the element under it (not the one the other end is on), or stays where it is dropped.
        const other = drag.part === 'from' ? el.to : el.from
        const targets = pageOrder().filter((id) => {
          const t = doc.board.elements[id]
          return !!t && connectable(t) && id !== other
        })
        const hit = hitTest(doc.board, targets, p, 4 / camera.get().z, true)
        overlay.setTarget(hit)
        const point: [number, number] = [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]
        drag.tx.set(drag.id, drag.part === 'from' ? { from: hit ?? point, fromSide: undefined } : { to: hit ?? point, toSide: undefined })
      }
    } else if (drag.kind === 'move') {
      const want = snapMove(drag.startBox, p.x - drag.start.x, p.y - drag.start.y, drag.targets, { free: e.altKey, grid: e.shiftKey })
      moveBy(drag.tx, selection.ids(), want.dx - drag.applied.x, want.dy - drag.applied.y)
      drag.applied = { x: want.dx, y: want.dy }
      overlay.setGuides(want.guides)
    } else if (drag.kind === 'marquee') {
      const r = { x: Math.min(drag.start.x, p.x), y: Math.min(drag.start.y, p.y), w: Math.abs(p.x - drag.start.x), h: Math.abs(p.y - drag.start.y) }
      overlay.setMarquee(r)
      selection.set([...drag.base, ...elementsIn(doc.board, pageOrder(), r)])
    } else if (drag.kind === 'resize') {
      // Resizing snaps to other elements' edges and centres. Shift steps the moving
      // edges along the grid instead; ⌘ (Ctrl elsewhere), or Ctrl+Shift, keeps the
      // proportions; Alt resizes from the centre. Images and stickers always keep
      // their proportions.
      const ratio = e.metaKey || e.ctrlKey
      const keep = ratio || drag.frame.single?.type === 'image' || drag.frame.single?.type === 'sticker'
      let box = resizedFrame(drag.frame, drag.handle, p, keep, e.altKey)
      if (e.shiftKey && !drag.frame.rotation && !keep) {
        const x1 = drag.handle.includes('e') ? snap(box.x + box.w) : box.x + box.w
        const y1 = drag.handle.includes('s') ? snap(box.y + box.h) : box.y + box.h
        const x0 = drag.handle.includes('w') ? snap(box.x) : box.x
        const y0 = drag.handle.includes('n') ? snap(box.y) : box.y
        box = { x: x0, y: y0, w: Math.max(MIN_SIZE, x1 - x0), h: Math.max(MIN_SIZE, y1 - y0) }
        overlay.setGuides([])
      } else if (!drag.frame.rotation && !keep && !e.altKey) {
        const snapped = snapResize(box, drag.handle, drag.targets)
        box = snapped.box
        overlay.setGuides(snapped.guides)
      } else overlay.setGuides([])
      applyResize(drag.tx, drag.frame, drag.originals, box)
    } else if (drag.kind === 'rotate') {
      const c = { x: drag.frame.x + drag.frame.w / 2, y: drag.frame.y + drag.frame.h / 2 }
      let angle = drag.original + ((Math.atan2(p.y - c.y, p.x - c.x) - drag.startAngle) * 180) / Math.PI
      angle = ((angle % 360) + 360) % 360
      if (e.shiftKey) angle = Math.round(angle / 15) * 15
      if (angle > 180) angle -= 360
      drag.tx.set(drag.frame.single!.id, { rotation: Math.abs(angle) < 0.5 ? undefined : Math.round(angle * 10) / 10 })
    }
  })

  const finish = (cancel = false) => {
    if (!drag) return
    const current = drag
    drag = null
    overlay.setGuides([])
    overlay.setMarquee(null)
    const { pageId, doc } = documentStore.get()
    if (current.kind === 'pending') {
      if (current.finger) {
        window.clearTimeout(current.finger.timer)
        touch.release(current.finger.id)
        // A tap selects as a click does.
        if (!cancel && doc) clickSelect(doc.board, current.hit, false, pressSelect(doc.board, current.hit, false))
        return
      }
      if (!cancel && doc) clickSelect(doc.board, current.hit, current.shift, current)
      return
    }
    if (current.kind === 'arrow') overlay.setTarget(null)
    if (current.kind === 'column') {
      if (cancel) return current.tx.cancel()
      // Narrower columns wrap their text onto more lines.
      const size = measure(current.id)
      if (size) current.tx.set(current.id, { h: size.h })
      current.tx.commit()
      return
    }
    if (current.kind === 'move' || current.kind === 'resize' || current.kind === 'rotate' || current.kind === 'arrow') {
      if (cancel) {
        current.tx.cancel()
        return
      }
      if (current.kind === 'move' && pageId) reparent(current.tx, selection.ids(), pageId)
      if (current.kind === 'resize') {
        // Text wraps to its new width; its height follows the lines.
        for (const id of current.originals.keys()) {
          const type = current.tx.element(id)?.type
          if (type !== 'text' && type !== 'table') continue
          const size = measure(id)
          if (size) current.tx.set(id, { h: size.h })
        }
      }
      current.tx.commit()
    }
  }
  board.addEventListener('pointerup', (e) => {
    const tap = press?.id === e.pointerId && !press.far && e.timeStamp - press.at < TAP_TIME
    if (press?.id === e.pointerId) press = null
    finish()
    if (!tap) return
    // Two taps close together are a double-click.
    if (lastTap && e.timeStamp - lastTap.at < DOUBLE_TAP_TIME && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_REACH) {
      lastTap = null
      open(e.clientX, e.clientY, document.elementFromPoint(e.clientX, e.clientY), e.timeStamp, FINGER_REACH)
    } else lastTap = { x: e.clientX, y: e.clientY, at: e.timeStamp }
  })
  board.addEventListener('pointercancel', (e) => {
    if (press?.id === e.pointerId) press = null
    finish(true)
  })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag && drag.kind !== 'pending') {
      e.preventDefault()
      finish(true)
    }
  })

  // A double-click (or a double tap) edits what is under it.
  const open = (x: number, y: number, target: globalThis.Element | null, at: number, reach: number) => {
    const doc = documentStore.get().doc
    if (!doc || tools.get() !== 'toolSelect' || !canEdit()) return
    // Double-clicking a bend removes it.
    if (pressedBend && at - pressedBend.at < 600) {
      const index = pressedBend.index
      pressedBend = null
      const id = selection.ids()[0]
      const el = doc.board.elements[id]
      if (el?.type !== 'arrow') return
      const bends = [...(el.bends ?? [])]
      bends.splice(index, 1)
      editor.transact('Remove bend', (tx) => tx.set(id, { bends: bends.length ? bends : undefined }))
      return
    }
    // Locked embeds can still be used, so the double-click looks at locked elements too.
    const id = hitTest(doc.board, pageOrder(), toWorld(x, y), reach / camera.get().z, true)
    const cellNode = target?.closest?.<HTMLElement>('[data-row][data-col]')
    const cell = cellNode && cellNode.closest('[data-id]')?.getAttribute('data-id') === id ? { row: cellNode.dataset.row!, col: cellNode.dataset.col! } : undefined
    if (id) hooks.editText(id, cell)
  }
  board.addEventListener('dblclick', (e) => {
    // Fingers double-tap through the pointer events above, whether or not the browser sends this too.
    if (touch.kind() === 'touch') return
    open(e.clientX, e.clientY, e.target as globalThis.Element, e.timeStamp, 4)
  })

  board.addEventListener('pointerleave', () => overlay.setHover(null))
}

// Arrow keys nudge the selection: 1 unit, or a grid step with Shift.
export function nudge(dx: number, dy: number, grid: boolean): void {
  const ids = selection.ids()
  const board = documentStore.get().doc?.board
  if (!ids.length || !board || !canEdit() || ids.some((id) => board.elements[id]?.locked)) return
  const step = grid ? GRID : 1
  editor.transact('Nudge', (tx) => moveBy(tx, ids, dx * step, dy * step), 'nudge')
}
