import { describe, expect, it } from 'vitest'
import { autoSide, routeArrow, sideAnchor } from '../../src/geometry/arrow-route'

const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {
  a: { x: 0, y: 0, w: 100, h: 60 },
  b: { x: 300, y: 200, w: 100, h: 60 },
}
const box = (id: string) => boxes[id] ?? null

const points = (d: string) => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])])

describe('arrow routing', () => {
  it('picks the side facing the other end', () => {
    expect(autoSide(boxes.a, { x: 500, y: 30 })).toBe('right')
    expect(autoSide(boxes.a, { x: 50, y: -300 })).toBe('top')
    expect(sideAnchor(boxes.a, 'bottom')).toEqual({ x: 50, y: 60 })
  })

  it('routes elbows with right angles only', () => {
    const route = routeArrow({ from: 'a', to: 'b', fromSide: 'right', toSide: 'top' }, box)!
    const pts = points(route.d)
    expect(pts[0]).toEqual([100, 30])
    expect(pts[pts.length - 1]).toEqual([350, 200])
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]
      const [x1, y1] = pts[i]
      expect(x0 === x1 || y0 === y1).toBe(true)
    }
    expect(route.endDir).toEqual({ x: 0, y: 1 })
  })

  it('turns halfway across the gap between sides that face each other', () => {
    const route = routeArrow({ from: 'a', to: 'b', fromSide: 'right', toSide: 'left' }, box)!
    expect(points(route.d)).toEqual([
      [100, 30],
      [200, 30],
      [200, 230],
      [300, 230],
    ])
    // The label sits in the middle of the upright part.
    expect(route.label).toEqual({ x: 200, y: 130 })
  })

  it('moves an end along its side by an offset', () => {
    const route = routeArrow({ from: 'a', to: 'b', fromSide: 'right', toSide: 'left' }, box, { from: -12, to: 24 })!
    expect(route.start).toEqual({ x: 100, y: 18 })
    expect(route.end).toEqual({ x: 300, y: 254 })
  })

  it('passes through every bend', () => {
    const route = routeArrow({ from: 'a', to: 'b', bends: [[200, 120]] }, box)!
    expect(points(route.d)).toContainEqual([200, 120])
  })

  it('draws straight lines between fixed points', () => {
    const route = routeArrow({ from: [0, 0], to: [100, 0], route: 'straight' }, box)!
    expect(route.d).toBe('M0 0 L100 0')
    expect(route.label).toEqual({ x: 50, y: 0 })
  })

  it('draws curves that start and end on the anchors', () => {
    const route = routeArrow({ from: 'a', to: 'b', route: 'curve', fromSide: 'right', toSide: 'left' }, box)!
    expect(route.d.startsWith('M100 30 C')).toBe(true)
    expect(route.d.endsWith('300 230')).toBe(true)
  })

  it('returns null when an end is missing', () => {
    expect(routeArrow({ from: 'a', to: 'gone' }, box)).toBeNull()
  })
})
