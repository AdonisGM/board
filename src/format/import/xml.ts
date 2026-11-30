// A small XML reader for the importers, which must run without a browser.
// Elements, attributes, text and CDATA; comments, processing instructions and
// DOCTYPEs are skipped. Entities beyond the five predefined ones and character
// references are left as written, so nothing is ever fetched or expanded.

export type XmlElement = {
  // The local name, without its prefix: files name the same namespace with different prefixes.
  name: string
  // Attributes by local name; namespace declarations (xmlns, xmlns:x) keep their full name.
  attrs: Record<string, string>
  children: XmlElement[]
  // The element's own text and CDATA, in order, without that of its children.
  text: string
}

const PREDEFINED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

function decode(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[A-Za-z]+);/g, (whole, ref: string) => {
    if (ref[0] !== '#') return PREDEFINED[ref] ?? whole
    const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

const local = (name: string) => name.slice(name.indexOf(':') + 1)

const TAG = /<([^\s/>]+)/y
const ATTR = /\s*([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y
const TAG_END = /\s*(\/?)>/y

// The root element, or null when the text is not well-formed XML.
export function parseXml(text: string): XmlElement | null {
  const document: XmlElement = { name: '', attrs: {}, children: [], text: '' }
  const stack: { el: XmlElement; tag: string }[] = [{ el: document, tag: '' }]
  const n = text.length
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  while (i < n) {
    const top = stack[stack.length - 1].el
    const lt = text.indexOf('<', i)
    if (lt < 0) {
      top.text += decode(text.slice(i))
      break
    }
    if (lt > i) top.text += decode(text.slice(i, lt))
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4)
      if (end < 0) return null
      i = end + 3
    } else if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9)
      if (end < 0) return null
      top.text += text.slice(lt + 9, end)
      i = end + 3
    } else if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt + 2)
      if (end < 0) return null
      i = end + 2
    } else if (text.startsWith('<!', lt)) {
      // A DOCTYPE, whose internal subset in [...] may hold '>'.
      let j = lt + 2
      let depth = 0
      for (; j < n; j++) {
        const c = text[j]
        if (c === '[') depth++
        else if (c === ']') depth--
        else if (c === '>' && depth <= 0) break
      }
      if (j >= n) return null
      i = j + 1
    } else if (text[lt + 1] === '/') {
      const end = text.indexOf('>', lt)
      if (end < 0) return null
      const open = stack.pop()
      if (stack.length === 0 || open?.tag !== text.slice(lt + 2, end).trim()) return null
      i = end + 1
    } else {
      TAG.lastIndex = lt
      const tag = TAG.exec(text)
      if (!tag) return null
      const el: XmlElement = { name: local(tag[1]), attrs: {}, children: [], text: '' }
      let at = TAG.lastIndex
      for (;;) {
        ATTR.lastIndex = at
        const attr = ATTR.exec(text)
        if (!attr) break
        const name = attr[1]
        el.attrs[name === 'xmlns' || name.startsWith('xmlns:') ? name : local(name)] = decode(attr[2] ?? attr[3])
        at = ATTR.lastIndex
      }
      TAG_END.lastIndex = at
      const end = TAG_END.exec(text)
      if (!end) return null
      top.children.push(el)
      if (!end[1]) stack.push({ el, tag: tag[1] })
      i = TAG_END.lastIndex
    }
  }
  if (stack.length !== 1 || document.children.length !== 1) return null
  return document.children[0]
}

export const child = (el: XmlElement, name: string): XmlElement | undefined => el.children.find((c) => c.name === name)

// Every element below this one, depth first, in document order.
export function* descendants(el: XmlElement): Generator<{ el: XmlElement; parent: XmlElement }> {
  for (const c of el.children) {
    yield { el: c, parent: el }
    yield* descendants(c)
  }
}
