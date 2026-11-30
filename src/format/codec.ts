// A .board file is either JSON or a zip holding board.json and assets/. The
// two are told apart by their first bytes, never by the extension. XML (a BPMN
// diagram, from another app) is read as text too, for the importers.

export type Decoded =
  | { ok: true; text: string; files: Record<string, Uint8Array>; zipped: boolean }
  | { ok: false; reason: 'empty' | 'bad-zip' | 'no-board-json' | 'unknown' }

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]

export function isZip(bytes: Uint8Array): boolean {
  return ZIP_MAGIC.every((b, i) => bytes[i] === b)
}

// The first byte after a byte order mark and white space.
function firstByte(bytes: Uint8Array): number | undefined {
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++
  return bytes[i]
}

export async function decodeBoardFile(bytes: Uint8Array): Promise<Decoded> {
  if (bytes.length === 0) return { ok: false, reason: 'empty' }
  if (isZip(bytes)) {
    // fflate only loads when a zipped board is opened.
    const { unzipSync } = await import('fflate')
    let entries: Record<string, Uint8Array>
    try {
      entries = unzipSync(bytes)
    } catch {
      return { ok: false, reason: 'bad-zip' }
    }
    const json = entries['board.json']
    if (!json) return { ok: false, reason: 'no-board-json' }
    const files: Record<string, Uint8Array> = {}
    for (const [path, data] of Object.entries(entries)) if (path.startsWith('assets/') && !path.endsWith('/')) files[path] = data
    return { ok: true, text: new TextDecoder().decode(json), files, zipped: true }
  }
  // '{' for JSON, '<' for XML.
  if (firstByte(bytes) !== 0x7b && firstByte(bytes) !== 0x3c) return { ok: false, reason: 'unknown' }
  return { ok: true, text: new TextDecoder().decode(bytes).replace(/^﻿/, ''), files: {}, zipped: false }
}

// Assets that point into the zip but whose file is not there.
export function missingAssetFiles(assets: Record<string, { path?: string }>, files: Record<string, Uint8Array>): string[] {
  return Object.entries(assets).flatMap(([id, a]) => (a.path !== undefined && !files[a.path] ? [id] : []))
}

// Embedded images above this total switch the file to the zip form.
export const ZIP_THRESHOLD = 2 * 1024 * 1024

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
}

export function base64ToBytes(data: string): Uint8Array {
  const raw = atob(data)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

export function bytesToBase64(bytes: Uint8Array): string {
  let raw = ''
  // Chunks keep String.fromCharCode under the engine's argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(raw)
}

type AssetLike = { mime: string; data?: string; path?: string; [key: string]: unknown }
type BoardLike = { assets?: Record<string, AssetLike>; [key: string]: unknown }

const base64Size = (data: string) => Math.floor((data.length * 3) / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)

// Serializes a board in the form its images call for. The board passed in is
// never changed: assets are rewritten on a copy, from `data` to `path` for the
// zip form and back for the JSON form.
export async function encodeBoardFile(board: BoardLike, files: Record<string, Uint8Array>): Promise<{ bytes: Uint8Array; zipped: boolean }> {
  const assets = board.assets ?? {}
  let total = 0
  for (const a of Object.values(assets)) total += a.data !== undefined ? base64Size(a.data) : a.path !== undefined ? (files[a.path]?.length ?? 0) : 0
  const zipped = total > ZIP_THRESHOLD
  const out: Record<string, AssetLike> = {}
  const entries: Record<string, Uint8Array> = {}

  for (const [id, asset] of Object.entries(assets)) {
    const { data, path, ...rest } = asset
    const bytes = data !== undefined ? base64ToBytes(data) : path !== undefined ? files[path] : undefined
    if (!bytes) {
      // A file that was already missing stays as it was; there is nothing to move.
      out[id] = asset
    } else if (zipped) {
      const file = path ?? `assets/${id}.${EXTENSIONS[asset.mime] ?? 'bin'}`
      entries[file] = bytes
      out[id] = { ...rest, path: file }
    } else {
      out[id] = { ...rest, data: data ?? bytesToBase64(bytes) }
    }
  }

  // Compact JSON: no indentation or line breaks, so files stay small.
  const json = JSON.stringify({ ...board, assets: out })
  const text = new TextEncoder().encode(json)
  if (!zipped) return { bytes: text, zipped }
  const { zipSync } = await import('fflate')
  // Images are already compressed, so they are stored as is.
  const zippable: Record<string, [Uint8Array, { level: 0 | 6 }]> = { 'board.json': [text, { level: 6 }] }
  for (const [file, bytes] of Object.entries(entries)) zippable[file] = [bytes, { level: 0 }]
  return { bytes: zipSync(zippable), zipped }
}

// The size encodeBoardFile would write, worked out without decoding or zipping
// anything, so it is cheap enough to run after every pause in editing. Exact for
// the JSON form; for the zip form the compressed board.json is estimated.
export function estimateBoardFileSize(board: BoardLike, files: Record<string, Uint8Array>): number {
  const assets = board.assets ?? {}
  const bytesOf = (a: AssetLike) => (a.data !== undefined ? base64Size(a.data) : a.path !== undefined ? (files[a.path]?.length ?? 0) : 0)
  const total = Object.values(assets).reduce((sum, a) => sum + bytesOf(a), 0)
  const zipped = total > ZIP_THRESHOLD
  const shell: Record<string, AssetLike> = {}
  let extra = 0
  for (const [id, asset] of Object.entries(assets)) {
    const { data, path, ...rest } = asset
    const size = bytesOf(asset)
    if (data === undefined && (path === undefined || !files[path])) {
      shell[id] = asset
    } else if (zipped) {
      const file = path ?? `assets/${id}.${EXTENSIONS[asset.mime] ?? 'bin'}`
      shell[id] = { ...rest, path: file }
      // The file itself, stored, plus its local and central zip headers.
      extra += size + 76 + file.length * 2
    } else {
      // Base64 never needs escaping in JSON, so its length adds up directly.
      shell[id] = { ...rest, data: '' }
      extra += data?.length ?? 4 * Math.ceil(size / 3)
    }
  }
  const json = new TextEncoder().encode(JSON.stringify({ ...board, assets: shell })).length
  return zipped ? Math.round(json * 0.3) + extra + 120 : json + extra
}
