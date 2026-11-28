import { describe, expect, it } from 'vitest'
import { boardFragmentIn, clipboardContent } from '../../src/edit/clipboard'
import { copyFragment } from '../../src/edit/ops'
import { importForeign } from '../../src/format/import'
import { claudeClipboard } from '../../src/format/import/claude'
import { loadBoard } from '../../src/format/validate'
import { showcase } from '../format/helpers'

const loaded = loadBoard(showcase())
if (!loaded.ok) throw new Error('showcase does not load')
const board = loaded.board
const ids = board.pages.flatMap((p) => p.order)
const fragment = copyFragment(board, ids)!

describe('copying to the clipboard', () => {
  const { text, html } = clipboardContent(fragment)

  it('gives other boards the elements whole', () => {
    expect(boardFragmentIn(html)).toEqual(fragment)
  })

  it('gives plain text the words', () => {
    expect(text).toContain('rounded')
    expect(text).toContain('Task\tOwner\tScore')
    expect(text).not.toContain('{')
  })

  it('gives the Claude whiteboard its own shape, which reads back as the same board', () => {
    const clip = claudeClipboard(html)!
    expect(clip.kind).toBe('whiteboard-elements')
    const out = clip.data as Record<string, unknown>[]
    const of = (id: string) => out.find((e) => e.id === id)!
    // The whiteboard's own conventions.
    expect(Object.keys(of('s-rect'))).not.toContain('parent')
    expect(out.find((e) => e.type === 'container')?.text).toBeTruthy()
    expect(out.filter((e) => e.type === 'arrow').every((e) => typeof e.head === 'string' && !('heads' in e))).toBe(true)
    expect(out.find((e) => e.type === 'shape' && e.note)).toBeTruthy()
    const html_ = out.find((e) => e.type === 'html')
    expect(typeof html_?.state === 'string' || html_?.state === undefined).toBe(true)

    // Read back by the importer, it loads cleanly with the same elements and words.
    const imported = importForeign(clip, 'Pasted')!
    const result = loadBoard(JSON.parse(JSON.stringify(imported.board)))
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    const back = Object.values(result.board.elements)
    const count = (els: { type: string }[]) => els.reduce<Record<string, number>>((n, e) => ({ ...n, [e.type]: (n[e.type] ?? 0) + 1 }), {})
    expect(count(back)).toEqual(count(fragment.elements))
    const words = (els: unknown[]) => els.map((e) => JSON.stringify([(e as { text?: string }).text, (e as { title?: string }).title, (e as { label?: string }).label])).sort()
    expect(words(back)).toEqual(words(fragment.elements))
    // Notes stay notes; stickers stay on what they were stuck to; arrows keep their ends.
    expect(back.filter((e) => e.type === 'shape' && e.kind === 'note').length).toBe(fragment.elements.filter((e) => e.type === 'shape' && e.kind === 'note').length)
    const stuck = (els: typeof back) => els.flatMap((e) => (e.type === 'sticker' && e.on ? [`${e.id}→${e.on}`] : [])).sort()
    expect(stuck(back)).toEqual(stuck(fragment.elements))
    expect(back.filter((e) => e.type === 'arrow' && typeof e.from === 'string').length).toBe(fragment.elements.filter((e) => e.type === 'arrow' && typeof e.from === 'string').length)
  })
})
