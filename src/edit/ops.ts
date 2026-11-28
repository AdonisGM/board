import { bytesToBase64 } from '../format/codec'
import type { Board, Element } from '../format/types'
import { elementBounds } from '../model/document'
import { newId, type Transaction } from '../model/editor'
import type { Rect } from '../geometry/bounds'

// Editing operations on top of transactions. They keep the board valid at all
// times, so a save always loads back without repairs: children come after their
// section, references point at real elements, and dependents move together.

export const GRID = 24

const isBox = (el: Element): el is Exclude<Element, { type: 'arrow' }> => el.type !== 'arrow'

export function pageOrder(board: Board, pageId: string): string[] {
  return board.pages.find((p) => p.id === pageId)?.order ?? []
}

export function childrenOf(board: Board, id: string): string[] {
  return Object.values(board.elements)
    .filter((e) => e.parent === id)
    .map((e) => e.id)
}

// Everything that has to move with the given elements: section contents (all levels) and stickers stuck to any of them.
export function withDependents(board: Board, ids: Iterable<string>): Set<string> {
  const out = new Set<string>()
  const queue = [...ids]
  while (queue.length) {
    const id = queue.pop()!
    if (out.has(id) || !board.elements[id]) continue
    out.add(id)
    for (const el of Object.values(board.elements)) {
      if (el.parent === id) queue.push(el.id)
      if (el.type === 'sticker' && el.on === id) queue.push(el.id)
    }
  }
  return out
}

// Arrows whose ends are attached to any of the given elements.
export function attachedArrows(board: Board, ids: Set<string>): string[] {
  return Object.values(board.elements)
    .filter((e) => e.type === 'arrow' && ((typeof e.from === 'string' && ids.has(e.from)) || (typeof e.to === 'string' && ids.has(e.to))))
    .map((e) => e.id)
}

// Group membership: clicking one member selects every element of its outermost group.
export function groupMates(board: Board, id: string): string[] {
  const outer = board.elements[id]?.groups?.at(-1)
  if (!outer) return [id]
  return Object.values(board.elements)
    .filter((e) => e.groups?.includes(outer))
    .map((e) => e.id)
}

export function moveBy(tx: Transaction, ids: Iterable<string>, dx: number, dy: number): void {
  if (!dx && !dy) return
  const moving = withDependents(tx.board, ids)
  for (const id of moving) {
    const el = tx.element(id)
    if (!el) continue
    if (el.type === 'arrow') {
      const shift = (end: string | [number, number]) => (typeof end === 'string' ? end : [end[0] + dx, end[1] + dy])
      tx.set(id, { from: shift(el.from), to: shift(el.to), bends: el.bends?.map(([x, y]) => [x + dx, y + dy]) })
    } else {
      tx.set(id, { x: el.x + dx, y: el.y + dy })
    }
  }
  // Bends of arrows whose two ends both moved go along, so the route keeps its shape.
  for (const arrowId of attachedArrows(tx.board, moving)) {
    const a = tx.element(arrowId)
    if (a?.type !== 'arrow' || moving.has(arrowId) || !a.bends) continue
    const both = [a.from, a.to].every((end) => typeof end === 'string' && moving.has(end))
    if (both) tx.set(arrowId, { bends: a.bends.map(([x, y]) => [x + dx, y + dy]) })
  }
}

// Moves children right after their section, keeping everything else in place.
export function normalizeOrder(board: Board, order: string[]): string[] {
  const out = [...order]
  for (let pass = 0; pass < out.length; pass++) {
    const pos = new Map(out.map((id, i) => [id, i]))
    const late = out.find((id) => {
      const parent = board.elements[id]?.parent
      return parent !== undefined && (pos.get(parent) ?? -1) > (pos.get(id) ?? -1)
    })
    if (!late) break
    const parent = board.elements[late].parent!
    out.splice(out.indexOf(late), 1)
    // Insert after the parent's last existing descendant so siblings keep their relative order.
    let at = out.indexOf(parent) + 1
    while (at < out.length && isDescendant(board, out[at], parent)) at++
    out.splice(at, 0, late)
  }
  return out
}

function isDescendant(board: Board, id: string, ancestor: string): boolean {
  for (let p = board.elements[id]?.parent, guard = 0; p && guard < 64; p = board.elements[p]?.parent, guard++) {
    if (p === ancestor) return true
  }
  return false
}

// After a drop, each moved element belongs to the smallest section that contains its centre.
export function reparent(tx: Transaction, ids: Iterable<string>, pageId: string): void {
  const board = tx.board
  const sections = pageOrder(board, pageId)
    .map((id) => board.elements[id])
    .filter((e): e is Extract<Element, { type: 'container' }> => e?.type === 'container')
  const changed: string[] = []
  for (const id of ids) {
    const el = board.elements[id]
    if (!el || el.type === 'arrow' || (el.type === 'sticker' && el.on)) continue
    const cx = el.x + el.w / 2
    const cy = el.y + el.h / 2
    const host = sections
      .filter((s) => s.id !== id && !isDescendant(board, s.id, id))
      .filter((s) => cx >= s.x && cx <= s.x + s.w && cy >= s.y && cy <= s.y + s.h)
      .sort((a, b) => a.w * a.h - b.w * b.h)[0]
    if (host?.id !== el.parent) {
      tx.set(id, { parent: host?.id })
      changed.push(id)
    }
  }
  if (changed.length) tx.setOrder(pageId, normalizeOrder(board, pageOrder(board, pageId)))
}

// Deleting a section deletes what is inside it, and stickers go with the element they are stuck to.
// Arrows keep an end where a deleted element was; comments pinned to it become pinned to that spot.
export function deleteElements(tx: Transaction, ids: Iterable<string>, pageId: string): void {
  const board = tx.board
  const doomed = withDependents(board, ids)
  for (const id of doomed) {
    const el = board.elements[id]
    if (!el) continue
    const box = el.type === 'arrow' ? elementBounds(board, el) : { x: el.x, y: el.y, w: el.w, h: el.h }
    const centre: [number, number] = box ? [box.x + box.w / 2, box.y + box.h / 2] : [0, 0]
    for (const [cid, comment] of Object.entries(board.comments)) {
      if ('element' in comment.at && comment.at.element === id) {
        tx.setComment(cid, { ...comment, at: { page: pageId, x: centre[0], y: centre[1] } })
      }
    }
  }
  for (const arrowId of attachedArrows(board, doomed)) {
    if (doomed.has(arrowId)) continue
    const a = board.elements[arrowId]
    if (a?.type !== 'arrow') continue
    const ends = [a.from, a.to]
    if (ends.every((e) => typeof e === 'string' && doomed.has(e))) {
      doomed.add(arrowId)
      continue
    }
    const point = (end: string | [number, number], side: string | undefined): string | [number, number] => {
      if (typeof end !== 'string' || !doomed.has(end)) return end
      const t = board.elements[end]
      if (!t || t.type === 'arrow') return [0, 0]
      const c: [number, number] = [t.x + t.w / 2, t.y + t.h / 2]
      if (side === 'top') return [c[0], t.y]
      if (side === 'bottom') return [c[0], t.y + t.h]
      if (side === 'left') return [t.x, c[1]]
      if (side === 'right') return [t.x + t.w, c[1]]
      return c
    }
    tx.set(arrowId, { from: point(a.from, a.fromSide), to: point(a.to, a.toSide) })
  }
  // Internal links to deleted elements would point nowhere; drop them.
  for (const el of Object.values(board.elements)) {
    if (doomed.has(el.id) || !el.href?.startsWith('#') || !doomed.has(el.href.slice(1))) continue
    if (el.type === 'link') doomed.add(el.id)
    else tx.set(el.id, { href: undefined })
  }
  for (const id of doomed) tx.remove(id)
}

export function setLocked(tx: Transaction, ids: Iterable<string>, locked: boolean): void {
  for (const id of ids) tx.set(id, { locked: locked || undefined })
}

export function group(tx: Transaction, ids: string[]): string | null {
  if (ids.length < 2) return null
  const gid = newId(tx.board, 'g')
  // Groups are listed innermost first, so a new outer group goes last.
  for (const id of ids) tx.set(id, { groups: [...(tx.element(id)?.groups ?? []), gid] })
  return gid
}

export function ungroup(tx: Transaction, ids: string[]): void {
  const outer = new Set(ids.map((id) => tx.element(id)?.groups?.at(-1)).filter(Boolean))
  for (const id of ids) {
    const groups = tx.element(id)?.groups
    if (!groups?.length || !outer.has(groups.at(-1)!)) continue
    const rest = groups.slice(0, -1)
    tx.set(id, { groups: rest.length ? rest : undefined })
  }
}

export type OrderMove = 'front' | 'forward' | 'backward' | 'back'

// Reorders the selection, carrying each section's contents with it.
export function reorder(tx: Transaction, ids: string[], pageId: string, move: OrderMove): void {
  const board = tx.board
  const order = pageOrder(board, pageId)
  const picked = new Set([...withDependents(board, ids)].filter((id) => order.includes(id)))
  const block = order.filter((id) => picked.has(id))
  const rest = order.filter((id) => !picked.has(id))
  let at: number
  if (move === 'front') at = rest.length
  else if (move === 'back') at = 0
  else {
    const first = order.indexOf(block[0])
    const last = order.indexOf(block[block.length - 1])
    // Step over one neighbour that is not part of the selection.
    const before = rest.filter((id) => order.indexOf(id) < first).length
    const after = rest.filter((id) => order.indexOf(id) < last).length
    at = move === 'forward' ? Math.min(rest.length, after + 1) : Math.max(0, before - 1)
  }
  rest.splice(at, 0, ...block)
  tx.setOrder(pageId, normalizeOrder(board, rest))
}

// A clipboard fragment: elements plus the assets they use, ready to paste anywhere.
export type Fragment = { format: 'board-fragment'; version: 1; elements: Element[]; assets: Record<string, unknown> }

// `files` holds a zipped board's images; copied images carry their bytes, so they paste into any board.
export function copyFragment(board: Board, ids: Iterable<string>, files: Record<string, Uint8Array> = {}): Fragment | null {
  const picked = withDependents(board, ids)
  // Arrows come along when both their ends are copied too.
  for (const arrowId of attachedArrows(board, picked)) {
    const a = board.elements[arrowId]
    if (a?.type === 'arrow' && [a.from, a.to].every((e) => typeof e !== 'string' || picked.has(e))) picked.add(arrowId)
  }
  const order = board.pages.flatMap((p) => p.order).filter((id) => picked.has(id))
  if (!order.length) return null
  const elements = order.map((id) => structuredClone(board.elements[id]))
  const assets: Record<string, unknown> = {}
  for (const el of elements) {
    if (el.type !== 'image' || !board.assets[el.src]) continue
    const { path, ...asset } = board.assets[el.src]
    const bytes = path !== undefined ? files[path] : undefined
    assets[el.src] = asset.data !== undefined || !bytes ? board.assets[el.src] : { ...asset, data: bytesToBase64(bytes) }
  }
  return { format: 'board-fragment', version: 1, elements, assets }
}

export function fragmentBounds(board: Board, fragment: Fragment): Rect | null {
  const boxes = fragment.elements.filter(isBox).map((e) => ({ x: e.x, y: e.y, w: e.w, h: e.h }))
  if (!boxes.length) return null
  const x0 = Math.min(...boxes.map((b) => b.x))
  const y0 = Math.min(...boxes.map((b) => b.y))
  const x1 = Math.max(...boxes.map((b) => b.x + b.w))
  const y1 = Math.max(...boxes.map((b) => b.y + b.h))
  void board
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

const PREFIX: Record<Element['type'], string> = {
  shape: 's',
  text: 't',
  container: 'c',
  arrow: 'a',
  stroke: 'st',
  image: 'img',
  table: 'tbl',
  html: 'h',
  link: 'l',
  sticker: 'sk',
}

// Pastes with fresh ids, rewiring parents, arrow ends, stickers, groups and internal links inside the fragment.
export function pasteFragment(tx: Transaction, fragment: Fragment, pageId: string, dx: number, dy: number, by?: string): string[] {
  const board = tx.board
  const ids = new Map<string, string>()
  for (const el of fragment.elements) ids.set(el.id, newId(board, el.type === 'shape' && el.kind === 'note' ? 'n' : PREFIX[el.type]))
  const groups = new Map<string, string>()
  const regroup = (g: string) => groups.get(g) ?? (groups.set(g, newId(board, 'g')), groups.get(g)!)
  for (const [assetId, asset] of Object.entries(fragment.assets)) if (!board.assets[assetId]) tx.setAsset(assetId, asset as never)
  const now = new Date().toISOString()
  const added: string[] = []
  for (const source of fragment.elements) {
    const el = structuredClone(source) as Element & Record<string, unknown>
    el.id = ids.get(source.id)!
    if (el.parent) el.parent = ids.get(el.parent)
    if (el.groups) el.groups = el.groups.map(regroup)
    if (el.href?.startsWith('#') && ids.has(el.href.slice(1))) el.href = `#${ids.get(el.href.slice(1))}`
    el.createdAt = now
    el.updatedAt = now
    if (by) el.by = by
    if (el.type === 'arrow') {
      const end = (e: string | [number, number]) => (typeof e === 'string' ? (ids.get(e) ?? e) : ([e[0] + dx, e[1] + dy] as [number, number]))
      el.from = end(el.from)
      el.to = end(el.to)
      if (el.bends) el.bends = el.bends.map(([x, y]) => [x + dx, y + dy])
    } else {
      el.x += dx
      el.y += dy
    }
    if (el.type === 'sticker' && el.on) {
      const target = ids.get(el.on)
      if (target) el.on = target
      else delete el.on
    }
    if (el.parent === undefined) delete el.parent
    tx.add(pageId, el)
    added.push(el.id)
  }
  tx.setOrder(pageId, normalizeOrder(board, pageOrder(board, pageId)))
  return added
}

export function isFragment(value: unknown): value is Fragment {
  return typeof value === 'object' && value !== null && (value as Fragment).format === 'board-fragment' && Array.isArray((value as Fragment).elements)
}

export const snap = (v: number, step = GRID) => Math.round(v / step) * step
