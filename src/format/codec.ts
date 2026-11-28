// A .board file is either JSON or a zip holding board.json and assets/. The
// two are told apart by their first bytes, never by the extension.

export type Decoded =
  | { ok: true; text: string; files: Record<string, Uint8Array>; zipped: boolean }
  | { ok: false; reason: 'empty' | 'bad-zip' | 'no-board-json' | 'unknown' }

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]

export function isZip(bytes: Uint8Array): boolean {
  return ZIP_MAGIC.every((b, i) => bytes[i] === b)
}

function looksLikeJson(bytes: Uint8Array): boolean {
  let i = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  while (i < bytes.length && (bytes[i] === 0x20 || bytes[i] === 0x09 || bytes[i] === 0x0a || bytes[i] === 0x0d)) i++
  return bytes[i] === 0x7b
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
  if (!looksLikeJson(bytes)) return { ok: false, reason: 'unknown' }
  return { ok: true, text: new TextDecoder().decode(bytes).replace(/^﻿/, ''), files: {}, zipped: false }
}

// Assets that point into the zip but whose file is not there.
export function missingAssetFiles(assets: Record<string, { path?: string }>, files: Record<string, Uint8Array>): string[] {
  return Object.entries(assets).flatMap(([id, a]) => (a.path !== undefined && !files[a.path] ? [id] : []))
}
