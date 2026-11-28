import { beforeEach, describe, expect, it } from 'vitest'
import { addPage, deletePage, movePage, renamePage } from '../../src/edit/pages'
import { loadBoard } from '../../src/format/validate'
import type { Board } from '../../src/format/types'
import { Editor } from '../../src/model/editor'
import { showcase } from '../format/helpers'

// The loader is the oracle: after any page edit, the board must load with no repairs.
function clean(board: Board) {
  const result = loadBoard(JSON.parse(JSON.stringify(board)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
}

let board: Board
let editor: Editor
const titles = () => board.pages.map((p) => p.title)

beforeEach(() => {
  const result = loadBoard(showcase())
  if (!result.ok) throw new Error('showcase')
  board = result.board
  editor = new Editor()
  editor.setBoard(board)
  editor.pageOf = () => 'p-overview'
})

describe('pages', () => {
  it('adds, renames and moves pages, each as one undo step', () => {
    const before = structuredClone(board)
    let id = ''
    editor.transact('add', (tx) => (id = addPage(tx, 'Third')))
    expect(titles()).toEqual(['Overview', 'Second page', 'Third'])
    editor.transact('rename', (tx) => renamePage(tx, id, '  Plans  '))
    editor.transact('move', (tx) => movePage(tx, id, 0))
    expect(titles()).toEqual(['Plans', 'Overview', 'Second page'])
    clean(board)
    editor.undo()
    expect(titles()).toEqual(['Overview', 'Second page', 'Plans'])
    editor.undo()
    editor.undo()
    expect(board).toEqual(before)
    editor.redo()
    editor.redo()
    editor.redo()
    expect(titles()).toEqual(['Plans', 'Overview', 'Second page'])
  })

  it('ignores a blank name', () => {
    editor.transact('rename', (tx) => renamePage(tx, 'p-second', '   '))
    expect(titles()).toEqual(['Overview', 'Second page'])
    expect(editor.canUndo).toBe(false)
  })

  it('deletes a page with its elements, comments and the links that point to it', () => {
    const before = structuredClone(board)
    const onSecond = [...board.pages[1].order]
    // A link card and a plain element on the first page that point at the second page.
    board.elements['l-page2'].href = '#p-second'
    board.elements['s-rect'].href = '#p-second'
    board.comments['cm-there'] = { id: 'cm-there', at: { page: 'p-second', x: 0, y: 0 }, createdAt: '2026-11-28T10:00:00.000Z', text: 'gone with the page' }
    const setup = structuredClone(board)
    editor.transact('delete', (tx) => deletePage(tx, 'p-second'))
    expect(titles()).toEqual(['Overview'])
    for (const id of onSecond) expect(board.elements[id]).toBeUndefined()
    expect(board.elements['l-page2']).toBeUndefined()
    expect(board.elements['s-rect'].href).toBeUndefined()
    expect(board.comments['cm-there']).toBeUndefined()
    clean(board)
    editor.undo()
    expect(board).toEqual(setup)
    void before
  })

  it('never deletes the last page', () => {
    editor.transact('delete', (tx) => deletePage(tx, 'p-second'))
    editor.transact('delete', (tx) => expect(deletePage(tx, 'p-overview')).toBe(false))
    expect(titles()).toEqual(['Overview'])
  })

  it('reports page-list changes to listeners', () => {
    const seen: boolean[] = []
    editor.subscribe((change) => seen.push(!!change.pageList))
    editor.transact('add', (tx) => addPage(tx, 'New'))
    editor.undo()
    expect(seen).toContain(true)
    expect(seen.at(-1)).toBe(true)
  })
})
