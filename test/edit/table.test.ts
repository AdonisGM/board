import { beforeEach, describe, expect, it } from 'vitest'
import { colIds, deleteCol, deleteRow, insertCol, insertRow, resizeCol, rowIds, scaleCols, type Table } from '../../src/edit/table'
import { loadBoard } from '../../src/format/validate'
import type { Board } from '../../src/format/types'
import { showcase } from '../format/helpers'

// The loader is the oracle: every edited table must load with no repairs.
let board: Board
const table = () => board.elements['tbl-plan'] as Table
const apply = (patch: Record<string, unknown> | null) => {
  expect(patch).not.toBeNull()
  const next = { ...table(), ...patch } as Record<string, unknown>
  for (const [k, v] of Object.entries(next)) if (v === undefined) delete next[k]
  board.elements['tbl-plan'] = next as Table
  const result = loadBoard(JSON.parse(JSON.stringify(board)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
}

beforeEach(() => {
  const result = loadBoard(showcase())
  if (!result.ok) throw new Error('showcase')
  board = result.board
})

describe('table structure', () => {
  it('inserts a row after a given row and renumbers the rest', () => {
    const { patch, id } = insertRow(table(), 'r-head')
    apply(patch)
    expect(rowIds(table())).toEqual(['r-head', id, 'r-1', 'r-2', 'r-3', 'r-total'].filter((r) => r in table().rows))
    expect(rowIds(table())[1]).toBe(id)
  })

  it('inserts a column after a given column and widens the table', () => {
    const w = table().w
    const { patch, id } = insertCol(table(), 'c-task', 100)
    apply(patch)
    expect(colIds(table())).toEqual(['c-task', id, 'c-owner', 'c-score'])
    expect(table().w).toBe(w + 100)
  })

  it('deletes a column with its cells, fills, heat and spans', () => {
    apply(deleteCol(table(), 'c-score'))
    expect(colIds(table())).toEqual(['c-task', 'c-owner'])
    expect(Object.values(table().rows).every((r) => !('c-score' in r.cells))).toBe(true)
    expect(table().heat).toBeUndefined()
    apply(deleteCol(table(), 'c-task'))
    expect(table().fills).toBeUndefined()
    expect(table().spans).toBeUndefined()
    // The last column stays.
    expect(deleteCol(table(), 'c-owner')).toBeNull()
  })

  it('deletes rows down to one', () => {
    for (const row of rowIds(table()).slice(1)) apply(deleteRow(table(), row))
    expect(rowIds(table())).toEqual(['r-head'])
    expect(deleteRow(table(), 'r-head')).toBeNull()
  })

  it('resizes one column, or all of them together, with a floor', () => {
    apply(resizeCol(table(), 'c-owner', 10))
    expect(table().cols['c-owner'].w).toBe(40)
    const before = table().w
    apply(scaleCols(table(), 2))
    expect(table().w).toBeGreaterThanOrEqual(before * 2 - 3)
  })
})
