import { describe, expect, it } from 'vitest'
import { loadBoard, parseBoard } from '../../src/format/validate'
import { readText, showcase } from './helpers'

const codes = (result: ReturnType<typeof loadBoard>) => result.issues.map((i) => i.code)

describe('loadBoard', () => {
  it('loads the showcase with no issues at all', () => {
    const result = parseBoard(readText('examples/showcase.board'))
    expect(result.issues).toEqual([])
    expect(result.ok).toBe(true)
  })

  it('rejects text that is not JSON or not a board', () => {
    expect(parseBoard('{nope').issues[0].code).toBe('not-json')
    expect(loadBoard([]).ok).toBe(false)
    expect(codes(loadBoard({ format: 'other', version: 1 }))).toEqual(['not-board'])
  })

  it('rejects a broken envelope', () => {
    const doc = showcase()
    doc.pages = []
    const result = loadBoard(doc)
    expect(result.ok).toBe(false)
    expect(codes(result)).toEqual(['invalid-file'])
  })

  it('drops one bad element and keeps the rest', () => {
    const doc = showcase()
    doc.elements['s-rect'].kind = 'star'
    const result = loadBoard(doc)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.dropped).toContain('s-rect')
    expect(result.board.elements['s-rect']).toBeUndefined()
    expect(result.board.pages[0].order).not.toContain('s-rect')
    // The arrow from s-rect has lost an end, so it goes too.
    expect(result.dropped).toContain('a-flow')
    expect(codes(result)).toEqual(expect.arrayContaining(['invalid-element', 'missing-endpoint']))
  })

  it('keeps unknown fields and only warns', () => {
    const doc = showcase()
    doc.elements['t-title'].glow = true
    doc.extra = 1
    const result = loadBoard(doc)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect((result.board.elements['t-title'] as Record<string, unknown>).glow).toBe(true)
    expect(result.issues.filter((i) => i.code === 'unknown-field').map((i) => i.path)).toEqual(['/extra', '/elements/t-title/glow'])
  })

  it('repairs page membership', () => {
    const doc = showcase()
    doc.pages[0].order = doc.pages[0].order.filter((id: string) => id !== 't-title')
    doc.pages[1].order.push('s-rect', 'ghost')
    const result = loadBoard(doc)
    if (!result.ok) throw new Error('expected ok')
    expect(codes(result)).toEqual(['duplicate-in-order', 'missing-in-elements', 'orphan-element'])
    expect(result.board.pages[0].order).toContain('t-title')
    expect(result.board.pages[1].order).not.toContain('s-rect')
  })

  it('repairs references it can and drops what it cannot', () => {
    const doc = showcase()
    doc.elements['s-rect'].parent = 'missing'
    doc.elements['sk-thumb'].on = 'missing'
    doc.elements['img-chart'].src = 'missing'
    doc.elements['l-table'].href = '#missing'
    doc.elements['s-person'].href = 'javascript:alert(1)'
    doc.elements['l-portfolio'].href = 'javascript:alert(1)'
    doc.elements['st-underline'].pressure = [0.5]
    doc.elements['tbl-plan'].heat.id = 'missing'
    doc.comments['cm-hex'].at = { element: 'missing' }
    const result = loadBoard(doc)
    if (!result.ok) throw new Error('expected ok')
    const { elements } = result.board
    expect(elements['s-rect'].parent).toBeUndefined()
    expect(elements['sk-thumb'].type === 'sticker' && elements['sk-thumb'].on).toBeUndefined()
    expect(elements['s-person'].href).toBeUndefined()
    expect(elements['l-portfolio']).toBeUndefined()
    expect(result.board.comments['cm-hex']).toBeUndefined()
    expect(codes(result).sort()).toEqual(
      [
        'bad-parent',
        'missing-sticker-target',
        'missing-asset',
        'missing-link-target',
        'unsafe-href',
        'unsafe-href',
        'bad-stroke',
        'bad-table-ref',
        'missing-comment-target',
      ].sort(),
    )
  })

  it('leaves no reference to an element dropped later in the same pass', () => {
    const doc = showcase()
    doc.elements['st-underline'].points.push(1)
    doc.elements['l-portfolio'].href = 'javascript:alert(1)'
    // Listed first, so they are visited before the elements they point to are dropped.
    doc.elements = {
      'a-first': { id: 'a-first', type: 'arrow', from: 't-title', to: 'st-underline' },
      'sk-first': { id: 'sk-first', type: 'sticker', x: 0, y: 0, w: 28, h: 28, emoji: '😀', on: 'l-portfolio' },
      ...doc.elements,
    }
    doc.pages[0].order.push('a-first', 'sk-first')
    const result = loadBoard(doc)
    if (!result.ok) throw new Error('expected ok')
    const { elements } = result.board
    expect(result.dropped).toEqual(expect.arrayContaining(['st-underline', 'l-portfolio', 'a-first']))
    expect(elements['sk-first'].type === 'sticker' && elements['sk-first'].on).toBeUndefined()
    for (const el of Object.values(elements)) {
      if (el.type === 'arrow') for (const end of [el.from, el.to]) if (typeof end === 'string') expect(elements[end]).toBeDefined()
      if (el.type === 'sticker' && el.on) expect(elements[el.on]).toBeDefined()
      if (el.parent) expect(elements[el.parent]).toBeDefined()
    }
  })

  it('breaks parent cycles and lifts children above their section', () => {
    const doc = showcase()
    doc.elements['c-later'].parent = 'c-nested'
    const order: string[] = doc.pages[1].order
    order.splice(order.indexOf('n-later'), 1)
    order.unshift('n-later')
    const result = loadBoard(doc)
    if (!result.ok) throw new Error('expected ok')
    expect(result.issues.find((i) => i.code === 'bad-parent')?.detail).toBe('cycle')
    expect(codes(result)).toContain('child-below-parent')
    const { elements } = result.board
    const fixed = result.board.pages[1].order
    for (const id of fixed) {
      const seen = new Set<string>()
      for (let p = elements[id].parent; p; p = elements[p].parent) {
        expect(seen.has(p)).toBe(false)
        seen.add(p)
      }
      const parent = elements[id].parent
      if (parent) expect(fixed.indexOf(id)).toBeGreaterThan(fixed.indexOf(parent))
    }
  })

  it('needs exactly one source per asset', () => {
    const doc = showcase()
    const [id] = Object.keys(doc.assets)
    doc.assets[id].path = 'assets/chart.svg'
    const result = loadBoard(doc)
    expect(codes(result)).toEqual(['invalid-asset', 'missing-asset'])
  })

  it('fixes an id that does not match its key', () => {
    const doc = showcase()
    doc.elements['t-title'].id = 'other'
    const result = loadBoard(doc)
    if (!result.ok) throw new Error('expected ok')
    expect(codes(result)).toEqual(['id-mismatch'])
    expect(result.board.elements['t-title'].id).toBe('t-title')
  })
})
