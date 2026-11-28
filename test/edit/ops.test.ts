import { beforeEach, describe, expect, it } from 'vitest'
import { loadBoard } from '../../src/format/validate'
import type { Board } from '../../src/format/types'
import { Editor } from '../../src/model/editor'
import {
  copyFragment,
  deleteElements,
  group,
  moveBy,
  pasteFragment,
  reorder,
  reparent,
  setLocked,
  ungroup,
  withDependents,
} from '../../src/edit/ops'
import { showcase } from '../format/helpers'

// The loader is the oracle: after any edit, a saved board must load with no repairs at all.
function reload(board: Board) {
  const result = loadBoard(JSON.parse(JSON.stringify(board)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return result
}

const clean = (board: Board) => {
  const result = reload(board)
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
}

let board: Board
let editor: Editor
const P1 = 'p-overview'
const P2 = 'p-second'

beforeEach(() => {
  const result = loadBoard(showcase())
  if (!result.ok) throw new Error('showcase')
  board = result.board
  editor = new Editor()
  editor.setBoard(board)
  editor.pageOf = () => P1
})

describe('transactions', () => {
  it('undoes and redoes a change exactly, unknown fields included', () => {
    ;(board.elements['t-title'] as Record<string, unknown>).glow = { strength: 2 }
    const before = structuredClone(board)
    editor.transact('move', (tx) => moveBy(tx, ['t-title'], 24, 48))
    expect(board.elements['t-title']).toMatchObject({ x: 24, y: 48 })
    editor.undo()
    expect(board).toEqual(before)
    editor.redo()
    expect(board.elements['t-title']).toMatchObject({ x: 24, y: 48, glow: { strength: 2 } })
    // The unknown field is reported and kept; nothing else.
    const result = reload(board)
    expect(result.issues.map((i) => i.code)).toEqual(['unknown-field'])
    expect(result.board.elements['t-title']).toMatchObject({ glow: { strength: 2 } })
  })

  it('merges repeated steps of the same kind into one undo step', () => {
    for (let i = 0; i < 5; i++) editor.transact('nudge', (tx) => moveBy(tx, ['t-title'], 1, 0), 'nudge')
    expect(board.elements['t-title']).toMatchObject({ x: 5 })
    editor.undo()
    expect(board.elements['t-title']).toMatchObject({ x: 0 })
    expect(editor.canUndo).toBe(false)
  })

  it('cancels a live transaction without leaving a trace', () => {
    const before = structuredClone(board)
    const tx = editor.begin('drag')
    moveBy(tx, ['c-shapes'], 100, 100)
    tx.cancel()
    expect(board).toEqual(before)
    expect(editor.canUndo).toBe(false)
  })

  it('undo switches back to the page the change happened on', () => {
    const visited: string[] = []
    editor.onPage = (p) => visited.push(p)
    editor.pageOf = () => P2
    editor.transact('move', (tx) => moveBy(tx, ['t-phase'], 24, 0))
    editor.pageOf = () => P1
    editor.undo()
    expect(visited).toEqual([P2])
  })
})

describe('moving', () => {
  it('carries section contents and stuck stickers', () => {
    const moving = withDependents(board, ['c-ideas'])
    expect([...moving]).toEqual(expect.arrayContaining(['c-ideas', 'n-viewer', 'sk-vote-1', 'sk-thumb']))
    const note = { ...board.elements['n-viewer'] }
    editor.transact('move', (tx) => moveBy(tx, ['c-ideas'], 48, 24))
    expect(board.elements['n-viewer']).toMatchObject({ x: (note as { x: number }).x + 48 })
    clean(board)
  })

  it('reparents on drop and keeps children above their section', () => {
    editor.transact('drop', (tx) => {
      moveBy(tx, ['t-question'], 1200, -400)
      reparent(tx, ['t-question'], P1)
    })
    expect(board.elements['t-question'].parent).toBe('c-ideas')
    const order = board.pages[0].order
    expect(order.indexOf('t-question')).toBeGreaterThan(order.indexOf('c-ideas'))
    clean(board)
    editor.transact('out', (tx) => {
      moveBy(tx, ['t-question'], 0, 2000)
      reparent(tx, ['t-question'], P1)
    })
    expect(board.elements['t-question'].parent).toBeUndefined()
    clean(board)
  })
})

describe('deleting', () => {
  it('leaves nothing for the loader to repair', () => {
    editor.transact('delete', (tx) => deleteElements(tx, ['s-hexagon', 'c-ideas', 'tbl-plan'], P1))
    expect(board.elements['n-viewer']).toBeUndefined()
    expect(board.elements['sk-vote-1']).toBeUndefined()
    // The arrow from the hexagon to a deleted note is dropped; the curve to the table keeps a point end.
    expect(board.elements['a-hex-note']).toBeUndefined()
    expect(board.elements['a-curve']).toBeUndefined()
    // The comment pinned to the hexagon is now pinned to where it was; the link to the table is gone.
    expect(board.comments['cm-hex'].at).toMatchObject({ page: P1 })
    expect(board.elements['l-table']).toBeUndefined()
    clean(board)
    editor.undo()
    expect(board.elements['n-viewer']).toBeDefined()
    expect(board.comments['cm-hex'].at).toEqual({ element: 's-hexagon' })
    clean(board)
  })

  it('turns an arrow end into a point when only one end is deleted', () => {
    editor.transact('delete', (tx) => deleteElements(tx, ['s-document'], P1))
    const arrow = board.elements['a-down']
    expect(arrow.type === 'arrow' && Array.isArray(arrow.to)).toBe(true)
    clean(board)
  })
})

describe('arranging', () => {
  it('groups, ungroups and locks', () => {
    editor.transact('group', (tx) => group(tx, ['s-rect', 's-rounded', 't-question']))
    const gid = board.elements['s-rect'].groups!.at(-1)!
    expect(board.elements['t-question'].groups).toEqual(['g-qa', gid])
    editor.transact('ungroup', (tx) => ungroup(tx, ['s-rect', 's-rounded', 't-question']))
    expect(board.elements['t-question'].groups).toEqual(['g-qa'])
    expect(board.elements['s-rect'].groups).toBeUndefined()
    editor.transact('lock', (tx) => setLocked(tx, ['s-rect'], true))
    expect(board.elements['s-rect'].locked).toBe(true)
    clean(board)
  })

  it('reorders and carries section contents along', () => {
    editor.transact('front', (tx) => reorder(tx, ['c-shapes'], P1, 'front'))
    const order = board.pages[0].order
    expect(order.indexOf('c-shapes')).toBeGreaterThan(order.indexOf('c-ideas'))
    expect(order.indexOf('s-rect')).toBeGreaterThan(order.indexOf('c-shapes'))
    clean(board)
    editor.transact('back', (tx) => reorder(tx, ['t-title'], P1, 'back'))
    expect(board.pages[0].order[0]).toBe('t-title')
    editor.transact('forward', (tx) => reorder(tx, ['t-title'], P1, 'forward'))
    expect(board.pages[0].order[1]).toBe('t-title')
    clean(board)
  })
})

describe('copy and paste', () => {
  it('pastes with fresh ids and rewired references', () => {
    const fragment = copyFragment(board, ['c-shapes'])!
    // Arrows between copied boxes come along.
    expect(fragment.elements.map((e) => e.id)).toEqual(expect.arrayContaining(['a-flow', 'a-down']))
    let added: string[] = []
    editor.transact('paste', (tx) => (added = pasteFragment(tx, fragment, P2, 0, 600)))
    const pasted = added.map((id) => board.elements[id])
    const arrow = pasted.find((e) => e.type === 'arrow' && e.label === 'elbow with bends')!
    expect(arrow.type === 'arrow' && added.includes(arrow.from as string) && added.includes(arrow.to as string)).toBe(true)
    const section = pasted.find((e) => e.type === 'container')!
    expect(pasted.filter((e) => e.parent === section.id).length).toBeGreaterThan(5)
    expect(board.pages[1].order).toEqual(expect.arrayContaining(added))
    clean(board)
  })

  it('pastes the same fragment twice without clashes, images included', () => {
    const fragment = copyFragment(board, ['img-chart', 'sk-vote-1'])!
    editor.transact('paste', (tx) => pasteFragment(tx, fragment, P1, 24, 24))
    editor.transact('paste', (tx) => pasteFragment(tx, fragment, P1, 48, 48))
    clean(board)
  })
})

describe('copying images from a zipped board', () => {
  it('carries the image bytes, so the copy pastes into any board', () => {
    const asset = Object.keys(board.assets)[0]
    const { data, ...rest } = board.assets[asset]
    board.assets[asset] = { ...rest, path: `assets/${asset}.svg` }
    const files = { [`assets/${asset}.svg`]: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>') }
    const image = Object.values(board.elements).find((e) => e.type === 'image')!
    const fragment = copyFragment(board, [image.id], files)!
    const copied = fragment.assets[asset] as { data?: string; path?: string }
    expect(copied.data).toBeTruthy()
    expect(copied.path).toBeUndefined()
    void data
  })
})
