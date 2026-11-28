import { describe, expect, it } from 'vitest'
import { strokePieces } from '../../src/geometry/stroke'
import { shapePath } from '../../src/geometry/shapes'
import { SHAPE_KINDS } from '../../src/format/schema'

describe('strokes and shapes', () => {
  it('smooths three or more points into one path', () => {
    const [piece] = strokePieces([0, 0, 10, 10, 20, 0], 2)
    expect(piece.d).toBe('M0 0Q10 10 15 5L20 0')
  })

  it('splits a pressure stroke into pieces of varying width', () => {
    const pieces = strokePieces([0, 0, 10, 10, 20, 0, 30, 10], 4, [0, 0.5, 1, 0.5])
    expect(pieces).toHaveLength(3)
    expect(pieces[1].width).toBeGreaterThan(pieces[0].width)
  })

  it('draws a two-point stroke as a line', () => {
    expect(strokePieces([0, 0, 5, 5], 2)).toEqual([{ d: 'M0 0L5 5', width: 2 }])
  })

  it('has an outline for every shape kind', () => {
    for (const kind of SHAPE_KINDS) {
      const { outline } = shapePath(kind, 144, 96)
      expect(outline, kind).toMatch(/^M[\d.]/)
      expect(outline, kind).not.toContain('NaN')
    }
  })
})
