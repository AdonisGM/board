import { renderMarkdown } from '../render/markdown-dom'

// Text edited as it looks: bold, italic, code, links and lists stay drawn while
// typing, and the stored text stays the Markdown subset of FORMAT.md section 6.
// The box is filled from the Markdown and read back from what the browser's own
// editing made of it, which differs by engine: new lines as <p> or <div>, bold as
// <b> or <strong>, text straight in the box after everything was typed over.

type Style = { bold: boolean; italic: boolean; code: boolean; href?: string }
type Run = Style & { text: string }
type Line = { prefix: string; runs: Run[] }

const PLAIN: Style = { bold: false, italic: false, code: false }
const BLOCKS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE'])
const isBlock = (node: Node) => node instanceof HTMLElement && BLOCKS.has(node.tagName)

export function renderEditable(text: string, box: HTMLElement): void {
  box.replaceChildren()
  renderMarkdown(text, box, { source: true })
}

// Bold and italic come from tags and the style attribute only, never the computed
// style: a large heading is bold all through, and that is not Markdown bold.
function styleOf(el: HTMLElement, outer: Style): Style {
  const style = { ...outer }
  const tag = el.tagName
  if (tag === 'B' || tag === 'STRONG') style.bold = true
  if (tag === 'I' || tag === 'EM') style.italic = true
  if (tag === 'CODE') style.code = true
  if (tag === 'A' && el.dataset.href) style.href = el.dataset.href
  const weight = el.style.fontWeight
  if (weight) style.bold = weight === 'bold' || weight === 'bolder' || Number(weight) >= 600
  const slant = el.style.fontStyle
  if (slant) style.italic = slant === 'italic' || slant === 'oblique'
  return style
}

// Something drawn on the line: text, a line break, or inline elements holding them.
function hasContent(node: Node): boolean {
  if (node instanceof Text) return node.data.length > 0
  if (!(node instanceof HTMLElement) || isBlock(node)) return false
  return node.tagName === 'BR' || [...node.childNodes].some(hasContent)
}

// A <br> with nothing after it in its block only keeps an empty line open; it is not a line of its own.
function trailing(br: Node, root: Node): boolean {
  for (let n: Node | null = br; n && n !== root && !isBlock(n); n = n.parentNode) {
    for (let s = n.nextSibling; s; s = s.nextSibling) if (hasContent(s)) return false
  }
  return true
}

// Where a line begins: a list item starts its first line with its marker; the lines
// after a break inside it, and every line elsewhere, are paragraphs.
type Block = { prefix: string | null; started: boolean; parent: Block | null }
function take(block: Block): string {
  if (block.prefix === null) return block.parent ? take(block.parent) : ''
  if (block.started) return ''
  block.started = true
  return block.prefix
}

function marker(li: HTMLElement): string {
  const list = li.parentElement
  if (list?.tagName !== 'OL') return '- '
  const start = Number(list.getAttribute('start')) || 1
  return `${start + [...list.children].filter((c) => c.tagName === 'LI').indexOf(li)}. `
}

function lines(root: HTMLElement): Line[] {
  const out: Line[] = []
  let open: Line | null = null
  const begin = (block: Block) => {
    open = { prefix: take(block), runs: [] }
    out.push(open)
    return open
  }
  const walk = (node: Node, style: Style, block: Block) => {
    if (node instanceof Text) {
      if (!node.data) return
      ;(open ?? begin(block)).runs.push({ ...style, text: node.data })
      return
    }
    if (!(node instanceof HTMLElement)) return
    if (node.tagName === 'BR') {
      if (trailing(node, root)) return
      if (!open) begin(block)
      open = null
      return
    }
    if (isBlock(node)) {
      open = null
      const inner: Block = { prefix: node.tagName === 'LI' ? marker(node) : null, started: false, parent: block }
      const before = out.length
      for (const child of node.childNodes) walk(child, style, inner)
      // An empty paragraph or list item is still a line.
      if (out.length === before && node.tagName !== 'UL' && node.tagName !== 'OL') begin(inner)
      open = null
      return
    }
    const inner = styleOf(node, style)
    for (const child of node.childNodes) walk(child, inner, block)
  }
  const top: Block = { prefix: '', started: false, parent: null }
  for (const child of root.childNodes) walk(child, PLAIN, top)
  return out
}

const sameStyle = (a: Style, b: Style) => a.bold === b.bold && a.italic === b.italic && a.code === b.code && a.href === b.href

// A run as Markdown. What the subset cannot hold (a `*` inside bold, a backtick
// inside code, a `]` in a link's words) is written as plain text rather than as
// marks that would read back as something else.
function runMarkdown(run: Run): string {
  const { text } = run
  if (run.href) return text.trim() && !text.includes(']') ? `[${text}](${run.href})` : text
  if (run.code) return text && !text.includes('`') ? `\`${text}\`` : text
  if (!run.bold && !run.italic) return text
  // Spaces stay inside the marks, as the subset reads them, so text that was not
  // touched is written back exactly as it was.
  if (!text || text.includes('*')) return text
  const marks = run.bold && run.italic ? '***' : run.bold ? '**' : '*'
  return `${marks}${text}${marks}`
}

function lineMarkdown(line: Line): string {
  const runs: Run[] = []
  for (const run of line.runs) {
    // A link's words are plain in the subset, so a link is one run whatever is styled inside it.
    const next = run.href ? { ...PLAIN, href: run.href, text: run.text } : run
    const last = runs[runs.length - 1]
    if (last && sameStyle(last, next)) last.text += next.text
    else runs.push({ ...next })
  }
  return line.prefix + runs.map(runMarkdown).join('')
}

export function editedMarkdown(root: HTMLElement): string {
  const out = lines(root)
  return out.length ? out.map(lineMarkdown).join('\n') : ''
}

// Only what the subset can store goes in: pasted and dropped content arrives as
// plain text (never as HTML, so nothing from elsewhere loads or links), and the
// formatting it has no mark for (underline, colours, alignment) is refused.
const REFUSED = new Set(['insertFromDrop', 'insertFromPasteAsQuotation', 'insertHTML', 'insertLink', 'insertHorizontalRule', 'insertFromYank'])

export function guardRichInput(box: HTMLElement): () => void {
  const beforeInput = (e: InputEvent) => {
    const kind = e.inputType
    if (REFUSED.has(kind) || (kind.startsWith('format') && kind !== 'formatBold' && kind !== 'formatItalic')) e.preventDefault()
  }
  const paste = (e: ClipboardEvent) => {
    e.preventDefault()
    const text = e.clipboardData?.getData('text/plain')
    if (text) document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'))
  }
  const drop = (e: DragEvent) => e.preventDefault()
  box.addEventListener('beforeinput', beforeInput)
  box.addEventListener('paste', paste)
  box.addEventListener('drop', drop)
  return () => {
    box.removeEventListener('beforeinput', beforeInput)
    box.removeEventListener('paste', paste)
    box.removeEventListener('drop', drop)
  }
}
