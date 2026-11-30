import { parseMarkdown, type Inline } from '../format/markdown'

// Every piece of file text reaches the page through textContent, never innerHTML.

// `source`: for the text editor, which shows what it cannot draw as the Markdown it came from.
function inline(part: Inline, source = false): Node {
  if (source && part.raw) return document.createTextNode(part.raw)
  let node: HTMLElement | Text = document.createTextNode(part.text)
  if (part.code) {
    const code = document.createElement('code')
    code.append(node)
    node = code
  }
  if (part.italic) {
    const em = document.createElement('em')
    em.append(node)
    node = em
  }
  if (part.bold) {
    const strong = document.createElement('strong')
    strong.append(node)
    node = strong
  }
  if (part.href) {
    const a = document.createElement('a')
    a.dataset.href = part.href
    a.append(node)
    node = a
  }
  return node
}

export function renderMarkdown(text: string, target: HTMLElement, opts: { nowrap?: boolean; source?: boolean } = {}): void {
  const node = (part: Inline) => inline(part, opts.source)
  target.classList.add('md')
  let list: HTMLElement | null = null
  for (const block of parseMarkdown(text)) {
    if (block.kind === 'para') {
      list = null
      const p = document.createElement('p')
      if (opts.nowrap) p.className = 'md-nowrap'
      if (block.inlines.length === 0) p.classList.add('md-empty')
      p.append(...block.inlines.map(node))
      target.append(p)
      continue
    }
    const tag = block.kind === 'bullet' ? 'UL' : 'OL'
    if (!list || list.tagName !== tag) {
      list = document.createElement(tag === 'UL' ? 'ul' : 'ol')
      if (tag === 'OL' && block.n && block.n !== 1) list.setAttribute('start', String(block.n))
      target.append(list)
    }
    const li = document.createElement('li')
    li.append(...block.inlines.map(node))
    list.append(li)
  }
}
