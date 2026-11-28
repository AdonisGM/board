import { describe, expect, it } from 'vitest'
import { zlibSync } from 'fflate'
import { pdfDocument, type Picture } from '../../src/format/pdf'

const picture = (w: number, h: number): Picture => ({
  width: 2,
  height: 1,
  pixels: zlibSync(new Uint8Array([255, 0, 0, 0, 0, 255])),
  units: { w, h },
  background: [0.08, 0.09, 0.09],
})

const text = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return { bytes: all, latin: Array.from(all, (b) => String.fromCharCode(b)).join('') }
}

describe('PDF export', () => {
  it('writes one page per picture with a correct index', () => {
    const { latin } = text(pdfDocument([picture(800, 600), picture(400, 900)], { paper: 'fit', title: 'Kế hoạch' }))
    expect(latin.startsWith('%PDF-1.4')).toBe(true)
    expect(latin).toContain('/Count 2')
    // Every index entry points at the start of its object.
    const offsets = [...latin.matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
    offsets.forEach((offset, i) => expect(latin.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true))
    const startxref = Number(/startxref\n(\d+)/.exec(latin)![1])
    expect(latin.slice(startxref).startsWith('xref')).toBe(true)
    // Fit: the page is the picture at 72 points to 96 board units, plus a margin.
    expect(latin).toContain('/MediaBox [0 0 648 498]')
    // The title in UTF-16, so Vietnamese survives.
    expect(latin).toContain('/Title <FEFF004B1EBF00200068006F1EA100630068>')
  })

  it('turns the paper to the picture and fits it inside the margins', () => {
    const { latin } = text(pdfDocument([picture(1600, 900), picture(300, 900)], { paper: 'a4', title: 't' }))
    const boxes = [...latin.matchAll(/\/MediaBox \[([^\]]+)\]/g)].map((m) => m[1])
    expect(boxes).toEqual(['0 0 841.89 595.28', '0 0 595.28 841.89'])
  })
})
