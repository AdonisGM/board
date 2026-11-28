import { zlibSync } from 'fflate'
import { pdfDocument, type Paper, type Picture } from '../format/pdf'
import { rasterize, type ExportOptions } from './export-svg'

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

async function picture(opts: ExportOptions, scale: number): Promise<Picture | null> {
  const drawn = await rasterize({ ...opts, background: true }, scale, MAX_PIXELS)
  if (!drawn) return null
  const { canvas } = drawn
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
  const rgb = new Uint8Array(canvas.width * canvas.height * 3)
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i]
    rgb[j + 1] = rgba[i + 1]
    rgb[j + 2] = rgba[i + 2]
  }
  return { width: canvas.width, height: canvas.height, pixels: zlibSync(rgb, { level: 6 }), units: { w: drawn.width, h: drawn.height }, background: rgbOf(drawn.background) }
}

export async function exportPdf(pages: ExportOptions[], options: { scale: number; paper: Paper; title: string }): Promise<Blob | null> {
  const pictures: Picture[] = []
  for (const opts of pages) {
    const p = await picture(opts, options.scale)
    if (p) pictures.push(p)
  }
  return pictures.length ? new Blob(pdfDocument(pictures, options) as BlobPart[], { type: 'application/pdf' }) : null
}

