import { describe, expect, it } from 'vitest'
import { exportCanvas, importCanvas, isJsonCanvas } from '../../src/format/canvas'
import { loadBoard } from '../../src/format/validate'
import { readText, showcase } from './helpers'

// The loader is the oracle: an imported board must load with nothing repaired or dropped.
function load(raw: unknown) {
  const result = loadBoard(JSON.parse(JSON.stringify(raw)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
  return result.board
}

describe('JSON Canvas', () => {
  const sample = JSON.parse(readText('test/format/fixtures/sample.canvas'))

  it('is told apart from boards and other files', () => {
    expect(isJsonCanvas(sample)).toBe(true)
    expect(isJsonCanvas(showcase())).toBe(false)
    expect(isJsonCanvas({ type: 'excalidraw', elements: [] })).toBe(false)
  })

  it('imports cards, groups, links and edges into a clean board', () => {
    const board = load(importCanvas(sample, 'Sample'))
    const els = Object.values(board.elements)
    expect(els.filter((e) => e.type === 'container')).toHaveLength(1)
    const plan = els.find((e) => e.type === 'shape' && e.text?.includes('Plan'))
    expect(plan).toMatchObject({ kind: 'rounded', color: 'yellow', parent: 'g1' })
    expect(els.find((e) => e.type === 'link')).toMatchObject({ href: 'https://jsoncanvas.org', title: 'jsoncanvas.org' })
    expect(els.find((e) => e.type === 'shape' && e.text?.includes('diagram.png'))).toBeTruthy()
    const arrows = els.filter((e) => e.type === 'arrow')
    // The edge from a missing node is left out.
    expect(arrows).toHaveLength(2)
    expect(arrows.find((a) => a.label === 'then')).toMatchObject({ fromSide: 'right', toSide: 'left', route: 'curve' })
    expect(arrows.find((a) => a.color === 'terracotta')).toMatchObject({ heads: ['arrow', 'none'] })
    // Ids are made valid and stay unique.
    expect(Object.keys(board.elements).every((id) => /^[A-Za-z0-9_-]+$/.test(id))).toBe(true)
    // Groups are drawn under what they hold.
    const order = board.pages[0].order
    expect(order.indexOf('g1')).toBeLessThan(order.indexOf('n-2'))
  })

  it('exports a page and reads it back', () => {
    const board = load(showcase())
    const { canvas, skipped } = exportCanvas(board, 'p-overview')
    expect(canvas.nodes!.length).toBeGreaterThan(20)
    expect(canvas.edges!.length).toBeGreaterThan(0)
    // Pen strokes and arrows with a loose end have no place in JSON Canvas.
    expect(skipped).toBeGreaterThan(0)
    const back = load(importCanvas(canvas, 'Round trip'))
    expect(Object.values(back.elements).filter((e) => e.type === 'arrow')).toHaveLength(canvas.edges!.length)
  })

  it('exports only the given elements', () => {
    const board = load(showcase())
    const { canvas } = exportCanvas(board, 'p-overview', new Set(['s-rect', 's-rounded', 'a-flow']))
    expect(canvas.nodes!.map((n) => n.id).sort()).toEqual(['s-rect', 's-rounded'])
    expect(canvas.edges).toHaveLength(1)
  })
})
