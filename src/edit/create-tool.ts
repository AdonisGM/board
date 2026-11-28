import type { Element } from '../format/types'
import type { Point } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { editor, newId, type Transaction } from '../model/editor'
import { tools, type ToolId } from '../model/tools'
import { view } from '../ui/view-settings'
import { hitTest } from './hit'
import { normalizeOrder, pageOrder, reparent, snap } from './ops'
import { canEdit, toWorld } from './select-tool'
import { selection } from './selection'

// Tools that place new elements. A click places a default-sized element, a drag
// sets its size. Afterwards the tool returns to Select, except the pen, which
// keeps drawing until another tool is picked.

const CREATES: Partial<Record<ToolId, true>> = { toolNote: true, toolShape: true, toolText: true, toolSection: true, toolPen: true, toolArrow: true }

const now = () => new Date().toISOString()

function gridded(p: Point, free: boolean): Point {
  if (free || !view.get().snapGrid) return p
  return { x: snap(p.x), y: snap(p.y) }
}

// editText takes over the open transaction and returns true, or returns false and leaves it to the caller.
export type CreateHooks = { editText(id: string, tx: Transaction): boolean; setTarget(id: string | null): void }
export type CreateTools = { beginArrow(fromId: string, e: PointerEvent): void }

export function installCreateTools(board: HTMLElement, hooks: CreateHooks): CreateTools {
  // `from` is set when the arrow starts at an element's connection point.
  let drag: {
    tool: ToolId
    start: Point
    tx: Transaction
    id: string | null
    points?: number[]
    pressure?: number[]
    moved: boolean
    from?: string
  } | null = null

  const sync = () => {
    board.dataset.creating = CREATES[tools.get()] ? 'true' : 'false'
  }
  tools.subscribe(sync)
  sync()

  board.addEventListener('pointerdown', (e) => {
    const tool = tools.get()
    if (!CREATES[tool] || e.button !== 0 || board.classList.contains('is-space') || !canEdit()) return
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId) return
    e.preventDefault()
    board.setPointerCapture(e.pointerId)
    const p = toWorld(e.clientX, e.clientY)
    drag = { tool, start: p, tx: editor.begin('Create'), id: null, moved: false }
    if (tool === 'toolPen') {
      drag.points = [p.x, p.y]
      drag.pressure = [e.pressure || 0.5]
    }
  })

  board.addEventListener('pointermove', (e) => {
    if (!drag) return
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId) return
    const p = toWorld(e.clientX, e.clientY)
    const z = camera.get().z
    if (Math.hypot(p.x - drag.start.x, p.y - drag.start.y) * z > 3) drag.moved = true
    if (!drag.moved) return

    if (drag.tool === 'toolPen') {
      const pts = drag.points!
      // Skip points closer than a pixel or so; smoothing does the rest.
      if (Math.hypot(p.x - pts[pts.length - 2], p.y - pts[pts.length - 1]) * z < 1.5) return
      pts.push(p.x, p.y)
      drag.pressure!.push(e.pressure || 0.5)
      const xs = pts.filter((_, i) => i % 2 === 0)
      const ys = pts.filter((_, i) => i % 2 === 1)
      const x0 = Math.min(...xs)
      const y0 = Math.min(...ys)
      const el = {
        id: drag.id ?? newId(doc.board, 'st'),
        type: 'stroke' as const,
        x: x0,
        y: y0,
        w: Math.max(1, Math.max(...xs) - x0),
        h: Math.max(1, Math.max(...ys) - y0),
        points: pts.map((v, i) => Math.round((v - (i % 2 ? y0 : x0)) * 10) / 10),
        color: 'ink',
        width: 3,
        ...(e.pointerType === 'pen' ? { pressure: drag.pressure!.map((v) => Math.round(v * 100) / 100) } : {}),
      }
      if (!drag.id) {
        drag.id = el.id
        drag.tx.add(pageId, { ...el, createdAt: now(), updatedAt: now() })
      } else drag.tx.set(drag.id, el)
      return
    }

    if (drag.tool === 'toolArrow') {
      // Arrows connect to shapes, never to other arrows, even when one passes over the shape.
      const targets = pageOrder(doc.board, pageId).filter((id) => doc.board.elements[id]?.type !== 'arrow')
      // Locked elements cannot move, but arrows may still point at them.
      const fromHit = drag.from ?? hitTest(doc.board, targets, drag.start, 4 / z, true)
      const toHit = hitTest(doc.board, targets, p, 4 / z, true)
      const from: string | [number, number] = fromHit ?? [drag.start.x, drag.start.y]
      const to: string | [number, number] = toHit && toHit !== fromHit ? toHit : [p.x, p.y]
      hooks.setTarget(typeof to === 'string' ? to : null)
      const route = typeof from === 'string' || typeof to === 'string' ? undefined : 'straight'
      if (!drag.id) {
        drag.id = newId(doc.board, 'a')
        drag.tx.add(pageId, { id: drag.id, type: 'arrow', from, to, route, createdAt: now(), updatedAt: now() } as Element)
      } else drag.tx.set(drag.id, { from, to, route })
      return
    }

    // Box tools: the drag sets the rectangle.
    const a = gridded(drag.start, e.altKey)
    const b = gridded(p, e.altKey)
    let x = Math.min(a.x, b.x)
    let y = Math.min(a.y, b.y)
    let w = Math.max(24, Math.abs(b.x - a.x))
    let h = Math.max(24, Math.abs(b.y - a.y))
    if (drag.tool === 'toolNote' && !e.shiftKey) {
      w = h = Math.max(w, h)
      x = b.x < a.x ? a.x - w : a.x
      y = b.y < a.y ? a.y - h : a.y
    }
    if (drag.id) drag.tx.set(drag.id, drag.tool === 'toolText' ? { x, y, w, wrap: w } : { x, y, w, h })
    else {
      drag.id = newId(doc.board, prefix(drag.tool))
      drag.tx.add(pageId, makeBox(drag.tool, drag.id, x, y, w, h))
    }
  })

  const finish = (cancel: boolean) => {
    if (!drag) return
    const current = drag
    drag = null
    hooks.setTarget(null)
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId || cancel) {
      current.tx.cancel()
      return
    }
    if (!current.moved && current.tool !== 'toolPen' && current.tool !== 'toolArrow') {
      // A click places a default-sized element centred on the pointer.
      const id = newId(doc.board, prefix(current.tool))
      const size = DEFAULT_SIZE[current.tool]!
      const c = gridded({ x: current.start.x - size.w / 2, y: current.start.y - size.h / 2 }, false)
      current.tx.add(pageId, makeBox(current.tool, id, c.x, c.y, size.w, size.h))
      current.id = id
    }
    if (!current.id) {
      current.tx.cancel()
      return
    }
    if (current.tool === 'toolSection') {
      // A new section takes in the loose elements that lie inside it.
      const sec = doc.board.elements[current.id]
      const inside = pageOrder(doc.board, pageId).filter((id) => {
        const el = doc.board.elements[id]
        if (!el || el.id === sec.id || el.parent || el.type === 'arrow' || sec.type === 'arrow') return false
        return el.x >= sec.x && el.y >= sec.y && el.x + el.w <= sec.x + sec.w && el.y + el.h <= sec.y + sec.h
      })
      for (const id of inside) current.tx.set(id, { parent: current.id })
      // The section goes below what it holds.
      const order = pageOrder(doc.board, pageId).filter((id) => id !== current.id)
      const first = Math.min(...inside.map((id) => order.indexOf(id)), order.length)
      order.splice(first, 0, current.id)
      current.tx.setOrder(pageId, normalizeOrder(doc.board, order))
    } else if (current.tool !== 'toolArrow') {
      reparent(current.tx, [current.id], pageId)
    }
    if (current.tool !== 'toolPen') tools.set('toolSelect')
    const withText = current.tool === 'toolNote' || current.tool === 'toolShape' || current.tool === 'toolText' || current.tool === 'toolSection'
    // The new element and its first text become one undo step.
    if (withText && hooks.editText(current.id, current.tx)) return
    current.tx.commit()
    selection.set([current.id])
  }
  board.addEventListener('pointerup', () => finish(false))
  board.addEventListener('pointercancel', () => finish(true))
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) finish(true)
  })

  return {
    beginArrow(fromId, e) {
      if (!canEdit() || !documentStore.get().pageId) return
      board.setPointerCapture(e.pointerId)
      drag = { tool: 'toolArrow', start: toWorld(e.clientX, e.clientY), tx: editor.begin('Create'), id: null, moved: false, from: fromId }
    },
  }
}

const DEFAULT_SIZE: Partial<Record<ToolId, { w: number; h: number }>> = {
  toolNote: { w: 168, h: 168 },
  toolShape: { w: 192, h: 96 },
  toolText: { w: 240, h: 24 },
  toolSection: { w: 480, h: 336 },
}

const prefix = (tool: ToolId) => ({ toolNote: 'n', toolShape: 's', toolText: 't', toolSection: 'c' })[tool as string] ?? 'e'

function makeBox(tool: ToolId, id: string, x: number, y: number, w: number, h: number): Element {
  const stamp = { createdAt: now(), updatedAt: now() }
  switch (tool) {
    case 'toolNote':
      return { id, type: 'shape', kind: 'note', x, y, w, h, ...stamp }
    case 'toolShape':
      return { id, type: 'shape', kind: 'rounded', x, y, w, h, ...stamp }
    case 'toolText':
      return { id, type: 'text', x, y, w, h: 24, text: '', ...(w > 240 ? { wrap: w } : {}), ...stamp }
    default:
      return { id, type: 'container', x, y, w, h, title: 'Section', ...stamp }
  }
}
