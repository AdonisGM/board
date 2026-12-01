import type { Element } from '../format/types'
import type { Point } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { editor, newId, type Transaction } from '../model/editor'
import { tools, type ToolId } from '../model/tools'
import { touch } from '../render/touch'
import { view } from '../ui/view-settings'
import { bpmnElement } from './bpmn-embed'
import { askEmbed, askLink } from './dialogs'
import { latexElement } from './latex-embed'
import { hitTest } from './hit'
import { connectable } from './overlay'
import { normalizeOrder, pageOrder, reparent, snap } from './ops'
import { canEdit, toWorld } from './select-tool'
import { styleFor } from './tool-styles'
import { selection } from './selection'

// Tools that place new elements. A click places a default-sized element, a drag
// sets its size. Afterwards the tool returns to Select, except the pen, which
// keeps drawing until another tool is picked. A finger works like a mouse here
// (a second one cancels and pinches), except that once a pen (an Apple Pencil)
// has drawn, a finger with the Pen tool pans, so a hand can move the board.

const CREATES: Partial<Record<ToolId, true>> = {
  toolNote: true,
  toolShape: true,
  toolText: true,
  toolSection: true,
  toolPen: true,
  toolArrow: true,
  toolSticker: true,
  toolLink: true,
  toolEmbed: true,
  toolTable: true,
}
// Tools that place a ready-made element where the pointer goes down; dragging does not size them.
const PLACES: Partial<Record<ToolId, true>> = { toolSticker: true, toolLink: true, toolEmbed: true, toolTable: true }

export const STICKERS = ['👍', '❤️', '😀', '🎉', '🔥', '⭐', '✅', '❌', '❓', '💡', '👀', '🙏']

// The emoji the Sticker tool puts down next.
let sticker = STICKERS[0]
const stickerListeners = new Set<() => void>()
export const stickerChoice = {
  get: () => sticker,
  set(emoji: string) {
    sticker = emoji
    for (const fn of stickerListeners) fn()
  },
  subscribe(fn: () => void): () => void {
    stickerListeners.add(fn)
    return () => stickerListeners.delete(fn)
  },
}

const now = () => new Date().toISOString()

function gridded(p: Point, free: boolean): Point {
  if (free || !view.get().snapGrid) return p
  return { x: snap(p.x), y: snap(p.y) }
}

// editText takes over the open transaction and returns true, or returns false and leaves it to the caller.
export type CreateHooks = {
  editText(id: string, tx: Transaction): boolean
  // Opens an existing element's text, for the Text tool clicked on text that is already there.
  editExisting(id: string): void
  setTarget(id: string | null): void
  measure(id: string): { w: number; h: number } | null
}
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
    const finger = e.pointerType === 'touch'
    if (finger && (touch.fingers() > 1 || (tool === 'toolPen' && touch.penSeen()))) return
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId) return
    e.preventDefault()
    board.setPointerCapture(e.pointerId)
    if (finger) touch.claim(e.pointerId, () => finish(true))
    const p = toWorld(e.clientX, e.clientY)
    // The Text tool on existing text edits that text, as in other drawing apps.
    if (tool === 'toolText') {
      const texts = pageOrder(doc.board, pageId).filter((id) => doc.board.elements[id]?.type === 'text')
      const hit = hitTest(doc.board, texts, p, 4 / camera.get().z)
      if (hit) {
        tools.done()
        hooks.editExisting(hit)
        return
      }
    }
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
    if (!drag.moved || PLACES[drag.tool]) return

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
        ...styleFor('toolPen'),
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
      // The tool's chosen route wins; otherwise free-standing arrows are straight and attached ones elbow.
      const style = styleFor('toolArrow')
      const route = style.route ?? (typeof from === 'string' || typeof to === 'string' ? undefined : 'straight')
      if (!drag.id) {
        drag.id = newId(doc.board, 'a')
        drag.tx.add(pageId, { id: drag.id, type: 'arrow', from, to, ...style, route, createdAt: now(), updatedAt: now() } as Element)
      } else drag.tx.set(drag.id, { from, to, route })
      return
    }

    // Box tools: the drag sets the rectangle, freely; Shift makes it square.
    const a = drag.start
    const b = p
    let x = Math.min(a.x, b.x)
    let y = Math.min(a.y, b.y)
    let w = Math.max(24, Math.abs(b.x - a.x))
    let h = Math.max(24, Math.abs(b.y - a.y))
    if (e.shiftKey && drag.tool !== 'toolText') {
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
    if (PLACES[current.tool]) {
      current.tx.cancel()
      place(current.tool, current.start)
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
    if (current.tool !== 'toolPen') tools.done()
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

  function place(tool: ToolId, p: Point): void {
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId) return
    if (tool === 'toolSticker') {
      // A sticker dropped on an element is a vote on it and travels with it. The tool stays on for more votes.
      const z = camera.get().z
      const targets = pageOrder(doc.board, pageId).filter((id) => doc.board.elements[id] && connectable(doc.board.elements[id]))
      const on = hitTest(doc.board, targets, p, 4 / z, true)
      const el: Element = { id: newId(doc.board, 'sk'), type: 'sticker', x: p.x - 14, y: p.y - 14, w: 28, h: 28, emoji: stickerChoice.get(), ...(on ? { on } : {}), createdAt: now(), updatedAt: now() }
      editor.transact('Add sticker', (tx) => {
        tx.add(pageId, el)
        const parent = on ? doc.board.elements[on].parent : undefined
        if (on) {
          if (parent) tx.set(el.id, { parent })
        } else reparent(tx, [el.id], pageId)
      })
      return
    }
    tools.done()
    if (tool === 'toolTable') {
      const tx = editor.begin('Create')
      const id = newId(doc.board, 'tbl')
      const cols = { 'c-1': { at: 0, w: 160 }, 'c-2': { at: 1, w: 160 }, 'c-3': { at: 2, w: 160 } }
      const rows = { 'r-1': { at: 0, cells: {} }, 'r-2': { at: 1, cells: {} }, 'r-3': { at: 2, cells: {} } }
      const at = gridded({ x: p.x - 240, y: p.y - 54 }, false)
      tx.add(pageId, { id, type: 'table', x: at.x, y: at.y, w: 480, h: 108, cols, rows, ...styleFor('toolTable'), createdAt: now(), updatedAt: now() } as Element)
      const size = hooks.measure(id)
      if (size) tx.set(id, { h: size.h })
      reparent(tx, [id], pageId)
      if (!hooks.editText(id, tx)) {
        tx.commit()
        selection.set([id])
      }
      return
    }
    // Links and embeds ask for their content first; the board may change meanwhile.
    void (async () => {
      const made = tool === 'toolLink' ? await linkElement(p) : await htmlElement(p)
      const now = documentStore.get()
      if (!made || now.doc !== doc || now.pageId !== pageId || !canEdit()) return
      editor.transact('Create', (tx) => {
        tx.add(pageId, made)
        reparent(tx, [made.id], pageId)
      })
      selection.set([made.id])
    })()
  }

  async function linkElement(p: Point): Promise<Element | null> {
    const input = await askLink()
    const doc = documentStore.get().doc
    if (!input || !doc) return null
    const at = gridded({ x: p.x - 144, y: p.y - 36 }, false)
    return { id: newId(doc.board, 'l'), type: 'link', x: at.x, y: at.y, w: 288, h: 72, title: input.title || linkTitle(input.href), href: input.href, createdAt: now(), updatedAt: now() }
  }

  async function htmlElement(p: Point): Promise<Element | null> {
    const input = await askEmbed()
    const doc = documentStore.get().doc
    if (!input || !doc) return null
    if (input.kind === 'bpmn') return bpmnElement(newId(doc.board, 'h'), input.diagram, p, now())
    if (input.kind === 'latex') return latexElement(newId(doc.board, 'h'), input.formula, p, now())
    const at = gridded({ x: p.x - 240, y: p.y - 160 }, false)
    return { id: newId(doc.board, 'h'), type: 'html', x: at.x, y: at.y, w: 480, h: 320, html: input.html, createdAt: now(), updatedAt: now() }
  }

  return {
    beginArrow(fromId, e) {
      if (!canEdit() || !documentStore.get().pageId) return
      board.setPointerCapture(e.pointerId)
      if (e.pointerType === 'touch') touch.claim(e.pointerId, () => finish(true))
      drag = { tool: 'toolArrow', start: toWorld(e.clientX, e.clientY), tx: editor.begin('Create'), id: null, moved: false, from: fromId }
    },
  }
}

// A link's default title: the element it points to, or the site's name.
export function linkTitle(href: string): string {
  const board = documentStore.get().doc?.board
  if (href.startsWith('#')) {
    const target = board?.elements[href.slice(1)] as Record<string, unknown> | undefined
    const page = board?.pages.find((pg) => pg.id === href.slice(1))
    const text = (target?.title ?? target?.text ?? page?.title) as string | undefined
    return text?.split('\n')[0].replace(/[#*_`]/g, '').trim().slice(0, 80) || href
  }
  if (href.startsWith('mailto:')) return href.slice(7)
  try {
    return new URL(href).hostname.replace(/^www\./, '')
  } catch {
    return href
  }
}

const DEFAULT_SIZE: Partial<Record<ToolId, { w: number; h: number }>> = {
  toolNote: { w: 168, h: 168 },
  toolShape: { w: 192, h: 96 },
  toolText: { w: 240, h: 24 },
  toolSection: { w: 480, h: 336 },
}

const prefix = (tool: ToolId) => ({ toolNote: 'n', toolShape: 's', toolText: 't', toolSection: 'c' })[tool as string] ?? 'e'

// New boxes take the style picked for their tool in the properties bar.
function makeBox(tool: ToolId, id: string, x: number, y: number, w: number, h: number): Element {
  const stamp = { createdAt: now(), updatedAt: now() }
  const style = styleFor(tool)
  switch (tool) {
    case 'toolNote':
      return { id, type: 'shape', kind: 'note', x, y, w, h, ...style, ...stamp } as Element
    case 'toolShape':
      return { id, type: 'shape', kind: 'rounded', x, y, w, h, ...style, ...stamp } as Element
    case 'toolText':
      return { id, type: 'text', x, y, w, h: 24, text: '', ...(w > 240 ? { wrap: w } : {}), ...style, ...stamp } as Element
    default:
      return { id, type: 'container', x, y, w, h, title: 'Section', ...style, ...stamp } as Element
  }
}
