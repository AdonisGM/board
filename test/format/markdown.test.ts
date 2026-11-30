import { describe, expect, it } from 'vitest'
import { parseInline, parseMarkdown, plainText } from '../../src/format/markdown'

describe('markdown subset', () => {
  it('parses every inline style', () => {
    expect(parseInline('a **b** *c* ***d*** `e` [f](https://x.dev)')).toEqual([
      { text: 'a ' },
      { text: 'b', bold: true },
      { text: ' ' },
      { text: 'c', italic: true },
      { text: ' ' },
      { text: 'd', bold: true, italic: true },
      { text: ' ' },
      { text: 'e', code: true },
      { text: ' ' },
      { text: 'f', href: 'https://x.dev' },
    ])
  })

  // Unsafe ones keep their source (`raw`), so editing the text around them does not lose it.
  it('keeps internal links and drops unsafe ones to plain text', () => {
    expect(parseInline('[go](#tbl-plan)')).toEqual([{ text: 'go', href: '#tbl-plan' }])
    expect(parseInline('[x](javascript:alert(1))')).toEqual([{ text: 'x', raw: '[x](javascript:alert(1))' }])
    expect(parseInline('[y](data:text/html,hi)')).toEqual([{ text: 'y', raw: '[y](data:text/html,hi)' }])
  })

  it('accepts balanced parentheses in a URL', () => {
    expect(parseInline('[w](https://en.wikipedia.org/wiki/Board_(game))')).toEqual([
      { text: 'w', href: 'https://en.wikipedia.org/wiki/Board_(game)' },
    ])
  })

  it('leaves code untouched and never produces HTML', () => {
    expect(parseInline('`**not bold**`')).toEqual([{ text: '**not bold**', code: true }])
    expect(plainText('<img src=x onerror=1>')).toBe('<img src=x onerror=1>')
  })

  it('splits lines into paragraphs and list items', () => {
    const blocks = parseMarkdown('Intro\n- one\n- two\n3. three\n')
    expect(blocks.map((b) => b.kind)).toEqual(['para', 'bullet', 'bullet', 'number', 'para'])
    expect(blocks[3].n).toBe(3)
    expect(plainText('**A** and *b*\n- c')).toBe('A and b c')
  })
})
