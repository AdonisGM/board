// A PDF document written by hand: a catalogue, a page tree, and for each page a
// picture on a background. That is all the board's export needs, so no library.

export type Paper = 'fit' | 'a4' | 'letter'

const PAPER: Record<Exclude<Paper, 'fit'>, [number, number]> = { a4: [595.28, 841.89], letter: [612, 792] }
// Board units are CSS pixels, 96 to the inch; PDF counts 72 points to the inch.
const POINTS_PER_UNIT = 0.75
const MARGIN = { fit: 24, paper: 36 }
// Readers refuse pages over 200 inches a side.
const MAX_SIDE = 14_400

export type Picture = { width: number; height: number; pixels: Uint8Array; units: { w: number; h: number }; background: [number, number, number] }

// A text string in a PDF: UTF-16 with a byte order mark, written in hex.
function pdfText(s: string): string {
  let hex = 'FEFF'
  for (let i = 0; i < s.length; i++) hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase()
  return `<${hex}>`
}

const num = (n: number) => String(Math.round(n * 100) / 100)

// The document's bytes, in pieces: one page for each picture, `units` big in board units.
export function pdfDocument(pictures: Picture[], options: { paper: Paper; title: string }): Uint8Array[] {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const write = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === 'string' ? enc.encode(chunk) : chunk
    parts.push(bytes)
    length += bytes.length
  }
  const object = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length
    write(`${id} 0 obj\n${body}\n`)
    if (stream) {
      write('stream\n')
      write(stream)
      write('\nendstream\n')
    }
    write('endobj\n')
  }

  // 1 catalogue, 2 page tree, 3 document info; then page, contents and image for each page.
  const pageId = (i: number) => 4 + i * 3
  write('%PDF-1.4\n%âãÏÓ\n')
  object(1, '<< /Type /Catalog /Pages 2 0 R >>')
  object(2, `<< /Type /Pages /Kids [${pictures.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] /Count ${pictures.length} >>`)
  object(3, `<< /Title ${pdfText(options.title)} /Producer ${pdfText('AdonisGM | Board')} /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`)

  pictures.forEach((pic, i) => {
    let w = pic.units.w * POINTS_PER_UNIT
    let h = pic.units.h * POINTS_PER_UNIT
    let pageW: number
    let pageH: number
    if (options.paper === 'fit') {
      const shrink = Math.min(1, (MAX_SIDE - 2 * MARGIN.fit) / w, (MAX_SIDE - 2 * MARGIN.fit) / h)
      w *= shrink
      h *= shrink
      pageW = w + 2 * MARGIN.fit
      pageH = h + 2 * MARGIN.fit
    } else {
      // The paper turns to match the picture, which is fitted inside the margins.
      const [a, b] = PAPER[options.paper]
      ;[pageW, pageH] = w > h ? [b, a] : [a, b]
      const k = Math.min((pageW - 2 * MARGIN.paper) / w, (pageH - 2 * MARGIN.paper) / h)
      w *= k
      h *= k
    }
    const x = (pageW - w) / 2
    const y = (pageH - h) / 2
    const [r, g, b] = pic.background
    const content = enc.encode(`${num(r)} ${num(g)} ${num(b)} rg 0 0 ${num(pageW)} ${num(pageH)} re f\nq ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(y)} cm /Im0 Do Q\n`)
    const id = pageId(i)
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pageW)} ${num(pageH)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`)
    object(id + 1, `<< /Length ${content.length} >>`, content)
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${pic.width} /Height ${pic.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${pic.pixels.length} >>`, pic.pixels)
  })

  const count = pageId(pictures.length)
  const xref = length
  write(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let id = 1; id < count; id++) write(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`)
  write(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return parts
}
