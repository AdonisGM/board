import { TEXT_SIZES } from './colors'
import type { Element } from './types'

// Elements in the shape the Claude whiteboard reads from its clipboard, so a
// copy in the board pastes there. It follows what the whiteboard itself copies
// (see the appendix of FORMAT.md): a section's title in `text`, one-word arrow
// heads, no box on text and link cards, membership of sections by position. The
// rest follows the original specification the importer undoes.

type Out = Record<string, unknown>
type Asset = { mime?: string; data?: string }

const SIZES = Object.entries(TEXT_SIZES)
// The whiteboard names its sizes; a number becomes the nearest name.
const sizeName = (size: unknown) =>
  typeof size === 'number' ? SIZES.reduce((best, s) => (Math.abs(s[1] - size) < Math.abs(best[1] - size) ? s : best))[0] : size

function headWord(heads: unknown): string {
  const [from, to] = Array.isArray(heads) ? heads : ['none', 'arrow']
  const start = from !== 'none'
  const end = to !== 'none'
  return start && end ? 'both' : start ? 'start' : end ? 'end' : 'none'
}

const tidy = (o: Out): Out => {
  for (const [k, v] of Object.entries(o)) if (v === undefined) delete o[k]
  return o
}

export function toClaudeElements(elements: readonly Element[], assets: Record<string, unknown>): Out[] {
  const out: Out[] = []
  for (const el of elements) {
    const common: Out = { type: el.type, id: el.id }
    const box = { x: el.x, y: el.y, w: el.w, h: el.h }
    const extra: Out = { rotation: el.rotation || undefined, opacity: el.opacity, groups: el.groups?.length ? el.groups : undefined, locked: el.locked || undefined }
    switch (el.type) {
      case 'shape':
        // A note was a flag on a rounded shape.
        Object.assign(common, box, { kind: el.kind === 'note' ? 'rounded' : el.kind, note: el.kind === 'note' || undefined, color: el.color, stroke: el.stroke, hollow: el.hollow, text: el.text, size: sizeName(el.size), textAlign: el.textAlign })
        break
      case 'text':
        Object.assign(common, { x: el.x, y: el.y, text: el.text, size: sizeName(el.size), color: el.color, wrap: el.wrap, textAlign: el.textAlign })
        break
      case 'container':
        Object.assign(common, box, { color: el.color, text: el.title })
        break
      case 'arrow':
        Object.assign(common, { from: el.from, to: el.to, fromSide: el.fromSide, toSide: el.toSide, bends: el.bends?.length ? el.bends : undefined, head: headWord(el.heads), dash: !!el.dash, color: el.color, label: el.label })
        break
      case 'stroke':
        Object.assign(common, box, { points: el.points, pressure: el.pressure, color: el.color, width: el.width })
        break
      case 'image': {
        // Images travel inside the element, as a data URI.
        const asset = assets[el.src] as Asset | undefined
        if (!asset?.data || !asset.mime) continue
        Object.assign(common, box, { src: `data:${asset.mime};base64,${asset.data}`, alt: el.alt, crop: el.crop })
        break
      }
      case 'table': {
        // A row held its cells directly, beside `at`.
        const rows: Out = {}
        for (const [id, row] of Object.entries(el.rows)) rows[id] = { at: row.at, ...(row.h ? { h: row.h } : {}), ...row.cells }
        Object.assign(common, box, { cols: el.cols, rows, fills: el.fills, heat: el.heat, span: el.spans?.length ? el.spans : undefined, size: sizeName(el.size), textAlign: el.textAlign })
        break
      }
      case 'html':
        // `state` was kept as a JSON string.
        Object.assign(common, box, { html: el.html, state: el.state === undefined ? undefined : JSON.stringify(el.state) })
        break
      case 'link': {
        // A card that leads within the board named its target instead.
        const inside = el.href.startsWith('#') ? el.href.slice(1) : undefined
        Object.assign(common, { x: el.x, y: el.y, title: el.title, kind: el.kind, href: inside ? undefined : el.href, target: inside })
        break
      }
      case 'sticker':
        Object.assign(common, box, { emoji: el.emoji, on: el.on })
        break
    }
    if (el.type !== 'link' && el.href) extra.href = el.href
    out.push(tidy({ ...common, ...extra }))
  }
  return out
}

// The words of the elements, one per line, as the whiteboard puts on the clipboard as plain text.
export function elementWords(elements: readonly Element[]): string {
  const lines: string[] = []
  for (const el of elements) {
    if (el.type === 'shape' || el.type === 'text') lines.push(el.text ?? '')
    else if (el.type === 'container' || el.type === 'link') lines.push(el.title)
    else if (el.type === 'arrow') lines.push(el.label ?? '')
    else if (el.type === 'table') {
      const cols = Object.entries(el.cols).sort((a, b) => a[1].at - b[1].at)
      for (const [, row] of Object.entries(el.rows).sort((a, b) => a[1].at - b[1].at)) lines.push(cols.map(([c]) => row.cells[c] ?? '').join('\t'))
    }
  }
  return lines.filter((l) => l.trim()).join('\n')
}
