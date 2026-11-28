import { FORMAT_VERSION } from '../version'
import { ID_PATTERN } from '../links'

// Helpers shared by the importers. Importers build a plain board object; the
// loader then checks and repairs it like any file, so an importer never has to
// be perfect to be safe.

export type RawElement = Record<string, unknown> & { id: string; type: string }
export type RawBoard = {
  format: 'board'
  version: number
  meta: { title: string; created: string; updated: string }
  pages: { id: string; title: string; order: string[] }[]
  elements: Record<string, RawElement>
  assets: Record<string, { mime: string; data: string; w?: number; h?: number; name?: string }>
  comments: Record<string, unknown>
}

export function emptyBoard(title: string, pageTitle = 'Page 1'): RawBoard {
  const now = new Date().toISOString()
  return {
    format: 'board',
    version: FORMAT_VERSION,
    meta: { title, created: now, updated: now },
    pages: [{ id: 'p-1', title: pageTitle, order: [] }],
    elements: {},
    assets: {},
    comments: {},
  }
}

const ID = new RegExp(ID_PATTERN)

// Ids from other apps can hold any characters; this keeps them readable but valid and unique.
export function idMaker(prefix: string) {
  const used = new Set<string>()
  const map = new Map<string, string>()
  return (raw: unknown): string => {
    const key = String(raw ?? '')
    const known = map.get(key)
    if (known) return known
    let id = key.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 56) || prefix
    if (!ID.test(id)) id = prefix
    let unique = id
    for (let n = 2; used.has(unique); n++) unique = `${id}-${n}`
    used.add(unique)
    if (key) map.set(key, unique)
    return unique
  }
}

// #abc, #aabbcc and #aabbccdd become #aabbcc; anything else is not a colour the format takes.
export function hexColor(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const v = value.trim().toLowerCase()
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(v)) return v.slice(0, 7)
  return undefined
}

export const num = (value: unknown, fallback = 0) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback)

// A 64-bit FNV-1a in two lanes, as hex: a stable asset id without async crypto.
export function contentHash(text: string): string {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

// A data: URI as an asset, stored by content so the same image is kept once.
export function dataUriAsset(uri: unknown): { id: string; mime: string; data: string } | null {
  if (typeof uri !== 'string') return null
  const m = /^data:([^;,]+)((?:;[^;,]*)*?)(;base64)?,(.*)$/s.exec(uri)
  if (!m || !/^image\/[a-z0-9.+-]+$/.test(m[1])) return null
  let data = m[4]
  if (!m[3]) {
    // Percent-encoded text (SVG, usually) is turned into base64.
    try {
      const bytes = new TextEncoder().encode(decodeURIComponent(data))
      let raw = ''
      for (const byte of bytes) raw += String.fromCharCode(byte)
      data = btoa(raw)
    } catch {
      return null
    }
  }
  data = data.replace(/\s+/g, '')
  return { id: contentHash(data), mime: m[1], data }
}

// Sorts children after their section, keeping everything else in its order.
export function parentsFirst(order: string[], elements: Record<string, RawElement>): string[] {
  const out: string[] = []
  const placed = new Set<string>()
  const visit = (id: string, depth = 0) => {
    if (placed.has(id) || depth > 32) return
    const parent = elements[id]?.parent
    if (typeof parent === 'string' && order.includes(parent)) visit(parent, depth + 1)
    if (placed.has(id)) return
    placed.add(id)
    out.push(id)
  }
  for (const id of order) visit(id)
  return out
}
