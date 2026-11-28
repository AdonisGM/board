import { describe, expect, it } from 'vitest'
import { intersects, rotatedBounds, union } from '../../src/geometry/bounds'
import { elementBounds } from '../../src/model/document'
import { loadBoard } from '../../src/format/validate'
import { showcase } from '../format/helpers'

describe('bounds', () => {
  it('grows a rotated box around its centre', () => {
    const r = rotatedBounds({ x: 0, y: 0, w: 100, h: 50 }, 90)
    expect(r.x).toBeCloseTo(25)
    expect(r.y).toBeCloseTo(-25)
    expect(r.w).toBeCloseTo(50)
    expect(r.h).toBeCloseTo(100)
  })

  it('unions and intersects', () => {
    expect(union([{ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: -5, w: 5, h: 5 }])).toEqual({ x: 0, y: -5, w: 25, h: 15 })
    expect(union([])).toBeNull()
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 5, h: 5 })).toBe(false)
    expect(intersects({ x: 0, y: 0, w: 10, h: 10 }, { x: 9, y: 9, w: 5, h: 5 })).toBe(true)
  })

  it('includes a section title band and an arrow route', () => {
    const result = loadBoard(showcase())
    if (!result.ok) throw new Error('showcase does not load')
    const { board } = result
    const section = board.elements['c-shapes']
    if (section.type !== 'container') throw new Error('expected a section')
    expect(elementBounds(board, section)).toEqual({ x: section.x, y: section.y - 28, w: section.w, h: section.h + 28 })
    const arrow = elementBounds(board, board.elements['a-flow'])!
    expect(arrow.w).toBeGreaterThan(0)
  })
})
