import { describe, expect, it } from 'vitest'
import { SHAPE_KINDS, ELEMENT_TYPES } from '../../src/format/schema'
import { TEXT_SIZES } from '../../src/format/colors'
import { loadBoard } from '../../src/format/validate'
import type { Element } from '../../src/format/types'
import { showcase } from './helpers'

// The sample is the fixture the viewer will be built against, so it must keep
// exercising every part of the format.
describe('showcase covers the format', () => {
  const result = loadBoard(showcase())
  if (!result.ok) throw new Error('showcase does not load')
  const { board } = result
  const all = Object.values(board.elements)
  const of = <T extends Element['type']>(type: T) => all.filter((e): e is Extract<Element, { type: T }> => e.type === type)
  const texts = of('text')
  const arrows = of('arrow')

  it('has every element type, shape kind, size and alignment', () => {
    expect(new Set(all.map((e) => e.type))).toEqual(new Set(ELEMENT_TYPES))
    expect(new Set(of('shape').map((s) => s.kind))).toEqual(new Set(SHAPE_KINDS))
    expect(new Set(texts.map((t) => t.size).filter(Boolean))).toEqual(new Set(Object.keys(TEXT_SIZES)))
    const aligns = new Set([...texts, ...of('shape')].map((e) => e.textAlign).filter(Boolean))
    expect(aligns).toEqual(new Set(['left', 'center', 'right']))
  })

  it('uses the whole markdown subset and a placeholder', () => {
    const md = texts.map((t) => t.text).join('\n')
    for (const pattern of [/\*\*\*\w/, /[^*]\*\*\w/, /[^*]\*\w/, /`[^`]+`/, /\[[^\]]+\]\([^)]+\)/, /^- /m, /^1\. /m, /\n/]) {
      expect(md).toMatch(pattern)
    }
    expect(texts.some((t) => t.text === '' && t.placeholder)).toBe(true)
  })

  it('covers sections, arrows and strokes', () => {
    expect(all.some((e) => e.parent && board.elements[e.parent]?.parent)).toBe(true)
    expect(arrows.some((a) => Array.isArray(a.from) && Array.isArray(a.to))).toBe(true)
    expect(new Set(arrows.flatMap((a) => [a.fromSide, a.toSide]).filter(Boolean))).toEqual(
      new Set(['top', 'right', 'bottom', 'left', 'auto']),
    )
    expect(new Set(arrows.map((a) => a.route ?? 'elbow'))).toEqual(new Set(['elbow', 'straight', 'curve']))
    expect(new Set(arrows.flatMap((a) => a.heads ?? []))).toEqual(new Set(['none', 'arrow', 'circle']))
    expect(arrows.some((a) => a.bends?.length && a.label && a.dash)).toBe(true)
    expect(of('stroke').some((s) => s.points.length >= 6 && s.pressure)).toBe(true)
  })

  it('covers images, tables, embeds, links and stickers', () => {
    const image = of('image')[0]
    expect(image.crop && image.href && board.assets[image.src].mime).toBe('image/svg+xml')
    const table = of('table')[0]
    expect(table.fills && table.heat && table.spans?.length).toBeTruthy()
    expect(of('html')[0].state).toBeDefined()
    const hrefs = of('link').map((l) => l.href)
    expect(hrefs.some((h) => h.startsWith('#')) && hrefs.some((h) => h.startsWith('https://'))).toBe(true)
    const votes = new Map<string, number>()
    for (const s of of('sticker')) if (s.on && s.emoji === '😀') votes.set(s.on, (votes.get(s.on) ?? 0) + 1)
    expect(Math.max(...votes.values())).toBeGreaterThan(1)
    expect(of('sticker').some((s) => !s.on)).toBe(true)
  })

  it('covers comments, pages and the common fields', () => {
    const comments = Object.values(board.comments)
    expect(comments.some((c) => 'element' in c.at && c.replies?.length)).toBe(true)
    expect(comments.some((c) => 'page' in c.at)).toBe(true)
    expect(board.pages.length).toBeGreaterThan(1)
    expect(all.some((e) => e.groups?.length)).toBe(true)
    expect(all.some((e) => e.locked)).toBe(true)
    expect(all.some((e) => e.rotation)).toBe(true)
    expect(all.some((e) => e.opacity !== undefined)).toBe(true)
    expect(all.some((e) => e.by && e.createdAt)).toBe(true)
    const colors = all.flatMap((e) => ('color' in e && e.color ? [e.color] : []))
    expect(colors.some((c) => c.startsWith('#')) && colors.some((c) => !c.startsWith('#'))).toBe(true)
    const cross = of('link').find((l) => l.href === '#t-phase')
    expect(cross && board.pages[1].order).toContain('t-phase')
  })
})
