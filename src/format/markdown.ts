import { hrefKind } from './links'

// The Markdown subset of FORMAT.md section 6, parsed into plain data. Rendering
// builds DOM from this with textContent only, so file text can never become HTML.

// `raw`: the source of a link whose target is not followed, kept so editing the text does not lose it.
export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean; href?: string; raw?: string }
export type Block = { kind: 'para' | 'bullet' | 'number'; n?: number; inlines: Inline[] }

// Link targets may contain one level of balanced parentheses, as in Wikipedia URLs.
const TOKEN = /`([^`]+)`|\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*]+)\*/g

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    const [, code, label, url, both, bold, italic] = m
    if (code !== undefined) out.push({ text: code, code: true })
    else if (label !== undefined) {
      // A link with a scheme we do not follow stays visible as its label, without a link.
      out.push(hrefKind(url) === 'unsafe' ? { text: label, raw: m[0] } : { text: label, href: url })
    } else if (both !== undefined) out.push({ text: both, bold: true, italic: true })
    else if (bold !== undefined) out.push({ text: bold, bold: true })
    else out.push({ text: italic, italic: true })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

export function parseMarkdown(text: string): Block[] {
  return text.split('\n').map((line) => {
    const bullet = /^- (.*)$/.exec(line)
    if (bullet) return { kind: 'bullet', inlines: parseInline(bullet[1]) }
    const number = /^(\d+)\. (.*)$/.exec(line)
    if (number) return { kind: 'number', n: Number(number[1]), inlines: parseInline(number[2]) }
    return { kind: 'para', inlines: parseInline(line) }
  })
}

export function plainText(text: string): string {
  return parseMarkdown(text)
    .map((b) => b.inlines.map((i) => i.text).join(''))
    .join(' ')
}
