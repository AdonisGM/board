import { describe, expect, it } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { decodeBoardFile, isZip, missingAssetFiles } from '../../src/format/codec'

describe('file container', () => {
  it('reads plain JSON, with or without a byte order mark', async () => {
    const plain = await decodeBoardFile(strToU8('  {"format":"board"}'))
    expect(plain).toMatchObject({ ok: true, zipped: false, text: '  {"format":"board"}' })
    const bom = await decodeBoardFile(new Uint8Array([0xef, 0xbb, 0xbf, ...strToU8('{}')]))
    expect(bom).toMatchObject({ ok: true, text: '{}' })
  })

  it('reads a zip by its magic bytes and keeps only assets', async () => {
    const zip = zipSync({ 'board.json': strToU8('{"a":1}'), 'assets/x.png': new Uint8Array([1, 2]), 'notes.txt': strToU8('hi') })
    expect(isZip(zip)).toBe(true)
    const result = await decodeBoardFile(zip)
    if (!result.ok) throw new Error(result.reason)
    expect(result.zipped).toBe(true)
    expect(result.text).toBe('{"a":1}')
    expect(Object.keys(result.files)).toEqual(['assets/x.png'])
  })

  it('reports what it cannot read', async () => {
    expect(await decodeBoardFile(new Uint8Array())).toEqual({ ok: false, reason: 'empty' })
    expect(await decodeBoardFile(strToU8('hello'))).toEqual({ ok: false, reason: 'unknown' })
    expect(await decodeBoardFile(zipSync({ 'other.json': strToU8('{}') }))).toEqual({ ok: false, reason: 'no-board-json' })
    expect(await decodeBoardFile(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toEqual({ ok: false, reason: 'bad-zip' })
  })

  it('lists assets whose zip entry is missing', () => {
    const files = { 'assets/a.png': new Uint8Array([1]) }
    expect(missingAssetFiles({ a: { path: 'assets/a.png' }, b: { path: 'assets/b.png' }, c: {} }, files)).toEqual(['b'])
  })
})
