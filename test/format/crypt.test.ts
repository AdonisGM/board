import { describe, expect, it } from 'vitest'
import { decodeBoardFile, encodeBoardFile, isZip } from '../../src/format/codec'
import { HEADER_SIZE, ITERATIONS, LockedError, TAG_SIZE, decrypt, decryptWith, encrypt, isEncrypted, newSeal, readHeader, sameSeal } from '../../src/format/crypt'
import { showcase } from './helpers'

// Few iterations keep the tests quick; the app uses ITERATIONS.
const FAST = 1000
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const reason = (p: Promise<unknown>) => p.then(() => 'opened', (e) => (e instanceof LockedError ? e.reason : String(e)))

describe('a board locked with a password', () => {
  it('opens again with its password, as the same file', async () => {
    const { bytes } = await encodeBoardFile(showcase(), {})
    const seal = await newSeal('đúng mật khẩu', FAST)
    const locked = await encrypt(bytes, seal)
    expect(isEncrypted(locked)).toBe(true)
    expect(text(locked.subarray(0, 8))).toBe('BOARDENC')
    expect(locked.length).toBe(bytes.length + HEADER_SIZE + TAG_SIZE)
    // Nothing of the board shows through.
    expect(text(locked)).not.toContain('Board showcase')
    expect(text(locked)).not.toContain('"format"')

    const opened = await decrypt(locked, 'đúng mật khẩu')
    expect(opened.plain).toEqual(bytes)
    expect(opened.seal.iterations).toBe(FAST)
    // The key that comes back saves the board the same way, and opens what it saves.
    expect(sameSeal(locked, opened.seal)).toBe(true)
    expect(await decryptWith(await encrypt(bytes, opened.seal), opened.seal.key)).toEqual(bytes)
  })

  it('locks the zip form too, and decodes to the same board', async () => {
    const board = showcase()
    // Over the zip threshold: the images go into the zip.
    const png = new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 7) % 256)
    const files = { 'assets/big.png': png }
    board.assets = { ...board.assets, big: { mime: 'image/png', path: 'assets/big.png' } }
    const { bytes, zipped } = await encodeBoardFile(board, files)
    expect(zipped).toBe(true)
    const locked = await encrypt(bytes, await newSeal('zip', FAST))
    expect(isZip(locked)).toBe(false)
    const decoded = await decodeBoardFile((await decrypt(locked, 'zip')).plain)
    if (!decoded.ok) throw new Error(decoded.reason)
    expect(decoded.zipped).toBe(true)
    expect(decoded.files['assets/big.png']).toEqual(png)
    expect(JSON.parse(decoded.text).meta.title).toBe('Board showcase')
  })

  it('writes different bytes each time, under the same key', async () => {
    const seal = await newSeal('same', FAST)
    const plain = new TextEncoder().encode('{"format":"board"}')
    const [a, b] = [await encrypt(plain, seal), await encrypt(plain, seal)]
    expect(a.subarray(0, 30)).toEqual(b.subarray(0, 30))
    expect(a.subarray(30)).not.toEqual(b.subarray(30))
  })

  it('does not open with another password, or once any byte has changed', async () => {
    const locked = await encrypt(new TextEncoder().encode('{"format":"board"}'), await newSeal('right', FAST))
    expect(await reason(decrypt(locked, 'wrong'))).toBe('wrong-password')
    // Fewer iterations in the header: the header is checked along with the content.
    const fewer = locked.slice()
    fewer[13] ^= 1
    expect(await reason(decrypt(fewer, 'right'))).toBe('wrong-password')
    const flipped = locked.slice()
    flipped[HEADER_SIZE + 2] ^= 0x80
    expect(await reason(decrypt(flipped, 'right'))).toBe('wrong-password')
  })

  it('tells a damaged or newer file from a wrong password before deriving any key', async () => {
    const locked = await encrypt(new TextEncoder().encode('{}'), await newSeal('x', FAST))
    expect(() => readHeader(locked.subarray(0, 40))).toThrow(LockedError)
    const newer = locked.slice()
    newer[8] = 2
    expect(await reason(decrypt(newer, 'x'))).toBe('newer')
    // An iteration count that would hang the tab is taken for damage.
    const endless = locked.slice()
    new DataView(endless.buffer).setUint32(10, 0xffffffff)
    expect(await reason(decrypt(endless, 'x'))).toBe('damaged')
  })

  it('draws a fresh salt for each new password, at the recommended strength', async () => {
    const [a, b] = [await newSeal('p', FAST), await newSeal('p', FAST)]
    expect(a.salt).not.toEqual(b.salt)
    expect(a.salt).toHaveLength(16)
    expect(ITERATIONS).toBeGreaterThanOrEqual(600_000)
    const locked = await encrypt(new TextEncoder().encode('{}'), a)
    expect(sameSeal(locked, a)).toBe(true)
    expect(sameSeal(locked, b)).toBe(false)
  })

  it('normalises the password, so the same word typed two ways opens it', async () => {
    // "ệ" precomposed, and as e + two combining marks, as some keyboards send it.
    const locked = await encrypt(new TextEncoder().encode('{}'), await newSeal('Việt', FAST))
    expect((await decrypt(locked, 'Việt')).plain).toEqual(new TextEncoder().encode('{}'))
  })

  it('is not mistaken for the other forms of a board file', async () => {
    const locked = await encrypt(new TextEncoder().encode('{}'), await newSeal('x', FAST))
    expect(await decodeBoardFile(locked)).toEqual({ ok: false, reason: 'unknown' })
  })
})
