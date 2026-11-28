import type { Element } from '../format/types'
import type { Point, Rect } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore, elementBounds } from '../model/document'
import { editor, type Transaction } from '../model/editor'
import { tools } from '../model/tools'
import { view } from '../ui/view-settings'
import { elementsIn, hits, hitTest } from './hit'
import { GRID, groupMates, moveBy, reparent, snap, withDependents } from './ops'
import { rotatePoint, type Frame, type Guide, type Handle, type Overlay } from './overlay'
import { selection } from './selection'

const DRAG_START = 3
const SNAP_PX = 6
const MIN_SIZE = 8

type Drag =
  | { kind: 'pending'; start: Point; screen: Point; hit: string | null; shift: boolean }
  | { kind: 'move'; start: Point; tx: Transaction; applied: Point; startBox: Rect; targets: { xs: number[]; ys: number[]; boxes: Rect[] } }
  | { kind: 'marquee'; start: Point; base: string[] }
  | { kind: 'resize'; handle: Handle; tx: Transaction; frame: Frame; originals: Map<string, Element> }
  | { kind: 'rotate'; tx: Transaction; frame: Frame; startAngle: number; original: number }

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
    const b = elementBounds(board, el)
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
  const boxes = [...ids].flatMap((id) => (board.elements[id] ? (elementBounds(board, board.elements[id]) ?? []) : []))
  if (!boxes.length) return null
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  return { x: x0, y: y0, w: Math.max(...boxes.map((b) => b.x + b.w)) - x0, h: Math.max(...boxes.map((b) => b.y + b.h)) - y0 }
}

// Snaps a moved box to other elements' edges and centres first, then to the grid.
function snapMove(box: Rect, dx: number, dy: number, targets: { xs: number[]; ys: number[]; boxes: Rect[] }, free: boolean) {
  const guides: Guide[] = []
  if (free) return { dx, dy, guides }
  const z = camera.get().z
  const limit = SNAP_PX / z
  const s = view.get()
  let bestX: { d: number; line: number } | null = null
  let bestY: { d: number; line: number } | null = null
  if (s.snapObjects) {
    const mx = [box.x + dx, box.x + dx + box.w / 2, box.x + dx + box.w]
    const my = [box.y + dy, box.y + dy + box.h / 2, box.y + dy + box.h]
    for (const t of targets.xs) for (const m of mx) if (Math.abs(t - m) <= limit && (!bestX || Math.abs(t - m) < Math.abs(bestX.d))) bestX = { d: t - m, line: t }
    for (const t of targets.ys) for (const m of my) if (Math.abs(t - m) <= limit && (!bestY || Math.abs(t - m) < Math.abs(bestY.d))) bestY = { d: t - m, line: t }
  }
  if (bestX) dx += bestX.d
  else if (s.snapGrid) dx = snap(box.x + dx) - box.x
  if (bestY) dy += bestY.d
  else if (s.snapGrid) dy = snap(box.y + dy) - box.y
  const moved = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h }
  if (bestX) {
    const near = targets.boxes.filter((b) => [b.x, b.x + b.w / 2, b.x + b.w].some((v) => Math.abs(v - bestX!.line) < 0.01))
    const ys = [moved.y, moved.y + moved.h, ...near.flatMap((b) => [b.y, b.y + b.h])]
    guides.push({ x1: bestX.line, y1: Math.min(...ys), x2: bestX.line, y2: Math.max(...ys) })
  }
  if (bestY) {
    const near = targets.boxes.filter((b) => [b.y, b.y + b.h / 2, b.y + b.h].some((v) => Math.abs(v - bestY!.line) < 0.01))
    const xs = [moved.x, moved.x + moved.w, ...near.flatMap((b) => [b.x, b.x + b.w])]
    guides.push({ x1: Math.min(...xs), y1: bestY.line, x2: Math.max(...xs), y2: bestY.line })
  }
  return { dx, dy, guides }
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

export function installSelectTool(board: HTMLElement, overlay: Overlay, hooks: SelectHooks): void {
  const { measure } = hooks
  let drag: Drag | null = null

  const active = (e: PointerEvent) =>
    tools.get() === 'toolSelect' && e.button === 0 && e.pointerType !== 'touch' && !board.classList.contains('is-space') && !!documentStore.get().doc

  board.addEventListener('pointerdown', (e) => {
    if (!active(e)) return
    const doc = documentStore.get().doc!
    const p = toWorld(e.clientX, e.clientY)
    const handle = (e.target as globalThis.Element).closest?.('[data-handle]')?.getAttribute('data-handle') as Handle | null
    e.preventDefault()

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
        drag = { kind: 'resize', handle, tx: editor.begin('Resize'), frame, originals }
      }
      return
    }

    const hit = hitTest(doc.board, pageOrder(), p, 4 / camera.get().z)
    if (hit) {
      const mates = groupMates(doc.board, hit)
      if (e.shiftKey) {
        if (selection.has(hit)) selection.remove(mates)
        else selection.add(mates)
      } else if (!selection.has(hit)) selection.set(mates)
    } else if (!e.shiftKey) {
      selection.clear()
    }
    drag = { kind: 'pending', start: p, screen: { x: e.clientX, y: e.clientY }, hit, shift: e.shiftKey }
  })

  board.addEventListener('pointermove', (e) => {
    const doc = documentStore.get().doc
    if (!doc) return
    const p = toWorld(e.clientX, e.clientY)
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
      if (Math.hypot(e.clientX - drag.screen.x, e.clientY - drag.screen.y) < DRAG_START) return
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

    if (drag.kind === 'move') {
      const want = snapMove(drag.startBox, p.x - drag.start.x, p.y - drag.start.y, drag.targets, e.altKey)
      moveBy(drag.tx, selection.ids(), want.dx - drag.applied.x, want.dy - drag.applied.y)
      drag.applied = { x: want.dx, y: want.dy }
      overlay.setGuides(want.guides)
    } else if (drag.kind === 'marquee') {
      const r = { x: Math.min(drag.start.x, p.x), y: Math.min(drag.start.y, p.y), w: Math.abs(p.x - drag.start.x), h: Math.abs(p.y - drag.start.y) }
      overlay.setMarquee(r)
      selection.set([...drag.base, ...elementsIn(doc.board, pageOrder(), r)])
    } else if (drag.kind === 'resize') {
      // Resizing is free. Shift steps the moving edges along the grid; ⌘ (Ctrl elsewhere),
      // or Ctrl+Shift, keeps the proportions; Alt resizes from the centre.
      // Images and stickers always keep their proportions.
      const ratio = e.metaKey || e.ctrlKey
      const keep = ratio || drag.frame.single?.type === 'image' || drag.frame.single?.type === 'sticker'
      let box = resizedFrame(drag.frame, drag.handle, p, keep, e.altKey)
      if (e.shiftKey && !drag.frame.rotation && !keep) {
        const x1 = drag.handle.includes('e') ? snap(box.x + box.w) : box.x + box.w
        const y1 = drag.handle.includes('s') ? snap(box.y + box.h) : box.y + box.h
        const x0 = drag.handle.includes('w') ? snap(box.x) : box.x
        const y0 = drag.handle.includes('n') ? snap(box.y) : box.y
        box = { x: x0, y: y0, w: Math.max(MIN_SIZE, x1 - x0), h: Math.max(MIN_SIZE, y1 - y0) }
      }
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

  const finish = (e: PointerEvent, cancel = false) => {
    if (!drag) return
    const current = drag
    drag = null
    overlay.setGuides([])
    overlay.setMarquee(null)
    const { pageId, doc } = documentStore.get()
    if (current.kind === 'pending') {
      // A plain click on one member of a multi-selection narrows the selection to it.
      if (!cancel && current.hit && !current.shift && selection.get().size > 1 && doc) {
        const mates = groupMates(doc.board, current.hit)
        if (mates.length < selection.get().size) selection.set(mates)
      }
      return
    }
    if (current.kind === 'move' || current.kind === 'resize' || current.kind === 'rotate') {
      if (cancel) {
        current.tx.cancel()
        return
      }
      if (current.kind === 'move' && pageId) reparent(current.tx, selection.ids(), pageId)
      if (current.kind === 'resize') {
        // Text wraps to its new width; its height follows the lines.
        for (const id of current.originals.keys()) {
          if (current.tx.element(id)?.type !== 'text') continue
          const size = measure(id)
          if (size) current.tx.set(id, { h: size.h })
        }
      }
      current.tx.commit()
    }
    void e
  }
  board.addEventListener('pointerup', (e) => finish(e))
  board.addEventListener('pointercancel', (e) => finish(e, true))
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag && drag.kind !== 'pending') {
      e.preventDefault()
      finish(e as unknown as PointerEvent, true)
    }
  })

  board.addEventListener('dblclick', (e) => {
    const doc = documentStore.get().doc
    if (!doc || tools.get() !== 'toolSelect' || !canEdit()) return
    // Locked embeds can still be used, so the double-click looks at locked elements too.
    const id = hitTest(doc.board, pageOrder(), toWorld(e.clientX, e.clientY), 4 / camera.get().z, true)
    const cellNode = (e.target as globalThis.Element).closest?.<HTMLElement>('[data-row][data-col]')
    const cell = cellNode && cellNode.closest('[data-id]')?.getAttribute('data-id') === id ? { row: cellNode.dataset.row!, col: cellNode.dataset.col! } : undefined
    if (id) hooks.editText(id, cell)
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
