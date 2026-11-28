import { describe, expect, it } from 'vitest'
import { importClaude, isClaudeBoard } from '../../src/format/import/claude'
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
