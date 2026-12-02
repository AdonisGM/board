import { createElement, FileText, Globe, ImageOff, LayoutDashboard, Link, Play, type IconNode } from 'lucide'
import { TEXT_SIZES } from '../format/colors'
import type {
  ArrowElement,
  Board,
  ContainerElement,
  Element,
  HtmlElement,
  ImageElement,
  LinkElement,
  ShapeElement,
  StickerElement,
  StrokeElement,
  TableElement,
  TextElement,
} from '../format/types'
import { hrefKind } from '../format/links'
import type { ArrowPath } from '../geometry/arrow-route'
import { routeOnBoard } from '../model/arrow-slots'
import type { Point } from '../geometry/bounds'
import { labelInsets, shapePath } from '../geometry/shapes'
import { strokePieces } from '../geometry/stroke'
import { t } from '../ui/i18n'
import { assetUrl } from './assets'
import { createEmbed } from './embed'
import { renderMarkdown } from './markdown-dom'

export type RenderContext = {
  board: Board
  votes: Map<string, number>
  onEmbedSave(el: HtmlElement, state: unknown): void
}

const SVG = 'http://www.w3.org/2000/svg'

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) => {
  const node = document.createElementNS(SVG, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

const div = (className: string) => {
  const node = document.createElement('div')
  node.className = className
  return node
}

export const fill = (color: string | undefined, fallback: string) => {
  const c = color ?? fallback
  return c.startsWith('#') ? c : `var(--fill-${c})`
}

export const ink = (color: string | undefined, fallback = 'ink') => {
  const c = color ?? fallback
  return c.startsWith('#') ? c : `var(--ink-${c})`
}

const fontSize = (size: string | number | undefined, fallback: keyof typeof TEXT_SIZES = 'body') =>
  typeof size === 'number' ? size : TEXT_SIZES[(size as keyof typeof TEXT_SIZES) ?? fallback] ?? TEXT_SIZES[fallback]

function place(node: HTMLElement, el: { x: number; y: number; w: number; h: number; rotation?: number; opacity?: number }) {
  node.style.left = `${el.x}px`
  node.style.top = `${el.y}px`
  node.style.width = `${el.w}px`
  node.style.height = `${el.h}px`
  if (el.rotation) node.style.transform = `rotate(${el.rotation}deg)`
  if (el.opacity !== undefined && el.opacity < 1) node.style.opacity = String(el.opacity)
}

function shape(el: ShapeElement): HTMLElement {
  const note = el.kind === 'note'
  const node = div(`el el--shape${note ? ' el--note' : ''}${el.hollow ? ' el--hollow' : ''}`)
  place(node, el)
  node.style.setProperty('--el-fill', fill(el.color, note ? 'yellow' : 'white'))
  if (el.stroke) node.style.setProperty('--el-stroke', ink(el.stroke))

  const path = shapePath(el.kind, el.w, el.h)
  const canvas = svg('svg', { width: el.w, height: el.h, viewBox: `0 0 ${el.w} ${el.h}` })
  canvas.append(svg('path', { d: path.outline, class: 'el-shape-outline' }))
  if (path.detail) canvas.append(svg('path', { d: path.detail, class: 'el-shape-detail' }))
  node.append(canvas)

  if (el.text) {
    const inset = labelInsets(el.kind, el.w, el.h)
    const label = div('el-label')
    Object.assign(label.style, {
      top: `${inset.top}px`,
      right: `${inset.right}px`,
      bottom: `${inset.bottom}px`,
      left: `${inset.left}px`,
      fontSize: `${fontSize(el.size)}px`,
      textAlign: el.textAlign ?? (note ? 'left' : 'center'),
    })
    if (note) label.style.padding = '4px 2px'
    renderMarkdown(el.text, label)
    node.append(label)
  }
  return node
}

function text(el: TextElement): HTMLElement {
  const node = div('el el--text')
  place(node, el)
  node.style.height = 'auto'
  node.style.minHeight = `${el.h}px`
  node.style.fontSize = `${fontSize(el.size)}px`
  node.style.color = ink(el.color)
  node.style.textAlign = el.textAlign ?? 'left'
  if (el.wrap) node.style.width = `${el.wrap}px`
  else node.style.width = 'max-content'
  if (fontSize(el.size) >= 40) {
    node.style.lineHeight = '1.15'
    node.style.fontWeight = '700'
    node.style.letterSpacing = '-0.02em'
  }
  if (el.text) renderMarkdown(el.text, node, { nowrap: !el.wrap })
  else if (el.placeholder) {
    const p = document.createElement('p')
    p.className = 'el-placeholder'
    p.textContent = el.placeholder
    node.append(p)
  }
  return node
}

function container(el: ContainerElement): HTMLElement {
  const node = div('el el--container')
  place(node, el)
  node.style.setProperty('--el-fill', fill(el.color, 'grey'))
  const title = div('el-section-title')
  title.textContent = el.title
  node.append(title)
  return node
}

function head(kind: string, at: Point, dir: Point, width: number): SVGElement | null {
  if (kind === 'circle') return svg('circle', { cx: at.x, cy: at.y, r: 3 + width, class: 'el-arrow-head' })
  if (kind !== 'arrow') return null
  const size = 8 + width * 2
  const back = { x: at.x - dir.x * size, y: at.y - dir.y * size }
  const side = { x: -dir.y * size * 0.5, y: dir.x * size * 0.5 }
  const points = [at, { x: back.x + side.x, y: back.y + side.y }, { x: back.x - side.x, y: back.y - side.y }]
  return svg('polygon', { points: points.map((p) => `${p.x},${p.y}`).join(' '), class: 'el-arrow-head', 'stroke-width': 1 })
}

export function arrowRoute(board: Board, el: ArrowElement): ArrowPath | null {
  return routeOnBoard(board, el)
}

function arrow(el: ArrowElement, ctx: RenderContext): HTMLElement | null {
  const route = arrowRoute(ctx.board, el)
  if (!route) return null
  const b = route.bounds
  const node = div('el el--arrow')
  node.style.left = `${b.x}px`
  node.style.top = `${b.y}px`
  node.style.width = `${b.w}px`
  node.style.height = `${b.h}px`
  node.style.setProperty('--el-ink', ink(el.color))
  if (el.opacity !== undefined) node.style.opacity = String(el.opacity)

  const width = el.width ?? 2
  const canvas = svg('svg', { width: b.w, height: b.h })
  const g = svg('g', { transform: `translate(${-b.x} ${-b.y})` })
  const line = svg('path', { d: route.d, class: 'el-arrow-line', 'stroke-width': width })
  if (el.dash) line.setAttribute('stroke-dasharray', `${width * 3} ${width * 3}`)
  g.append(line)
  const [startHead, endHead] = el.heads ?? ['none', 'arrow']
  for (const h of [head(startHead, route.start, route.startDir, width), head(endHead, route.end, route.endDir, width)]) if (h) g.append(h)
  canvas.append(g)
  node.append(canvas)

  if (el.label) {
    const label = div('el-arrow-label')
    label.textContent = el.label
    label.style.left = `${route.label.x - b.x}px`
    label.style.top = `${route.label.y - b.y}px`
    node.append(label)
  }
  return node
}

function stroke(el: StrokeElement): HTMLElement {
  const node = div('el el--stroke')
  place(node, el)
  node.style.setProperty('--el-ink', ink(el.color))
  const canvas = svg('svg', { width: el.w, height: el.h })
  for (const piece of strokePieces(el.points, el.width ?? 2, el.pressure)) {
    canvas.append(svg('path', { d: piece.d, class: 'el-stroke-path', 'stroke-width': piece.width }))
  }
  node.append(canvas)
  return node
}

function image(el: ImageElement): HTMLElement {
  const node = div('el el--image')
  place(node, el)
  const url = assetUrl(el.src)
  if (!url) {
    const missing = div('el-missing')
    missing.append(createElement(ImageOff, { width: 20, height: 20, 'aria-hidden': 'true' }))
    missing.append(document.createTextNode(el.alt ?? t.viewer.missingImage))
    node.append(missing)
    return node
  }
  // SVG assets are drawn through <img>, so scripts inside them never run.
  const img = document.createElement('img')
  img.src = url
  img.alt = el.alt ?? ''
  img.draggable = false
  if (el.crop) {
    const origin = `${el.crop.x * 100}% ${el.crop.y * 100}%`
    img.style.objectPosition = origin
    img.style.transformOrigin = origin
    img.style.transform = `scale(${el.crop.zoom})`
  }
  node.append(img)
  return node
}

function table(el: TableElement): HTMLElement {
  const node = div('el el--table')
  place(node, el)
  node.style.height = 'auto'
  const cols = Object.entries(el.cols).sort((a, b) => a[1].at - b[1].at)
  const rows = Object.entries(el.rows).sort((a, b) => a[1].at - b[1].at)
  node.style.width = `${cols.reduce((sum, [, c]) => sum + c.w, 0)}px`
  node.style.gridTemplateColumns = cols.map(([, c]) => `${c.w}px`).join(' ')
  // A row's height is its least: longer text grows it, as in an export.
  node.style.gridTemplateRows = rows.map(([, row]) => (row.h ? `minmax(${row.h}px, auto)` : 'auto')).join(' ')
  node.style.fontSize = `${fontSize(el.size)}px`
  node.style.textAlign = el.textAlign ?? 'left'

  // Heat colours a column (or row) by value, between two fills; the header row is skipped.
  const heat = new Map<string, number>()
  if (el.heat) {
    const cells =
      el.heat.axis === 'col'
        ? rows.slice(1).map(([rowId, row]) => [`${rowId}:${el.heat!.id}`, row.cells[el.heat!.id]] as const)
        : cols.map(([colId]) => [`${el.heat!.id}:${colId}`, el.rows[el.heat!.id]?.cells[colId]] as const)
    const values = cells.flatMap(([key, v]) => {
      const n = v === undefined ? NaN : Number.parseFloat(v)
      return Number.isFinite(n) ? [[key, n] as const] : []
    })
    const min = Math.min(...values.map(([, n]) => n))
    const max = Math.max(...values.map(([, n]) => n))
    for (const [key, n] of values) heat.set(key, max > min ? (n - min) / (max - min) : 1)
  }

  const covered = new Set<string>()
  for (const span of el.spans ?? []) {
    const r0 = rows.findIndex(([id]) => id === span.row)
    const c0 = cols.findIndex(([id]) => id === span.col)
    for (let r = r0; r < r0 + span.rows; r++) for (let c = c0; c < c0 + span.cols; c++) if (r !== r0 || c !== c0) covered.add(`${r}:${c}`)
  }

  rows.forEach(([rowId, row], r) => {
    cols.forEach(([colId], c) => {
      if (covered.has(`${r}:${c}`)) return
      const cell = div(`el-cell${r === 0 ? ' el-cell--head' : ''}`)
      cell.dataset.row = rowId
      cell.dataset.col = colId
      cell.style.gridRow = String(r + 1)
      cell.style.gridColumn = String(c + 1)
      const span = el.spans?.find((s) => s.row === rowId && s.col === colId)
      if (span) {
        cell.style.gridRow = `${r + 1} / span ${span.rows}`
        cell.style.gridColumn = `${c + 1} / span ${span.cols}`
      }
      const fillColor = el.fills?.[rowId]?.[colId]
      const level = heat.get(`${rowId}:${colId}`)
      if (fillColor) {
        cell.style.background = fill(fillColor, 'white')
        cell.classList.add('el-cell--filled')
      } else if (level !== undefined && el.heat) {
        const from = fill(el.heat.from, 'white')
        const to = fill(el.heat.to, 'green')
        cell.style.background = `color-mix(in srgb, ${to} ${Math.round(level * 100)}%, ${from})`
        cell.classList.add('el-cell--filled')
      }
      renderMarkdown(row.cells[colId] ?? '', cell)
      node.append(cell)
    })
  })
  return node
}

// Moves and sizes an embed's frame in place, so the page inside keeps running.
export function placeEmbed(node: HTMLElement, el: HtmlElement): void {
  node.style.transform = ''
  node.style.opacity = ''
  place(node, el)
}

function html(el: HtmlElement, ctx: RenderContext): HTMLElement {
  const frame = createEmbed(el, (state) => ctx.onEmbedSave(el, state))
  frame.className = 'el el--html'
  place(frame, el)
  return frame
}

const LINK_ICONS: Record<string, IconNode> = { website: Globe, board: LayoutDashboard, video: Play, doc: FileText, document: FileText }

function link(el: LinkElement): HTMLElement {
  const node = div('el el--link')
  place(node, el)
  node.setAttribute('role', 'link')
  const kind = hrefKind(el.href)
  const icon = div('el-link-icon')
  icon.append(createElement(LINK_ICONS[el.kind ?? ''] ?? (kind === 'internal' ? LayoutDashboard : Link), { 'aria-hidden': 'true' }))
  const textBox = div('el-link-text')
  const title = div('el-link-title')
  title.textContent = el.title
  const sub = div('el-link-sub')
  sub.textContent = kind === 'internal' ? t.viewer.onThisBoard : kind === 'external' ? hostOf(el.href) : el.href
  textBox.append(title, sub)
  node.append(icon, textBox)
  return node
}

function hostOf(href: string): string {
  try {
    return href.startsWith('mailto:') ? href.slice(7) : new URL(href).host.replace(/^www\./, '')
  } catch {
    return href
  }
}

function sticker(el: StickerElement, ctx: RenderContext): HTMLElement {
  const node = div('el el--sticker')
  place(node, el)
  node.style.fontSize = `${Math.min(el.w, el.h) * 0.85}px`
  node.textContent = el.emoji
  const votes = ctx.votes.get(el.id)
  if (votes) {
    const badge = div('el-votes')
    badge.textContent = String(votes)
    node.append(badge)
  }
  return node
}

export function createElementNode(el: Element, ctx: RenderContext): HTMLElement | null {
  let node: HTMLElement | null
  switch (el.type) {
    case 'shape':
      node = shape(el)
      break
    case 'text':
      node = text(el)
      break
    case 'container':
      node = container(el)
      break
    case 'arrow':
      node = arrow(el, ctx)
      break
    case 'stroke':
      node = stroke(el)
      break
    case 'image':
      node = image(el)
      break
    case 'table':
      node = table(el)
      break
    case 'html':
      node = html(el, ctx)
      break
    case 'link':
      node = link(el)
      break
    case 'sticker':
      node = sticker(el, ctx)
      break
  }
  if (!node) return null
  node.dataset.id = el.id
  if (el.href && hrefKind(el.href) !== 'unsafe') node.dataset.href = el.href
  return node
}

// Same emoji stuck to the same element counts as votes; the topmost sticker of each group shows the total.
export function countVotes(board: Board, order: string[]): Map<string, number> {
  const groups = new Map<string, string[]>()
  for (const id of order) {
    const el = board.elements[id]
    if (el?.type !== 'sticker' || !el.on) continue
    const key = `${el.on}\u0000${el.emoji}`
    groups.set(key, [...(groups.get(key) ?? []), id])
  }
  const votes = new Map<string, number>()
  for (const ids of groups.values()) if (ids.length > 1) votes.set(ids[ids.length - 1], ids.length)
  return votes
}
