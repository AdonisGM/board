import { describe, expect, it } from 'vitest'
import { importExcalidraw, isExcalidraw } from '../../src/format/import/excalidraw'
import { loadBoard } from '../../src/format/validate'
import { readText, showcase } from './helpers'

function load(raw: unknown) {
  const result = loadBoard(JSON.parse(JSON.stringify(raw)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
  return result.board
}

describe('Excalidraw', () => {
  const scene = JSON.parse(readText('test/format/fixtures/sample.excalidraw'))

  it('is recognised', () => {
    expect(isExcalidraw(scene)).toBe(true)
    expect(isExcalidraw({ type: 'excalidraw/clipboard', elements: [] })).toBe(true)
    expect(isExcalidraw(showcase())).toBe(false)
  })

  it('brings shapes, text, arrows, lines, pen, images and frames across, clean', () => {
    const board = load(importExcalidraw(scene, 'Sketch'))
    const el = board.elements
    expect(Object.keys(el)).not.toContain('gone')
    expect(Object.keys(el)).not.toContain('txt1')
    expect(el.rect1).toMatchObject({ kind: 'rounded', color: 'yellow', text: 'Start', parent: 'frame1', groups: ['g-gA'] })
    expect(el.ell1).toMatchObject({ kind: 'ellipse', hollow: true, stroke: 'terracotta', rotation: 30 })
    expect(el.dia1).toMatchObject({ kind: 'diamond', color: 'blue', opacity: 0.6 })
    expect(el.arr1).toMatchObject({ from: 'rect1', to: 'ell1', label: 'go', dash: true, route: 'straight', bends: [[300, 70]] })
    expect(el.line1).toMatchObject({ heads: ['none', 'none'], color: 'green', width: 4 })
    expect(el.pen1).toMatchObject({ type: 'stroke', y: 390, pressure: [0.2, 0.6, 0.4] })
    expect(el['free-text']).toMatchObject({ type: 'text', text: 'Wrapped text', size: 28, textAlign: 'center', color: 'purple' })
    expect(el.img1.type).toBe('image')
    expect(el.frame1).toMatchObject({ type: 'container', title: 'Flow' })
    expect(board.pages[0].order[0]).toBe('frame1')
  })
})
