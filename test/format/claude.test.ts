import { describe, expect, it } from 'vitest'
import { claudeClipboard, importClaude, isClaudeBoard } from '../../src/format/import/claude'
import { importForeign } from '../../src/format/import'
import { loadBoard } from '../../src/format/validate'
import { readText, showcase } from './helpers'

function load(raw: unknown) {
  const result = loadBoard(JSON.parse(JSON.stringify(raw)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
  return result.board
}

describe('Claude whiteboard element JSON', () => {
  const source = JSON.parse(readText('test/format/fixtures/claude-board.json'))

  it('is recognised, and boards are not mistaken for it', () => {
    expect(isClaudeBoard(source)).toBe(true)
    expect(isClaudeBoard({ n1: { type: 'shape', x: 0, y: 0, w: 1, h: 1, kind: 'rect' } })).toBe(true)
    expect(isClaudeBoard(showcase())).toBe(false)
    expect(isClaudeBoard({ nodes: [], edges: [] })).toBe(false)
  })

  it('applies every mapping in the FORMAT.md appendix and loads clean', () => {
    const board = load(importClaude(source, 'fallback'))
    const el = board.elements
    expect(board.meta.title).toBe('Launch plan')
    // page → pages[].order
    expect(board.pages.map((p) => p.title)).toEqual(['Main', 'Later'])
    expect(board.pages[1].order).toEqual(['p2-text'])
    // children → parent; sections first
    expect(el.n1).toMatchObject({ parent: 'sec', kind: 'note' })
    expect(board.pages[0].order.indexOf('sec')).toBeLessThan(board.pages[0].order.indexOf('n1'))
    expect(el.s1).toMatchObject({ kind: 'hexagon', color: '#aabbcc' })
    // rows[r][c] → rows[r].cells[c]; span → spans
    expect(el.tbl).toMatchObject({ rows: { r1: { at: 0, cells: { c1: 'Task', c2: 'Owner' } } }, spans: [{ row: 'r2', col: 'c1', rows: 1, cols: 2 }] })
    // data URI → asset; a web image becomes a link card
    expect(el.img.type).toBe('image')
    expect(board.assets[(el.img as { src: string }).src]).toMatchObject({ mime: 'image/svg+xml' })
    expect(el.web).toMatchObject({ type: 'link', href: 'https://example.com/chart.png' })
    // state as a JSON string → the value
    expect(el.h1).toMatchObject({ state: { n: 3 } })
    // target → href "#id"
    expect(el.lk).toMatchObject({ href: '#tbl' })
    expect(el.st).toMatchObject({ on: 'n1' })
    expect(el.a1).toMatchObject({ from: 'n1', to: 's1', label: 'next', bends: [[240, 80]] })
    // An arrow from an element that does not exist is left out.
    expect(Object.keys(el)).not.toContain('orphan-arrow')
  })
})

describe('Claude whiteboard clipboard', () => {
  // The shape of what the whiteboard copies: an array of elements, sections without
  // children lists, text without a box, one-word arrow heads.
  const copied = {
    appifact: 1,
    kind: 'whiteboard-elements',
    data: [
      { type: 'container', id: 'e5', x: 0, y: 0, w: 600, h: 400, color: 'white', text: 'A. Event flow' },
      { type: 'text', id: 'e1', x: 0, y: -120, text: 'Integration map', size: 'title', color: 'ink' },
      { type: 'text', id: 'e3', x: 0, y: -60, text: 'Read in order: A, then B.', size: 'small', color: 'ink', wrap: 300 },
      { type: 'link', id: 'e4', x: 700, y: -120, href: 'https://claude.ai/artifact/abc', title: 'Another board', kind: 'whiteboard' },
      { type: 'shape', id: 'e7', kind: 'rounded', x: 24, y: 40, w: 200, h: 100, color: 'blue', size: 'small', text: '**Trigger**\nsync' },
      { type: 'shape', id: 'e8', kind: 'rounded', x: 300, y: 40, w: 200, h: 100, color: 'yellow', size: 'small', text: 'Event table' },
      { type: 'arrow', id: 'e10', from: 'e7', to: 'e8', fromSide: 'right', toSide: 'left', head: 'end', dash: false, color: 'ink', label: 'notify' },
      { type: 'arrow', id: 'e11', from: 'e8', to: 'e7', head: 'both', color: 'ink' },
    ],
  }
  const html = `<span data-appifact-object="${Buffer.from(JSON.stringify(copied)).toString('base64')}">A. Event flow</span>`

  it('finds the elements in the copied HTML', () => {
    expect(claudeClipboard(html)).toEqual(copied)
    expect(claudeClipboard('<b>plain</b>')).toBeNull()
    expect(claudeClipboard('<span data-appifact-object="not base64!"></span>')).toBeNull()
  })

  it('loads them as a board', () => {
    const imported = importForeign(copied, 'Pasted')
    expect(imported?.source).toBe('claude')
    const board = load(imported!.board)
    const byOld = (n: string) => Object.values(board.elements).find((e) => (e.type === 'text' || e.type === 'shape') && 'text' in e && e.text === n)!
    const section = Object.values(board.elements).find((e) => e.type === 'container')!
    expect(section.type === 'container' && section.title).toBe('A. Event flow')
    // Shapes inside the section belong to it; the heading above it does not.
    expect(byOld('**Trigger**\nsync').parent).toBe(section.id)
    expect(byOld('Event table').parent).toBe(section.id)
    expect(byOld('Integration map').parent).toBeUndefined()
    // Text gets a box from its words: a title line is wide and tall, wrapped text is as wide as its wrap.
    const title = byOld('Integration map')
    expect(title.w).toBeGreaterThan(200)
    expect(title.h).toBeGreaterThanOrEqual(48)
    expect(byOld('Read in order: A, then B.').w).toBe(300)
    const arrows = Object.values(board.elements).filter((e) => e.type === 'arrow')
    expect(arrows.map((a) => a.type === 'arrow' && a.heads)).toEqual([undefined, ['arrow', 'arrow']])
    expect(arrows[0].type === 'arrow' && arrows[0].label).toBe('notify')
    // A link card without a size gets the Link tool's.
    const card = Object.values(board.elements).find((e) => e.type === 'link')!
    expect([card.w, card.h]).toEqual([288, 72])
  })
})
