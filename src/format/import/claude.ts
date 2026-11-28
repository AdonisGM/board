import { TEXT_SIZES } from '../colors'
import { SHAPE_KINDS } from '../schema'
import { dataUriAsset, emptyBoard, hexColor, idMaker, num, parentsFirst, type RawBoard, type RawElement } from './shared'

// The element JSON of the Claude whiteboard: a map from id to element, plus
// "board/meta" with { title, order }. It is the shape the first specification
// described; FORMAT.md's appendix lists how version 1 differs, and this applies
// that mapping element by element.

type Raw = Record<string, unknown>
const TYPES = new Set(['shape', 'text', 'container', 'arrow', 'stroke', 'image', 'table', 'html', 'link', 'sticker'])
const KINDS = new Set<string>(SHAPE_KINDS)
const META = 'board/meta'

const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === 'string' ? v : undefined)
const colour = (v: unknown) => (typeof v === 'string' && /^[a-z]+$/.test(v) ? v : hexColor(v))
const point = (v: unknown): [number, number] | undefined => (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number') ? [v[0], v[1]] : undefined)

// What the whiteboard puts on the clipboard: its elements as an array, wrapped
// in { appifact: 1, kind: "whiteboard-elements", data }, base64-encoded in a
// data-appifact-object attribute of the copied HTML.
type Clipboard = { appifact: number; kind: string; data: unknown[] }
export const isClaudeClipboard = (v: unknown): v is Clipboard =>
  isObject(v) && typeof v.appifact === 'number' && v.kind === 'whiteboard-elements' && Array.isArray(v.data)

export function claudeClipboard(html: string): Clipboard | null {
  const match = /data-appifact-object="([A-Za-z0-9+/=\s]+)"/.exec(html)
  if (!match) return null
  try {
    const bytes = Uint8Array.from(atob(match[1].replace(/\s+/g, '')), (c) => c.charCodeAt(0))
    const value: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return isClaudeClipboard(value) ? value : null
  } catch {
    return null
  }
}

// The clipboard's array as the element map the importer reads.
export function clipboardElements(clip: Clipboard): Raw {
  const map: Raw = {}
  clip.data.forEach((el, i) => {
    if (isObject(el)) map[typeof el.id === 'string' && el.id ? el.id : `e${i + 1}`] = el
  })
  return map
}

export function isClaudeBoard(value: unknown): boolean {
  if (!isObject(value) || 'format' in value) return false
  if (isObject(value[META])) return true
  const entries = Object.entries(value).filter(([k]) => !k.startsWith('board/'))
  return entries.length > 0 && entries.every(([, v]) => isObject(v) && typeof v.type === 'string' && TYPES.has(v.type))
}

export function importClaude(source: Raw, fallbackTitle: string): RawBoard {
  const meta = isObject(source[META]) ? source[META] : {}
  const board = emptyBoard(str(meta.title) ?? fallbackTitle)
  const elementId = idMaker('e')
  const pageId = idMaker('p')
  const keys = Object.keys(source).filter((k) => k !== META && isObject(source[k]))
  const listed = Array.isArray(meta.order) ? (meta.order as unknown[]).map(String).filter((k) => keys.includes(k)) : []
  const order = [...listed, ...keys.filter((k) => !listed.includes(k))]

  // Element ids first, so references between elements can be rewritten.
  for (const key of order) elementId(key)
  const ref = (v: unknown) => (typeof v === 'string' && keys.includes(v) ? elementId(v) : undefined)

  // Pages come from each element's `page`, in the order they first appear.
  const pages = new Map<string, { id: string; title: string; order: string[] }>()
  const pageOf = (raw: unknown) => {
    const name = raw === undefined || raw === null || raw === '' ? '' : String(raw)
    let page = pages.get(name)
    if (!page) {
      page = { id: pageId(name ? `p-${name}` : 'p-1'), title: name || 'Page 1', order: [] }
      pages.set(name, page)
    }
    return page
  }

  const parents = new Map<string, string>()
  for (const key of order) {
    const src = source[key] as Raw
    const type = String(src.type)
    if (!TYPES.has(type)) continue
    const id = elementId(key)
    const el: RawElement = { id, type }
    for (const f of ['x', 'y', 'w', 'h', 'rotation', 'opacity'] as const) if (typeof src[f] === 'number') el[f] = src[f]
    if (Array.isArray(src.groups)) el.groups = src.groups.map(String)
    if (src.locked === true) el.locked = true
    for (const f of ['by', 'createdAt', 'updatedAt'] as const) if (typeof src[f] === 'string') el[f] = src[f]
    if (typeof src.href === 'string') el.href = src.href.startsWith('#') && ref(src.href.slice(1)) ? `#${ref(src.href.slice(1))}` : src.href

    switch (type) {
      case 'shape':
        // The `note` flag became a kind of its own.
        el.kind = src.note === true ? 'note' : KINDS.has(String(src.kind)) ? src.kind : 'rect'
        for (const f of ['text', 'size', 'textAlign'] as const) if (src[f] !== undefined) el[f] = src[f]
        if (colour(src.color)) el.color = colour(src.color)
        if (colour(src.stroke)) el.stroke = colour(src.stroke)
        if (src.hollow === true) el.hollow = true
        break
      case 'text': {
        el.text = str(src.text) ?? ''
        for (const f of ['size', 'wrap', 'textAlign', 'placeholder'] as const) if (src[f] !== undefined) el[f] = src[f]
        if (colour(src.color)) el.color = colour(src.color)
        // Text sizes itself to its words there; here it needs a box, so one is estimated
        // (the drawn size takes over for hits once it is on screen).
        const size = typeof src.size === 'number' ? src.size : (TEXT_SIZES[String(src.size) as keyof typeof TEXT_SIZES] ?? TEXT_SIZES.body)
        const lines = String(el.text).split('\n')
        const longest = Math.max(1, ...lines.map((l) => l.replace(/[*_`#]/g, '').length))
        const wrap = typeof src.wrap === 'number' ? src.wrap : 0
        const perLine = Math.max(1, Math.floor((wrap || Infinity) / (size * 0.55)))
        const rows = wrap ? lines.reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0) : lines.length
        el.w ??= Math.ceil(wrap || longest * size * 0.55)
        el.h ??= Math.ceil(rows * size * 1.4)
        break
      }
      case 'container':
        // The section's title was its `text` in the whiteboard itself.
        el.title = str(src.title) ?? str(src.label) ?? str(src.text) ?? ''
        if (colour(src.color)) el.color = colour(src.color)
        // `children` on the section became `parent` on each child.
        if (Array.isArray(src.children)) for (const child of src.children) if (ref(child)) parents.set(ref(child)!, id)
        break
      case 'arrow': {
        const end = (v: unknown) => ref(v) ?? point(v)
        el.from = end(src.from)
        el.to = end(src.to)
        if (!el.from || !el.to) continue
        for (const f of ['fromSide', 'toSide', 'route', 'label', 'width'] as const) if (src[f] !== undefined) el[f] = src[f]
        if (Array.isArray(src.bends)) el.bends = src.bends.map(point).filter(Boolean)
        if (src.dash === true) el.dash = true
        if (Array.isArray(src.heads) && src.heads.length === 2) el.heads = src.heads
        // The whiteboard itself says which ends have a head in one word.
        else if (src.head === 'start') el.heads = ['arrow', 'none']
        else if (src.head === 'both') el.heads = ['arrow', 'arrow']
        else if (src.head === 'none') el.heads = ['none', 'none']
        if (colour(src.color)) el.color = colour(src.color)
        break
      }
      case 'stroke':
        el.points = Array.isArray(src.points) ? src.points.filter((n) => typeof n === 'number') : []
        if (Array.isArray(src.pressure)) el.pressure = src.pressure
        if (typeof src.width === 'number') el.width = src.width
        if (colour(src.color)) el.color = colour(src.color)
        break
      case 'image': {
        // A data URI became an asset; a web address becomes a link card, since boards hold their images.
        const asset = dataUriAsset(src.src)
        if (asset) {
          board.assets[asset.id] ??= { mime: asset.mime, data: asset.data }
          el.src = asset.id
          if (typeof src.alt === 'string') el.alt = src.alt
          if (isObject(src.crop)) el.crop = src.crop
        } else if (typeof src.src === 'string' && /^https?:\/\//i.test(src.src)) {
          Object.assign(el, { type: 'link', title: str(src.alt) ?? src.src.split('/').pop() ?? src.src, href: src.src })
        } else continue
        break
      }
      case 'table': {
        el.cols = isObject(src.cols) ? src.cols : {}
        // rows[row][col] became rows[row].cells[col]; `at` stays on the row.
        const rows: Raw = {}
        if (isObject(src.rows)) {
          for (const [rowId, row] of Object.entries(src.rows)) {
            if (!isObject(row)) continue
            const { at, h, cells, ...rest } = row
            const merged = isObject(cells) ? { ...cells, ...rest } : rest
            rows[rowId] = { at: num(at), ...(typeof h === 'number' ? { h } : {}), cells: Object.fromEntries(Object.entries(merged).filter(([, v]) => typeof v === 'string' || typeof v === 'number').map(([k, v]) => [k, String(v)])) }
          }
        }
        el.rows = rows
        for (const f of ['fills', 'heat', 'size', 'textAlign'] as const) if (src[f] !== undefined) el[f] = src[f]
        // `span` became `spans`, addressed by row and column ids.
        const spans = Array.isArray(src.spans) ? src.spans : Array.isArray(src.span) ? src.span : isObject(src.span) ? [src.span] : []
        const valid = spans.filter((s): s is Raw => isObject(s) && typeof s.row === 'string' && typeof s.col === 'string')
        if (valid.length) el.spans = valid.map((s) => ({ row: s.row, col: s.col, rows: Math.max(1, num(s.rows, 1)), cols: Math.max(1, num(s.cols, 1)) }))
        break
      }
      case 'html':
        el.html = str(src.html) ?? ''
        // `state` was a JSON string; it is now the value itself.
        if (typeof src.state === 'string') {
          try {
            el.state = JSON.parse(src.state)
          } catch {
            el.state = src.state
          }
        } else if (src.state !== undefined) el.state = src.state
        break
      case 'link': {
        el.title = str(src.title) ?? ''
        if (typeof src.kind === 'string') el.kind = src.kind
        // `target` became `href: "#id"`.
        const target = ref(src.target)
        el.href = target ? `#${target}` : (el.href ?? str(src.url))
        if (!el.href) continue
        break
      }
      case 'sticker':
        el.emoji = str(src.emoji) ?? '👍'
        if (ref(src.on)) el.on = ref(src.on)
        break
    }
    // Arrows take their box from their ends; everything else needs one. A link card
    // without one gets the size the Link tool gives a new card.
    if (el.type === 'link') {
      el.w ??= 288
      el.h ??= 72
    }
    if (type !== 'arrow') for (const f of ['x', 'y', 'w', 'h'] as const) el[f] ??= f === 'w' || f === 'h' ? 100 : 0
    board.elements[id] = el
    pageOf(src.page).order.push(id)
  }
  for (const [child, parent] of parents) if (board.elements[child]) board.elements[child].parent = parent
  // Without children lists (as on the clipboard), a section holds what lies inside it.
  if (!parents.size) inferParents(board.elements)

  board.pages = pages.size ? [...pages.values()] : board.pages
  for (const page of board.pages) page.order = parentsFirst(page.order, board.elements)
  return board
}

// Each element that lies wholly inside a section belongs to the smallest such section.
function inferParents(elements: Record<string, RawElement>): void {
  const box = (e: RawElement) => ({ x: num(e.x), y: num(e.y), w: num(e.w), h: num(e.h) })
  const sections = Object.values(elements).filter((e) => e.type === 'container')
  if (!sections.length) return
  for (const el of Object.values(elements)) {
    if (el.type === 'arrow' || el.type === 'container' || el.parent) continue
    const b = box(el)
    let best: RawElement | null = null
    for (const s of sections) {
      const c = box(s)
      const inside = b.x >= c.x && b.y >= c.y && b.x + b.w <= c.x + c.w && b.y + b.h <= c.y + c.h
      if (inside && (!best || c.w * c.h < num(best.w) * num(best.h))) best = s
    }
    if (best) el.parent = best.id
  }
}
