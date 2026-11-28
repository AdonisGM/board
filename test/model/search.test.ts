import { describe, expect, it } from 'vitest'
import { fold, search } from '../../src/model/search'
import { loadBoard } from '../../src/format/validate'
import { showcase } from '../format/helpers'

describe('fold', () => {
  it('drops Vietnamese diacritics and maps đ to d', () => {
    expect(fold('Đà Nẵng').folded).toBe('da nang')
    expect(fold('Tiếng Việt có dấu').folded).toBe('tieng viet co dau')
    expect(fold('ĐƯỜNG').folded).toBe('duong')
  })

  it('maps every folded character back to the original', () => {
    const { folded, map } = fold('Nẵng')
    expect(folded).toBe('nang')
    expect(map).toEqual([0, 1, 2, 3])
  })
})

describe('search', () => {
  const result = loadBoard(showcase())
  if (!result.ok) throw new Error('showcase does not load')
  const { board } = result

  it('finds text without diacritics and reports the original range', () => {
    const [hit] = search(board, 'da nang', 'p-overview')
    expect(hit.id).toBe('n-danang')
    expect(hit.text.slice(hit.start, hit.end)).toBe('Đà Nẵng')
  })

  it('puts the current page first', () => {
    const onSecond = search(board, 'section', 'p-second')
    expect(onSecond[0].pageId).toBe('p-second')
    const onFirst = search(board, 'section', 'p-overview')
    expect(onFirst[0].pageId).toBe('p-overview')
  })

  it('searches section titles, table cells, link titles and image alt text', () => {
    const ids = (q: string) => search(board, q, 'p-overview').map((r) => r.id)
    expect(ids('ideas & votes')).toContain('c-ideas')
    expect(ids('format spec')).toContain('tbl-plan')
    expect(ids('jump to the plan')).toContain('l-table')
    expect(ids('bar chart')).toContain('img-chart')
  })

  it('ignores Markdown syntax and empty queries', () => {
    expect(search(board, 'every element', 'p-overview').map((r) => r.id)).toContain('t-intro')
    expect(search(board, '   ', 'p-overview')).toEqual([])
  })
})
