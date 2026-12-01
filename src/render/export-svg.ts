import { createElement, FileText, Globe, LayoutDashboard, Link, Play, type IconNode } from 'lucide'
import { bytesToBase64 } from '../format/codec'
import { embedKind } from '../format/embed-kinds'
import { TEXT_SIZES } from '../format/colors'
import { hrefKind } from '../format/links'
import { parseMarkdown } from '../format/markdown'
import type { Board, Element } from '../format/types'
import { labelInsets, shapePath } from '../geometry/shapes'
import { strokePieces } from '../geometry/stroke'
import { SECTION_TITLE_BAND, type Point, type Rect } from '../geometry/bounds'
import { visibleBounds } from '../edit/hit'
import { t } from '../ui/i18n'
import { arrowRoute, countVotes } from './elements'
import { drawnSize } from './drawn'
import { part, pause, slicer, type Progress } from './pause'

// Exports a page, or part of it, as a standalone SVG of real SVG shapes and text
// (no HTML inside), so it opens in browsers and drawing apps alike. Text is laid
// out here with the same font and Markdown subset as the board, and the fonts it
// uses are embedded, so the picture and its PNG look as they do on screen.

export type ExportTheme = 'dark' | 'light'
// `files` holds a zipped board's images, which its assets point to by path.
// `progress` hears how far the export is, 0 to 1; `signal` cancels it between slices.
export type ExportOptions = {
  board: Board
  pageId: string
  ids?: Set<string>
  theme: ExportTheme
  background: boolean
  files?: Record<string, Uint8Array>
  progress?: Progress
  signal?: AbortSignal
}

const SANS = "'Inter Variable', Inter, system-ui, sans-serif"
const MONO = "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace"
const PAD = 32

// ---------------------------------------------------------------- colours

type Palette = Record<string, string>
const VARS = ['--bg', '--on-fill', '--el-surface', '--el-surface-2', '--el-line', '--el-muted', '--el-accent', '--el-code-bg']

// Reads the theme's colours by switching the page's theme for an instant; nothing is drawn in between.
function readPalette(theme: ExportTheme): Palette {
  const root = document.documentElement
  const was = root.dataset.theme
  root.dataset.theme = theme
  const style = getComputedStyle(root)
  const out: Palette = {}
  const names = [...VARS, ...['yellow', 'peach', 'pink', 'green', 'blue', 'purple', 'white', 'grey'].map((c) => `--fill-${c}`), ...['ink', 'terracotta', 'blue', 'green', 'purple'].map((c) => `--ink-${c}`)]
  for (const name of names) out[name] = style.getPropertyValue(name).trim()
  if (was === undefined) delete root.dataset.theme
  else root.dataset.theme = was
  return out
}

// ---------------------------------------------------------------- text layout

type Style = { size: number; weight: number; italic?: boolean; mono?: boolean; underline?: boolean; color: string; spacing: number }
type Piece = { text: string; style: Style; width: number }
type Line = { pieces: Piece[]; width: number; indent: number; marker?: string }
type Laid = { lines: Line[]; width: number; height: number; lineHeight: number }

const measurer = document.createElement('canvas').getContext('2d')!
const fontOf = (s: Style) => `${s.italic ? 'italic ' : ''}${s.weight} ${s.mono ? s.size * 0.88 : s.size}px ${s.mono ? MONO : SANS}`
function measure(text: string, s: Style): number {
  measurer.font = fontOf(s)
  return measurer.measureText(text).width + s.spacing * text.length
}

const sizeOf = (size: unknown) => (typeof size === 'number' ? size : (TEXT_SIZES[size as keyof typeof TEXT_SIZES] ?? 16))

// Lays out Markdown text into lines, wrapping at `width` when given.
function layout(text: string, base: Omit<Style, 'italic' | 'mono' | 'underline'>, lineHeight: number, width?: number): Laid {
  const lines: Line[] = []
  for (const block of parseMarkdown(text)) {
    const indent = block.kind === 'para' ? 0 : base.size * 1.3
    const marker = block.kind === 'bullet' ? '•' : block.kind === 'number' ? `${block.n}.` : undefined
    const room = width === undefined ? Infinity : Math.max(base.size, width - indent)
    let line: Line = { pieces: [], width: 0, indent, marker }
    const push = () => {
      // Trailing spaces do not count towards alignment.
      while (line.pieces.length && !line.pieces[line.pieces.length - 1].text.trim()) line.width -= line.pieces.pop()!.width
      lines.push(line)
      line = { pieces: [], width: 0, indent }
    }
    for (const inline of block.inlines) {
      const style: Style = { ...base, weight: inline.bold ? Math.max(700, base.weight) : base.weight, italic: inline.italic, mono: inline.code, underline: !!inline.href }
      for (const token of inline.text.split(/(\s+)/).filter(Boolean)) {
        let w = measure(token, style)
        if (line.width + w > room && token.trim() && line.pieces.length) push()
        if (!token.trim() && !line.pieces.length && lines.length && lines[lines.length - 1].indent === indent && line !== lines[lines.length - 1]) continue
        // A word longer than the line breaks anywhere, as overflow-wrap does on screen.
        let rest = token
        while (w > room && rest.length > 1) {
          let n = rest.length - 1
          while (n > 1 && measure(rest.slice(0, n), style) > room - line.width) n--
          const part = rest.slice(0, n)
          line.pieces.push({ text: part, style, width: measure(part, style) })
          line.width += measure(part, style)
          push()
          rest = rest.slice(n)
          w = measure(rest, style)
        }
        line.pieces.push({ text: rest, style, width: w })
        line.width += w
      }
    }
    push()
  }
  const widest = Math.max(0, ...lines.map((l) => l.indent + l.width))
  return { lines, width: widest, height: lines.length * base.size * lineHeight, lineHeight }
}

// Also drops the control characters XML 1.0 forbids, which pasted text can carry.
const esc = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// Draws laid-out text into a box: `align` across, the first line's top at `top`.
function textSvg(laid: Laid, box: { x: number; top: number; width: number }, align: string, used: Set<string>): string {
  let out = ''
  laid.lines.forEach((line, i) => {
    if (!line.pieces.length && !line.marker) return
    const size = line.pieces[0]?.style.size ?? 16
    const lh = size * laid.lineHeight
    const baseline = box.top + i * lh + lh / 2 + size * 0.35
    const room = box.width - line.indent
    const shift = align === 'center' ? (room - line.width) / 2 : align === 'right' ? room - line.width : 0
    let x = box.x + line.indent + Math.max(0, shift)
    if (line.marker) {
      for (const ch of line.marker) used.add(ch)
      const style = line.pieces[0]?.style
      out += `<text x="${(box.x + line.indent - size * 0.35).toFixed(1)}" y="${baseline.toFixed(1)}" text-anchor="end" font-family="${esc(SANS)}" font-size="${size}" fill="${style?.color ?? 'currentColor'}">${esc(line.marker)}</text>`
    }
    for (const p of line.pieces) {
      for (const ch of p.text) used.add(p.style.mono ? `m${ch}` : ch)
      const s = p.style
      const attrs = [
        `x="${x.toFixed(1)}"`,
        `y="${baseline.toFixed(1)}"`,
        `font-family="${esc(s.mono ? MONO : SANS)}"`,
        `font-size="${(s.mono ? s.size * 0.88 : s.size).toFixed(2)}"`,
        `font-weight="${s.weight}"`,
        s.italic ? 'font-style="italic"' : '',
        s.underline ? 'text-decoration="underline"' : '',
        s.spacing ? `letter-spacing="${s.spacing.toFixed(2)}"` : '',
        `fill="${s.color}"`,
        'xml:space="preserve"',
      ]
      out += `<text ${attrs.filter(Boolean).join(' ')}>${esc(p.text)}</text>`
      x += p.width
    }
  })
  return out
}

// One line, cut with an ellipsis to fit `width`.
function fitLine(text: string, s: Style, width: number): string {
  if (measure(text, s) <= width) return text
  let n = text.length
  while (n > 0 && measure(`${text.slice(0, n)}…`, s) > width) n--
  return `${text.slice(0, n)}…`
}

// ---------------------------------------------------------------- elements

function iconSvg(icon: IconNode, x: number, y: number, size: number, color: string): string {
  const node = createElement(icon, { width: size, height: size, stroke: color })
  node.setAttribute('x', String(x))
  node.setAttribute('y', String(y))
  return node.outerHTML
}

const LINK_ICONS: Record<string, IconNode> = { website: Globe, board: LayoutDashboard, video: Play, doc: FileText, document: FileText }

function arrowHead(kind: string, at: Point, dir: Point, width: number, color: string): string {
  if (kind === 'circle') return `<circle cx="${at.x}" cy="${at.y}" r="${3 + width}" fill="${color}"/>`
  if (kind !== 'arrow') return ''
  const size = 8 + width * 2
  const back = { x: at.x - dir.x * size, y: at.y - dir.y * size }
  const side = { x: -dir.y * size * 0.5, y: dir.x * size * 0.5 }
  const pts = [at, { x: back.x + side.x, y: back.y + side.y }, { x: back.x - side.x, y: back.y - side.y }]
  return `<polygon points="${pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="${color}" stroke="${color}" stroke-linejoin="round"/>`
}

type Ctx = { board: Board; pal: Palette; used: Set<string>; votes: Map<string, number>; defs: string[]; files: Record<string, Uint8Array> }

const fillOf = (ctx: Ctx, c: string | undefined, fallback: string) => {
  const v = c ?? fallback
  return v.startsWith('#') ? v : (ctx.pal[`--fill-${v}`] ?? v)
}
const inkOf = (ctx: Ctx, c: string | undefined, fallback = 'ink') => {
  const v = c ?? fallback
  return v.startsWith('#') ? v : (ctx.pal[`--ink-${v}`] ?? v)
}

function frame(el: { x: number; y: number; w: number; h: number; rotation?: number; opacity?: number }, inner: string): string {
  const cx = el.x + el.w / 2
  const cy = el.y + el.h / 2
  const rotate = el.rotation ? ` rotate(${el.rotation} ${cx} ${cy})` : ''
  const opacity = el.opacity !== undefined && el.opacity < 1 ? ` opacity="${el.opacity}"` : ''
  return `<g transform="translate(0 0)${rotate}"${opacity}>${inner}</g>`
}

function elementSvg(el: Element, ctx: Ctx): string {
  const { pal, used } = ctx
  switch (el.type) {
    case 'shape': {
      const note = el.kind === 'note'
      const path = shapePath(el.kind, el.w, el.h)
      const fill = el.hollow ? 'none' : fillOf(ctx, el.color, note ? 'yellow' : 'white')
      const stroke = el.stroke ? inkOf(ctx, el.stroke) : 'none'
      let inner = `<g transform="translate(${el.x} ${el.y})"${note ? ' filter="url(#note-shadow)"' : ''}><path d="${path.outline}" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>`
      if (path.detail) inner += `<path d="${path.detail}" fill="none" stroke="${el.stroke ? stroke : 'rgba(31,33,36,0.35)'}" stroke-width="1.5"/>`
      inner += '</g>'
      if (el.text) {
        const inset = labelInsets(el.kind, el.w, el.h)
        const size = sizeOf(el.size)
        const width = el.w - inset.left - inset.right - (note ? 4 : 0)
        const laid = layout(el.text, { size, weight: 400, color: el.hollow ? pal['--ink-ink'] : pal['--on-fill'], spacing: 0 }, 1.4, width)
        const boxH = el.h - inset.top - inset.bottom
        const top = note ? el.y + inset.top + 4 : el.y + inset.top + Math.max(0, (boxH - laid.height) / 2)
        inner += textSvg(laid, { x: el.x + inset.left + (note ? 2 : 0), top, width }, el.textAlign ?? (note ? 'left' : 'center'), used)
      }
      return frame(el, inner)
    }
    case 'text': {
      const size = sizeOf(el.size)
      const big = size >= 40
      const empty = !el.text
      const laid = layout(empty ? (el.placeholder ?? '') : el.text, { size, weight: big ? 700 : 400, color: empty ? pal['--el-muted'] : inkOf(ctx, el.color), spacing: big ? -0.02 * size : 0 }, big ? 1.15 : 1.4, el.wrap)
      const { w, h } = drawnSize(el)
      return frame({ ...el, w, h }, textSvg(laid, { x: el.x, top: el.y, width: el.wrap ?? w }, el.textAlign ?? 'left', used))
    }
    case 'container': {
      const color = fillOf(ctx, el.color, 'grey')
      const title: Style = { size: 14, weight: 600, color: pal['--ink-ink'], spacing: 0 }
      const shown = fitLine(el.title, title, el.w - 2)
      for (const ch of shown) used.add(ch)
      return frame(
        el,
        `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="12" fill="${color}" fill-opacity="0.09" stroke="${color}" stroke-opacity="0.55" stroke-width="1.5"/>` +
          `<text x="${el.x + 2}" y="${el.y - 6 - 3}" font-family="${esc(SANS)}" font-size="14" font-weight="600" fill="${title.color}">${esc(shown)}</text>`,
      )
    }
    case 'arrow': {
      const route = arrowRoute(ctx.board, el)
      if (!route) return ''
      const color = inkOf(ctx, el.color)
      const width = el.width ?? 2
      const dash = el.dash ? ` stroke-dasharray="${width * 3} ${width * 3}"` : ''
      const [start, end] = el.heads ?? ['none', 'arrow']
      let out = `<path d="${route.d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${dash}/>`
      out += arrowHead(start, route.start, route.startDir, width, color) + arrowHead(end, route.end, route.endDir, width, color)
      if (el.label) {
        const style: Style = { size: 13, weight: 400, color, spacing: 0 }
        const w = measure(el.label, style) + 12
        for (const ch of el.label) used.add(ch)
        out += `<rect x="${route.label.x - w / 2}" y="${route.label.y - 10}" width="${w}" height="20" rx="4" fill="${pal['--bg']}"/>`
        out += `<text x="${route.label.x}" y="${route.label.y + 4.5}" text-anchor="middle" font-family="${esc(SANS)}" font-size="13" fill="${color}">${esc(el.label)}</text>`
      }
      return el.opacity !== undefined && el.opacity < 1 ? `<g opacity="${el.opacity}">${out}</g>` : out
    }
    case 'stroke': {
      const color = inkOf(ctx, el.color)
      const paths = strokePieces(el.points, el.width ?? 2, el.pressure)
        .map((p) => `<path d="${p.d}" fill="none" stroke="${color}" stroke-width="${p.width}" stroke-linecap="round" stroke-linejoin="round"/>`)
        .join('')
      return frame(el, `<g transform="translate(${el.x} ${el.y})">${paths}</g>`)
    }
    case 'image': {
      const asset = ctx.board.assets[el.src]
      const bytes = asset?.path !== undefined ? ctx.files[asset.path] : undefined
      const data = asset?.data ?? (bytes ? bytesToBase64(bytes) : undefined)
      const clip = `clip-${el.id}`
      ctx.defs.push(`<clipPath id="${esc(clip)}"><rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="6"/></clipPath>`)
      if (!asset || !data) {
        const label = fitLine(el.alt ?? t.viewer.missingImage, { size: 12, weight: 400, color: pal['--el-muted'], spacing: 0 }, el.w - 16)
        for (const ch of label) used.add(ch)
        return frame(el, `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="6" fill="${pal['--el-surface-2']}" stroke="${pal['--el-line']}" stroke-dasharray="4 3"/><text x="${el.x + el.w / 2}" y="${el.y + el.h / 2 + 4}" text-anchor="middle" font-family="${esc(SANS)}" font-size="12" fill="${pal['--el-muted']}">${esc(label)}</text>`)
      }
      // object-fit: cover, then the crop's zoom about its focus point, as on screen.
      const zoom = el.crop?.zoom ?? 1
      const fx = el.crop?.x ?? 0.5
      const fy = el.crop?.y ?? 0.5
      const w = el.w * zoom
      const h = el.h * zoom
      const x = el.x - (w - el.w) * fx
      const y = el.y - (h - el.h) * fy
      const ratio = `xMid${'YMid'} slice`
      const align = `x${fx < 0.34 ? 'Min' : fx > 0.66 ? 'Max' : 'Mid'}Y${fy < 0.34 ? 'Min' : fy > 0.66 ? 'Max' : 'Mid'} slice`
      return frame(el, `<g clip-path="url(#${esc(clip)})"><image href="data:${asset.mime};base64,${data}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="${el.crop ? align : ratio}"/></g>`)
    }
    case 'table': {
      const cols = Object.entries(el.cols).sort((a, b) => a[1].at - b[1].at)
      const rows = Object.entries(el.rows).sort((a, b) => a[1].at - b[1].at)
      const size = sizeOf(el.size)
      const xs = [0]
      for (const [, c] of cols) xs.push(xs[xs.length - 1] + c.w)
      // Heat colours a column (or row) by value, header row aside, like the board.
      const heat = new Map<string, number>()
      if (el.heat) {
        const cells = el.heat.axis === 'col' ? rows.slice(1).map(([r, row]) => [`${r}:${el.heat!.id}`, row.cells[el.heat!.id]] as const) : cols.map(([c]) => [`${el.heat!.id}:${c}`, el.rows[el.heat!.id]?.cells[c]] as const)
        const values = cells.flatMap(([k, v]) => (v !== undefined && Number.isFinite(Number.parseFloat(v)) ? [[k, Number.parseFloat(v)] as const] : []))
        const lo = Math.min(...values.map(([, n]) => n))
        const hi = Math.max(...values.map(([, n]) => n))
        for (const [k, n] of values) heat.set(k, hi > lo ? (n - lo) / (hi - lo) : 1)
      }
      const covered = new Set<string>()
      for (const s of el.spans ?? []) {
        const r0 = rows.findIndex(([r]) => r === s.row)
        const c0 = cols.findIndex(([c]) => c === s.col)
        for (let r = r0; r < r0 + s.rows; r++) for (let c = c0; c < c0 + s.cols; c++) if (r !== r0 || c !== c0) covered.add(`${r}:${c}`)
      }
      // Row heights follow their tallest cell.
      const cellText = (r: number, c: number) => rows[r][1].cells[cols[c][0]] ?? ''
      const spanOf = (r: number, c: number) => el.spans?.find((s) => s.row === rows[r][0] && s.col === cols[c][0])
      const heights = rows.map(([, row], r) => {
        let h = row.h ?? 36
        cols.forEach((_, c) => {
          if (covered.has(`${r}:${c}`)) return
          const span = spanOf(r, c)
          const w = xs[c + (span?.cols ?? 1)] - xs[c] - 20
          const laid = layout(cellText(r, c), { size, weight: r === 0 ? 600 : 400, color: '#000', spacing: 0 }, 1.4, w)
          if (!span || span.rows === 1) h = Math.max(h, laid.height + 14)
        })
        return h
      })
      const ys = [0]
      for (const h of heights) ys.push(ys[ys.length - 1] + h)
      const W = xs[xs.length - 1]
      const H = ys[ys.length - 1]
      const clip = `clip-${el.id}`
      ctx.defs.push(`<clipPath id="${esc(clip)}"><rect x="${el.x}" y="${el.y}" width="${W}" height="${H}" rx="8"/></clipPath>`)
      let inner = `<rect x="${el.x}" y="${el.y}" width="${W}" height="${H}" rx="8" fill="${pal['--el-surface']}"/><g clip-path="url(#${esc(clip)})">`
      rows.forEach(([rowId], r) => {
        cols.forEach(([colId], c) => {
          if (covered.has(`${r}:${c}`)) return
          const span = spanOf(r, c)
          const x = el.x + xs[c]
          const y = el.y + ys[r]
          const w = xs[c + (span?.cols ?? 1)] - xs[c]
          const h = ys[r + (span?.rows ?? 1)] - ys[r]
          const named = el.fills?.[rowId]?.[colId]
          const level = heat.get(`${rowId}:${colId}`)
          let bg = r === 0 ? pal['--el-surface-2'] : ''
          let filled = false
          if (named) {
            bg = fillOf(ctx, named, 'white')
            filled = true
          } else if (level !== undefined && el.heat) {
            bg = mix(fillOf(ctx, el.heat.to, 'green'), fillOf(ctx, el.heat.from, 'white'), level)
            filled = true
          }
          if (bg) inner += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${bg}"/>`
          inner += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${pal['--el-line']}"/>`
          const laid = layout(cellText(r, c), { size, weight: r === 0 ? 600 : 400, color: filled ? pal['--on-fill'] : pal['--ink-ink'], spacing: 0 }, 1.4, w - 20)
          inner += textSvg(laid, { x: x + 10, top: y + 7, width: w - 20 }, el.textAlign ?? 'left', used)
        })
      })
      inner += `</g><rect x="${el.x + 0.5}" y="${el.y + 0.5}" width="${W - 1}" height="${H - 1}" rx="8" fill="none" stroke="${pal['--el-line']}"/>`
      return frame({ ...el, w: W, h: H }, inner)
    }
    case 'html': {
      // A live page cannot be a picture; the embed shows as its card.
      const kind = embedKind(el)
      const label = kind === 'bpmn' ? 'BPMN' : kind === 'latex' ? 'TeX' : '</>'
      for (const ch of label) used.add(ch)
      return frame(el, `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="8" fill="#ffffff"/><text x="${el.x + el.w / 2}" y="${el.y + el.h / 2 + 6}" text-anchor="middle" font-family="${esc(SANS)}" font-size="16" fill="#9f9a92">${esc(label)}</text>`)
    }
    case 'link': {
      const kind = hrefKind(el.href)
      const title: Style = { size: 14, weight: 600, color: pal['--ink-ink'], spacing: 0 }
      const sub: Style = { size: 12, weight: 400, color: pal['--el-muted'], spacing: 0 }
      const room = el.w - 14 - 36 - 12 - 14
      const subText = kind === 'internal' ? t.viewer.onThisBoard : kind === 'external' ? el.href.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] : el.href
      const a = fitLine(el.title, title, room)
      const b = fitLine(subText, sub, room)
      for (const ch of a + b) used.add(ch)
      const cy = el.y + el.h / 2
      const icon = LINK_ICONS[el.kind ?? ''] ?? (kind === 'internal' ? LayoutDashboard : Link)
      return frame(
        el,
        `<rect x="${el.x}" y="${el.y}" width="${el.w}" height="${el.h}" rx="10" fill="${pal['--el-surface']}" stroke="${pal['--el-line']}"/>` +
          `<rect x="${el.x + 14}" y="${cy - 18}" width="36" height="36" rx="8" fill="${pal['--el-surface-2']}"/>` +
          iconSvg(icon, el.x + 23, cy - 9, 18, pal['--el-accent']) +
          `<text x="${el.x + 62}" y="${cy - 2}" font-family="${esc(SANS)}" font-size="14" font-weight="600" fill="${title.color}">${esc(a)}</text>` +
          `<text x="${el.x + 62}" y="${cy + 14}" font-family="${esc(SANS)}" font-size="12" fill="${sub.color}">${esc(b)}</text>`,
      )
    }
    case 'sticker': {
      const size = Math.min(el.w, el.h) * 0.85
      let out = `<text x="${el.x + el.w / 2}" y="${el.y + el.h / 2 + size * 0.35}" text-anchor="middle" font-size="${size}">${esc(el.emoji)}</text>`
      const votes = ctx.votes.get(el.id)
      if (votes) {
        const bx = el.x + el.w + 8 - 9
        const by = el.y - 6 + 9
        out += `<rect x="${bx - 9}" y="${by - 9}" width="18" height="18" rx="9" fill="${pal['--ink-ink']}"/><text x="${bx}" y="${by + 4}" text-anchor="middle" font-family="${esc(SANS)}" font-size="11" font-weight="700" fill="${pal['--el-surface']}">${votes}</text>`
        for (const ch of String(votes)) used.add(ch)
      }
      return frame(el, out)
    }
  }
  return ''
}

// Mixes two hex colours: `k` of `a` and the rest of `b`.
function mix(a: string, b: string, k: number): string {
  const rgb = (h: string) => (/^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) : [255, 255, 255])
  const [x, y] = [rgb(a), rgb(b)]
  return `#${x.map((v, i) => Math.round(v * k + y[i] * (1 - k)).toString(16).padStart(2, '0')).join('')}`
}

// ---------------------------------------------------------------- fonts

// The subsets fontsource splits these fonts into, with the same unicode-range,
// so each embedded file serves exactly its own letters.
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'
const VIETNAMESE = 'U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB'

function inRange(ranges: string, code: number): boolean {
  return ranges.split(',').some((r) => {
    const [a, b] = r.slice(2).split('-').map((h) => Number.parseInt(h, 16))
    return code >= a && code <= (b ?? a)
  })
}

type Font = { family: string; weight: string; ranges: string; mono: boolean; url: () => Promise<string> }
const FONTS: Font[] = [
  { family: 'Inter Variable', weight: '100 900', ranges: LATIN, mono: false, url: () => import('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url').then((m) => m.default) },
  { family: 'Inter Variable', weight: '100 900', ranges: LATIN_EXT, mono: false, url: () => import('@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2?url').then((m) => m.default) },
  { family: 'Inter Variable', weight: '100 900', ranges: VIETNAMESE, mono: false, url: () => import('@fontsource-variable/inter/files/inter-vietnamese-wght-normal.woff2?url').then((m) => m.default) },
  { family: 'JetBrains Mono Variable', weight: '100 800', ranges: LATIN, mono: true, url: () => import('@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2?url').then((m) => m.default) },
]

// `used` holds each character drawn, with an "m" in front for code.
async function fontFaces(used: Set<string>): Promise<string> {
  const faces: string[] = []
  for (const font of FONTS) {
    const needed = [...used].some((c) => (font.mono ? c.length === 2 && c[0] === 'm' : c.length === 1) && inRange(font.ranges, c.codePointAt(font.mono ? 1 : 0) ?? 0))
    if (!needed) continue
    const bytes = new Uint8Array(await (await fetch(await font.url())).arrayBuffer())
    let raw = ''
    for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    faces.push(`@font-face{font-family:'${font.family}';font-weight:${font.weight};src:url(data:font/woff2;base64,${btoa(raw)}) format('woff2');unicode-range:${font.ranges}}`)
  }
  return faces.join('')
}

// ---------------------------------------------------------------- the picture

// The elements to draw: the given ones with what belongs to them (a section's
// contents, stickers) and arrows between them, or the whole page.
function chosen(board: Board, pageId: string, ids?: Set<string>): string[] {
  const order = board.pages.find((p) => p.id === pageId)?.order ?? []
  if (!ids || !ids.size) return order
  const keep = new Set(ids)
  // Arrows between two chosen elements come along, as they do when copying.
  for (const id of order) {
    const el = board.elements[id]
    if (el?.type === 'arrow' && typeof el.from === 'string' && typeof el.to === 'string' && keep.has(el.from) && keep.has(el.to)) keep.add(id)
  }
  let grew = true
  while (grew) {
    grew = false
    for (const id of order) {
      const el = board.elements[id]
      if (!el || keep.has(id)) continue
      const belongs = (el.parent && keep.has(el.parent)) || (el.type === 'sticker' && el.on && keep.has(el.on))
      if (belongs) {
        keep.add(id)
        grew = true
      }
    }
  }
  return order.filter((id) => keep.has(id))
}

// The picture of an export, element by element: each element's markup with the
// box it draws in, and what every piece needs (fonts, clip paths, the shadow).
type Prepared = {
  parts: { svg: string; box: Rect }[]
  head: string
  x0: number
  y0: number
  width: number
  height: number
  background: string
  withBackground: boolean
  title: string
}

const SHADOW =
  '<filter id="note-shadow" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="1" stdDeviation="0.5" flood-color="#000" flood-opacity="0.18"/><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000" flood-opacity="0.18"/></filter>'

async function prepare(opts: ExportOptions): Promise<Prepared | null> {
  const { board, pageId } = opts
  const ids = chosen(board, pageId, opts.ids)
  if (!ids.length) return null
  await document.fonts.ready
  const ctx: Ctx = { board, pal: readPalette(opts.theme), used: new Set(), votes: countVotes(board, ids), defs: [], files: opts.files ?? {} }
  const parts: Prepared['parts'] = []
  // Plain loops for the extent: spreading tens of thousands of numbers into Math.min overflows Safari.
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  // Drawn in slices, so a big board does not freeze the page.
  const breathe = slicer(opts.signal)
  for (let i = 0; i < ids.length; i++) {
    const el = board.elements[ids[i]]
    const b = el ? visibleBounds(board, el) : null
    if (el && b) {
      // Section titles sit above the frame; vote badges poke out of stickers.
      const box = el.type === 'container' ? { ...b, y: b.y - SECTION_TITLE_BAND, h: b.h + SECTION_TITLE_BAND } : el.type === 'sticker' ? { x: b.x, y: b.y - 6, w: b.w + 8, h: b.h + 6 } : b
      left = Math.min(left, box.x)
      top = Math.min(top, box.y)
      right = Math.max(right, box.x + box.w)
      bottom = Math.max(bottom, box.y + box.h)
      parts.push({ svg: elementSvg(el, ctx), box })
    }
    if (i % 32 === 31) {
      opts.progress?.((0.9 * i) / ids.length)
      await breathe()
    }
  }
  if (!parts.length) return null
  const faces = await fontFaces(ctx.used)
  opts.progress?.(1)
  const x0 = left - PAD
  const y0 = top - PAD
  return {
    parts,
    head: `<defs>${faces ? `<style>${faces}</style>` : ''}${SHADOW}${ctx.defs.join('')}</defs>`,
    x0,
    y0,
    width: Math.ceil(right - x0 + PAD),
    height: Math.ceil(bottom - y0 + PAD),
    background: ctx.pal['--bg'],
    withBackground: opts.background,
    title: board.meta.title,
  }
}

// An SVG of the region `view` (in board units), `size` pixels big, with the given pieces.
function svgOf(p: Prepared, view: Rect, size: { w: number; h: number }, pieces: string[]): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.w}" height="${size.h}" viewBox="${view.x} ${view.y} ${view.w} ${view.h}">` +
    `<title>${esc(p.title)}</title>` +
    p.head +
    (p.withBackground ? `<rect x="${view.x}" y="${view.y}" width="${view.w}" height="${view.h}" fill="${p.background}"/>` : '') +
    pieces.join('') +
    '</svg>'
  )
}

export async function exportSvg(opts: ExportOptions): Promise<{ svg: string; width: number; height: number; background: string } | null> {
  const p = await prepare(opts)
  if (!p) return null
  const view = { x: p.x0, y: p.y0, w: p.width, h: p.height }
  const svg = svgOf(
    p,
    view,
    { w: p.width, h: p.height },
    p.parts.map((part) => part.svg),
  )
  return { svg, width: p.width, height: p.height, background: p.background }
}

// The browser decodes and draws an SVG image in one piece, on the page's own
// thread: for a board of tens of thousands of elements, seconds of frozen page.
// So a big picture is drawn in tiles, each a small SVG of only what lies in it,
// decoded and drawn on its own, with pauses between. The tiles are sized from
// the picture: a small one is a single tile; a big one gets as few tiles as keep
// each under MAX_TILE_PIXELS and about MAX_TILE_ELEMENTS elements, shaped like it.
const MAX_TILE_PIXELS = 2048 * 2048
const MAX_TILE_ELEMENTS = 1500
const MIN_TILE = 512
// Board units around each element's box that its drawing may still reach (a shadow, a stroke).
const BLEED = 24

// For tests: a fixed tile size instead, or null for the sizing above.
let fixedTile: number | null = null
export function setTileSize(px: number | null): void {
  fixedTile = px
}

function tileSize(width: number, height: number, elements: number): { w: number; h: number } {
  if (fixedTile) return { w: fixedTile, h: fixedTile }
  const count = Math.max(1, Math.ceil((width * height) / MAX_TILE_PIXELS), Math.ceil(elements / MAX_TILE_ELEMENTS))
  const cols = Math.min(Math.max(1, Math.round(Math.sqrt((count * width) / height))), Math.max(1, Math.floor(width / MIN_TILE)))
  const rows = Math.min(Math.ceil(count / cols), Math.max(1, Math.floor(height / MIN_TILE)))
  return { w: Math.ceil(width / cols), h: Math.ceil(height / rows) }
}

type Tiled = { width: number; height: number; units: { w: number; h: number }; background: string }

async function drawTiles(
  opts: ExportOptions,
  scale: number,
  maxPixels: number,
  onTile: (tile: HTMLCanvasElement, x: number, y: number, w: number, h: number, size: { width: number; height: number }) => void,
): Promise<Tiled | null> {
  const p = await prepare({ ...opts, progress: part(opts.progress, 0, 0.3) })
  if (!p) return null
  // Very large boards are drawn smaller rather than failing.
  const fit = Math.min(scale, 16384 / p.width, 16384 / p.height, Math.sqrt(maxPixels / (p.width * p.height)))
  const width = Math.max(1, Math.round(p.width * fit))
  const height = Math.max(1, Math.round(p.height * fit))
  const tile = tileSize(width, height, p.parts.length)
  const cols = Math.ceil(width / tile.w)
  const rows = Math.ceil(height / tile.h)
  // Each piece goes to the tiles its box (and bleed) touches.
  const tiles: number[][] = Array.from({ length: cols * rows }, () => [])
  p.parts.forEach((piece, i) => {
    const b = piece.box
    const c0 = Math.max(0, Math.floor(((b.x - BLEED - p.x0) * fit) / tile.w))
    const c1 = Math.min(cols - 1, Math.floor(((b.x + b.w + BLEED - p.x0) * fit) / tile.w))
    const r0 = Math.max(0, Math.floor(((b.y - BLEED - p.y0) * fit) / tile.h))
    const r1 = Math.min(rows - 1, Math.floor(((b.y + b.h + BLEED - p.y0) * fit) / tile.h))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) tiles[r * cols + c].push(i)
  })
  const canvas = document.createElement('canvas')
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  for (let t = 0; t < tiles.length; t++) {
    opts.signal?.throwIfAborted()
    const x = (t % cols) * tile.w
    const y = Math.floor(t / cols) * tile.h
    const w = Math.min(tile.w, width - x)
    const h = Math.min(tile.h, height - y)
    canvas.width = w
    canvas.height = h
    const view = { x: p.x0 + x / fit, y: p.y0 + y / fit, w: w / fit, h: h / fit }
    const svg = svgOf(
      p,
      view,
      { w, h },
      tiles[t].map((i) => p.parts[i].svg),
    )
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      // Fonts inside an SVG image can settle a moment after it decodes; the first
      // tile waits for them, later ones find them loaded.
      await new Promise((r) => setTimeout(r, t === 0 ? 60 : 0))
      g.clearRect(0, 0, w, h)
      g.drawImage(img, 0, 0, w, h)
    } finally {
      URL.revokeObjectURL(url)
    }
    onTile(canvas, x, y, w, h, { width, height })
    opts.progress?.(0.3 + (0.7 * (t + 1)) / tiles.length)
    await pause()
  }
  return { width, height, units: { w: p.width, h: p.height }, background: p.background }
}

// The export drawn into one canvas at `scale` pixels per board unit, within the
// browser's canvas limits and `maxPixels`. `background` is the theme's board colour.
export async function rasterize(
  opts: ExportOptions,
  scale: number,
  maxPixels = 268_000_000,
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; background: string } | null> {
  const canvas = document.createElement('canvas')
  let g: CanvasRenderingContext2D | null = null
  const done = await drawTiles(opts, scale, maxPixels, (tile, x, y, _w, _h, size) => {
    if (!g) {
      canvas.width = size.width
      canvas.height = size.height
      g = canvas.getContext('2d')!
    }
    g.drawImage(tile, x, y)
  })
  return done ? { canvas, width: done.units.w, height: done.units.h, background: done.background } : null
}

// The export as RGB pixels, three bytes each, built tile by tile so no single
// huge canvas is read back at once (for PDF pages).
export async function rasterPixels(
  opts: ExportOptions,
  scale: number,
  maxPixels: number,
): Promise<{ pixels: Uint8Array; width: number; height: number; units: { w: number; h: number }; background: string } | null> {
  let rgb: Uint8Array | null = null
  const done = await drawTiles(opts, scale, maxPixels, (tile, x, y, w, h, size) => {
    rgb ??= new Uint8Array(size.width * size.height * 3)
    const data = tile.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data
    for (let row = 0; row < h; row++) {
      let j = ((y + row) * size.width + x) * 3
      for (let i = row * w * 4, end = i + w * 4; i < end; i += 4, j += 3) {
        rgb[j] = data[i]
        rgb[j + 1] = data[i + 1]
        rgb[j + 2] = data[i + 2]
      }
    }
  })
  return done && rgb ? { pixels: rgb, width: done.width, height: done.height, units: done.units, background: done.background } : null
}

export async function exportPng(opts: ExportOptions, scale: number): Promise<Blob | null> {
  const drawn = await rasterize({ ...opts, progress: part(opts.progress, 0, 0.85) }, scale)
  if (!drawn) return null
  const png = await new Promise<Blob | null>((resolve) => drawn.canvas.toBlob(resolve, 'image/png'))
  opts.progress?.(1)
  return png
}
