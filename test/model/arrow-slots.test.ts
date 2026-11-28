import { describe, expect, it } from 'vitest'
import { loadBoard } from '../../src/format/validate'
import type { ArrowElement } from '../../src/format/types'
import { boardChanged, routeOnBoard } from '../../src/model/arrow-slots'

// Three boxes on the left, one tall box on the right, as in a gateway diagram.
function board(extra: Record<string, unknown> = {}) {
  const box = (id: string, x: number, y: number, h = 104) => ({ id, type: 'shape', kind: 'rounded', x, y, w: 400, h })
  const arrow = (id: string, from: string, to: string) => ({ id, type: 'arrow', from, to, fromSide: from === 'gw' ? 'left' : 'right', toSide: to === 'gw' ? 'left' : 'right' })
  const elements: Record<string, unknown> = {
    top: box('top', 0, 0),
    mid: box('mid', 0, 140),
    low: box('low', 0, 280),
    gw: box('gw', 536, 0, 384),
    // Listed out of order on purpose: slots follow where the other ends are.
    a2: arrow('a2', 'gw', 'mid'),
    a3: arrow('a3', 'gw', 'low'),
    a1: arrow('a1', 'top', 'gw'),
    ...extra,
  }
  const result = loadBoard({ format: 'board', version: 1, meta: { title: 't', created: '2026-11-28T00:00:00.000Z', updated: '2026-11-28T00:00:00.000Z' }, pages: [{ id: 'p', title: 'P', order: Object.keys(elements) }], elements })
  if (!result.ok) throw new Error('board does not load')
  return result.board
}

describe('arrows sharing a side', () => {
  it('spread out 24 apart around the middle, in the order of their other ends', () => {
    const b = board()
    const at = (id: string) => routeOnBoard(b, b.elements[id] as ArrowElement)!
    // The gateway's left side is at x 536; its middle is at y 192.
    expect(at('a1').end).toEqual({ x: 536, y: 168 })
    expect(at('a2').start).toEqual({ x: 536, y: 192 })
    expect(at('a3').start).toEqual({ x: 536, y: 216 })
    // The other ends keep the middle of their own sides.
    expect(at('a1').start).toEqual({ x: 400, y: 52 })
    // The middle box lines up with the gateway's middle, so its arrow is straight.
    expect(at('a2').points).toHaveLength(2)
  })

  it('squeeze onto a short side', () => {
    const many = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`x${i}`, { id: `x${i}`, type: 'arrow', from: [800, i * 10], to: 'top', toSide: 'right' }]),
    )
    const b = board(many)
    const ends = Object.keys(many).map((id) => routeOnBoard(b, b.elements[id] as ArrowElement)!.end.y)
    // Nine arrows on a side 104 high: they stay 12 clear of each corner.
    expect(Math.min(...ends)).toBeGreaterThanOrEqual(12)
    expect(Math.max(...ends)).toBeLessThanOrEqual(92)
  })

  it('follow a change once the board says it changed', () => {
    const b = board()
    const a3 = b.elements.a3 as ArrowElement
    expect(routeOnBoard(b, a3)!.start.y).toBe(216)
    delete b.elements.a1
    boardChanged()
    // Two left: 24 apart around the middle.
    expect(routeOnBoard(b, a3)!.start.y).toBe(204)
  })
})
