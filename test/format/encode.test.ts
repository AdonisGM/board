import { describe, expect, it } from 'vitest'
import { base64ToBytes, bytesToBase64, decodeBoardFile, encodeBoardFile, estimateBoardFileSize, isZip, missingAssetFiles, ZIP_THRESHOLD } from '../../src/format/codec'
import { parseBoard } from '../../src/format/validate'
import { showcase } from './helpers'

// Saving is checked by reading the result back with the real loader: a saved
// board must open with no repairs, no dropped entries and nothing missing.
async function reopen(bytes: Uint8Array) {
  const decoded = await decodeBoardFile(bytes)
  if (!decoded.ok) throw new Error(decoded.reason)
  const result = parseBoard(decoded.text)
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  return { ...result, files: decoded.files, zipped: decoded.zipped }
}

function noise(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  let x = 7
  for (let i = 0; i < size; i++) bytes[i] = x = (x * 1103515245 + 12345) & 0xff
  return bytes
}

function withImage(bytes: Uint8Array) {
  const board = showcase()
  board.assets['a-big'] = { mime: 'image/png', w: 10, h: 10, name: 'big.png', data: bytesToBase64(bytes) }
  return board
}

describe('saving a board', () => {
  it('round-trips base64 at chunk boundaries', () => {
    for (const size of [0, 1, 2, 3, 0x8000, 0x8001, 70000]) {
      const bytes = noise(size)
      expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes)
    }
  })

  it('writes small boards as JSON that opens clean and unchanged', async () => {
    const board = showcase()
    board.elements['s-rect'].futureField = { kept: true }
    const { bytes, zipped } = await encodeBoardFile(board, {})
    expect(zipped).toBe(false)
    expect(isZip(bytes)).toBe(false)
    const text = new TextDecoder().decode(bytes)
    expect(text).not.toMatch(/\n|\t|": |, "/)
    const back = await reopen(bytes)
    expect(back.issues.filter((i) => i.code !== 'unknown-field')).toEqual([])
    expect(back.dropped).toEqual([])
    expect(back.board).toEqual(board)
  })

  it('switches to a zip when images pass the threshold, and back again', async () => {
    const image = noise(ZIP_THRESHOLD + 1000)
    const board = withImage(image)
    const before = JSON.stringify(board)
    const zip = await encodeBoardFile(board, {})
    expect(JSON.stringify(board)).toBe(before)
    expect(zip.zipped).toBe(true)
    expect(isZip(zip.bytes)).toBe(true)
    const opened = await reopen(zip.bytes)
    expect(opened.issues).toEqual([])
    const asset = opened.board.assets['a-big']
    expect(asset).toEqual({ mime: 'image/png', w: 10, h: 10, name: 'big.png', path: 'assets/a-big.png' })
    expect(opened.files['assets/a-big.png']).toEqual(image)
    expect(missingAssetFiles(opened.board.assets, opened.files)).toEqual([])

    // The image is removed, so the next save is JSON again, with every other asset inline.
    const smaller = structuredClone(opened.board) as typeof opened.board
    delete smaller.assets['a-big']
    for (const el of Object.values(smaller.elements)) if (el.type === 'image' && el.src === 'a-big') delete smaller.elements[el.id]
    const json = await encodeBoardFile(smaller, opened.files)
    expect(json.zipped).toBe(false)
    const back = await reopen(json.bytes)
    expect(back.issues).toEqual([])
    expect(Object.values(back.board.assets).every((a) => a.data !== undefined && a.path === undefined)).toBe(true)
  })

  it('estimates the saved size exactly for JSON and closely for zip', async () => {
    const board = showcase()
    expect(estimateBoardFileSize(board, {})).toBe((await encodeBoardFile(board, {})).bytes.length)
    // A board opened from a zip, saved back as JSON once its big image is gone.
    const opened = await reopen((await encodeBoardFile(withImage(noise(ZIP_THRESHOLD + 10)), {})).bytes)
    const zipSize = (await encodeBoardFile(opened.board, opened.files)).bytes.length
    expect(Math.abs(estimateBoardFileSize(opened.board, opened.files) - zipSize) / zipSize).toBeLessThan(0.01)
    const small = structuredClone(opened.board) as typeof opened.board
    small.assets['a-big'] = { mime: 'image/png', path: 'assets/a-big.png' }
    const files = { 'assets/a-big.png': noise(5000) }
    expect(estimateBoardFileSize(small, files)).toBe((await encodeBoardFile(small, files)).bytes.length)
  })

  it('keeps a zip board zipped while its files are still large, reusing their paths', async () => {
    const image = noise(ZIP_THRESHOLD + 10)
    const opened = await reopen((await encodeBoardFile(withImage(image), {})).bytes)
    const again = await encodeBoardFile(opened.board, opened.files)
    expect(again.zipped).toBe(true)
    const back = await reopen(again.bytes)
    expect(back.board.assets['a-big'].path).toBe('assets/a-big.png')
    expect(back.files['assets/a-big.png']).toEqual(image)
  })
})
