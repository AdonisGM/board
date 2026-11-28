import { zlib } from 'fflate'
import { pdfDocument, type Paper, type Picture } from '../format/pdf'
import { rasterize, type ExportOptions } from './export-svg'
import { part, slicer } from './pause'

// PDF export: each exported page of the board becomes a page of the document,
// drawn as a sharp picture on the theme's background (format/pdf.ts writes it).

export type { Paper }

// A page's picture stays under this many pixels, so memory holds even for big boards.
const MAX_PIXELS = 36_000_000

function rgbOf(color: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255) as [number, number, number]
  const rgb = /rgba?\(([^)]+)\)/.exec(color)
  if (rgb) return rgb[1].split(/[\s,/]+/).slice(0, 3).map((v) => Number(v) / 255) as [number, number, number]
  return [1, 1, 1]
}

// Compressed in a worker: for a big page this is seconds of work the page need not wait on.
const compress = (data: Uint8Array) =>
  new Promise<Uint8Array>((resolve, reject) => zlib(data, { level: 6 }, (error, out) => (error ? reject(error) : resolve(out))))

async function picture(opts: ExportOptions, scale: number): Promise<Picture | null> {
  const drawn = await rasterize({ ...opts, background: true, progress: part(opts.progress, 0, 0.6) }, scale, MAX_PIXELS)
  if (!drawn) return null
  const { canvas } = drawn
  const { width, height } = canvas
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const rgb = new Uint8Array(width * height * 3)
  const breathe = slicer(opts.signal)
  for (let y = 0; y < height; y++) {
    for (let i = y * width * 4, j = y * width * 3, end = i + width * 4; i < end; i += 4, j += 3) {
      rgb[j] = rgba[i]
      rgb[j + 1] = rgba[i + 1]
      rgb[j + 2] = rgba[i + 2]
    }
    if (y % 64 === 63) {
      opts.progress?.(0.6 + (0.1 * y) / height)
      await breathe()
    }
  }
  opts.progress?.(0.7)
  const pixels = await compress(rgb)
  opts.signal?.throwIfAborted()
  opts.progress?.(1)
  return { width, height, pixels, units: { w: drawn.width, h: drawn.height }, background: rgbOf(drawn.background) }
}

// One picture per page; the progress is shared out evenly between them.
export async function exportPdf(pages: ExportOptions[], options: { scale: number; paper: Paper; title: string }): Promise<Blob | null> {
  const pictures: Picture[] = []
  for (const [i, opts] of pages.entries()) {
    const p = await picture({ ...opts, progress: part(opts.progress, i / pages.length, (i + 1) / pages.length) }, options.scale)
    if (p) pictures.push(p)
  }
  return pictures.length ? new Blob(pdfDocument(pictures, options) as BlobPart[], { type: 'application/pdf' }) : null
}

