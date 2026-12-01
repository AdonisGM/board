import { describe, expect, it } from 'vitest'
import { exportCanvas, importCanvas, isJsonCanvas } from '../../src/format/canvas'
import { BPMN_EMBED_HTML, LATEX_EMBED_HTML, bpmnOf, embedKind, latexOf } from '../../src/format/embed-kinds'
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

  it('exports a formula as Markdown math, and other embeds as a mark', () => {
    const board = load(showcase())
    const page = board.pages[0]
    const at = '2026-01-01T00:00:00.000Z'
    const embed = (id: string, html: string, state: unknown) => {
      board.elements[id] = { id, type: 'html', x: 0, y: 0, w: 160, h: 56, html, state, createdAt: at, updatedAt: at }
      page.order.push(id)
    }
    embed('h-euler', LATEX_EMBED_HTML, { latex: String.raw`e^{i\pi} + 1 = 0` })
    embed('h-page', '<p>hi</p>', null)
    const { canvas } = exportCanvas(board, page.id, new Set(['h-euler', 'h-page']))
    expect(canvas.nodes!.map((n) => [n.id, n.text])).toEqual([
      ['h-euler', String.raw`$$
e^{i\pi} + 1 = 0
$$`],
      ['h-page', '‹HTML›'],
    ])
  })
})

describe('embed kinds', () => {
  const at = '2026-01-01T00:00:00.000Z'
  const el = (html: string, state: unknown = null) => ({ id: 'h', type: 'html' as const, x: 0, y: 0, w: 1, h: 1, html, state, createdAt: at, updatedAt: at })
  it('are told by the mark in the page, whatever its quotes or case', () => {
    expect(embedKind(el(LATEX_EMBED_HTML))).toBe('latex')
    expect(embedKind(el(BPMN_EMBED_HTML))).toBe('bpmn')
    expect(embedKind(el("<META name='board-embed' content='LaTeX'>"))).toBe('latex')
    expect(embedKind(el('<meta name="board-embed" content="video">'))).toBeNull()
    expect(embedKind(el('<p>latex</p>'))).toBeNull()
  })
  it('read their content from the state, and nothing from a state of another shape', () => {
    expect(latexOf(el(LATEX_EMBED_HTML, { latex: 'x^2' }))).toBe('x^2')
    expect(latexOf(el(LATEX_EMBED_HTML, { latex: 2 }))).toBe('')
    expect(latexOf(el(LATEX_EMBED_HTML, 'x^2'))).toBe('')
    expect(bpmnOf(el(BPMN_EMBED_HTML, null))).toBe('')
  })
})
