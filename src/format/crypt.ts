// A board locked with a password: the bytes of its file (JSON or zip, as
// codec.ts writes them) sealed with AES-256-GCM, under a key drawn from the
// password with PBKDF2-SHA256. The document inside is unchanged, so this is a
// wrapper around a file, not a new version of the format. Only WebCrypto is
// used, and the password itself is never kept: an open board holds the key.
//
// Layout (all numbers big-endian):
//   0  8 bytes  "BOARDENC"
//   8  1 byte   container version, 1
//   9  1 byte   key derivation, 1 = PBKDF2-HMAC-SHA256
//  10  4 bytes  iterations
//  14 16 bytes  salt
//  30 12 bytes  initialisation vector
//  42 …         ciphertext, ending in the 16-byte GCM tag
// The 42-byte header is the cipher's additional data, so changing any of it
// makes the file fail to open rather than open differently.

export type Seal = { key: CryptoKey; salt: Uint8Array; iterations: number }

const MAGIC = [0x42, 0x4f, 0x41, 0x52, 0x44, 0x45, 0x4e, 0x43] // BOARDENC
const VERSION = 1
const PBKDF2_SHA256 = 1
export const HEADER_SIZE = 42
export const TAG_SIZE = 16
// OWASP's 2023 figure for PBKDF2-HMAC-SHA256; about half a second on a phone.
export const ITERATIONS = 600_000
// A file asking for more is treated as damaged rather than left to hang the tab.
const MAX_ITERATIONS = 10_000_000

export class LockedError extends Error {
  constructor(readonly reason: 'damaged' | 'newer' | 'wrong-password') {
    super(reason)
  }
}

export function isEncrypted(bytes: Uint8Array): boolean {
  return MAGIC.every((b, i) => bytes[i] === b)
}

// WebCrypto exists only on secure pages: https, or localhost.
export const canEncrypt = () => typeof crypto !== 'undefined' && !!crypto.subtle

type Header = { iterations: number; salt: Uint8Array; iv: Uint8Array }

export function readHeader(bytes: Uint8Array): Header {
  if (!isEncrypted(bytes) || bytes.length < HEADER_SIZE + TAG_SIZE) throw new LockedError('damaged')
  if (bytes[8] !== VERSION || bytes[9] !== PBKDF2_SHA256) throw new LockedError('newer')
  const iterations = new DataView(bytes.buffer, bytes.byteOffset + 10, 4).getUint32(0)
  if (iterations < 1 || iterations > MAX_ITERATIONS) throw new LockedError('damaged')
  return { iterations, salt: bytes.slice(14, 30), iv: bytes.slice(30, 42) }
}

const buffer = (bytes: Uint8Array) => bytes as Uint8Array<ArrayBuffer>

export async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: buffer(salt), iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

// A new key for a password, with a salt of its own.
export async function newSeal(password: string, iterations = ITERATIONS): Promise<Seal> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { key: await deriveKey(password, salt, iterations), salt, iterations }
}

// Each call draws a fresh IV, so saving the same board twice writes different bytes.
export async function encrypt(plain: Uint8Array, { key, salt, iterations }: Seal): Promise<Uint8Array> {
  const header = new Uint8Array(HEADER_SIZE)
  header.set(MAGIC)
  header[8] = VERSION
  header[9] = PBKDF2_SHA256
  new DataView(header.buffer).setUint32(10, iterations)
  header.set(salt, 14)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  header.set(iv, 30)
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, buffer(plain)))
  const out = new Uint8Array(HEADER_SIZE + cipher.length)
  out.set(header)
  out.set(cipher, HEADER_SIZE)
  return out
}

// The sealed bytes opened with a key already drawn for this salt and iteration count.
export async function decryptWith(bytes: Uint8Array, key: CryptoKey): Promise<Uint8Array> {
  const { iv } = readHeader(bytes)
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: buffer(iv), additionalData: buffer(bytes.subarray(0, HEADER_SIZE)) },
      key,
      buffer(bytes.subarray(HEADER_SIZE)),
    )
    return new Uint8Array(plain)
  } catch {
    // GCM cannot tell a wrong key from changed bytes.
    throw new LockedError('wrong-password')
  }
}

// Opens sealed bytes with a password, giving back the key so the board can be saved the same way.
export async function decrypt(bytes: Uint8Array, password: string): Promise<{ plain: Uint8Array; seal: Seal }> {
  const { iterations, salt } = readHeader(bytes)
  const key = await deriveKey(password, salt, iterations)
  return { plain: await decryptWith(bytes, key), seal: { key, salt, iterations } }
}

// Whether a key in hand was drawn for this file's salt and iteration count.
export function sameSeal(bytes: Uint8Array, seal: Seal | undefined): seal is Seal {
  if (!seal) return false
  try {
    const { iterations, salt } = readHeader(bytes)
    return iterations === seal.iterations && salt.every((b, i) => b === seal.salt[i])
  } catch {
    return false
  }
}
