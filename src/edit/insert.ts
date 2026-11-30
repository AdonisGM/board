import { bytesToBase64 } from '../format/codec'
import type { Asset, Board, Element } from '../format/types'
import type { Point } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { editor, newId } from '../model/editor'
import { tools } from '../model/tools'
import { bpmnElement, readBpmn } from './bpmn-embed'
import { pageOrder, reparent, snap } from './ops'
import { canEdit } from './select-tool'
import { selection } from './selection'

// Adding things that come from outside the board: image files and pasted text.

type Measure = (id: string) => { w: number; h: number } | null
let measure: Measure = () => null
// The scene measures drawn text; it is handed in at start-up.
export function setMeasure(fn: Measure): void {
  measure = fn
}

const MAX_IMAGE = 480
const STEP = 24
const now = () => new Date().toISOString()

// The middle of the screen, in world units.
export function viewCentre(): Point {
  const c = camera.get()
  const { w, h } = camera.viewport()
  return { x: (w / 2 - c.x) / c.z, y: (h / 2 - c.y) / c.z }
}

// Assets are named by their content, so the same image pasted twice is stored once.
async function contentId(bytes: Uint8Array): Promise<string> {
  if (crypto.subtle) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))
    return [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')
  }
  // Plain http on a LAN address has no crypto.subtle; FNV-1a in two lanes is enough to tell images apart.
  let a = 0x811c9dc5
  let b = 0x01000193
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 0x01000193) >>> 0
    b = Math.imul(b ^ byte, 0x811c9dc5) >>> 0
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}

function naturalSize(blob: Blob): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : null)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    img.src = url
  })
}

// Steps a new element down and right while something already sits at exactly that spot,
// so pasting the same thing again never hides the first copy.
function freeSpot(board: Board, pageId: string, x: number, y: number): Point {
  const order = pageOrder(board, pageId)
  const taken = (px: number, py: number) => order.some((id) => {
    const el = board.elements[id]
    return el && el.type !== 'arrow' && el.x === px && el.y === py
  })
  while (taken(x, y)) {
    x += STEP
    y += STEP
  }
  return { x, y }
}

export const isImage = (file: Blob) => /^image\/[a-z0-9.+-]+$/.test(file.type)

// Places images around `at` (the middle of the screen by default), each a step
// further along, no larger than MAX_IMAGE on their long side.
export async function insertImages(files: File[], at: Point = viewCentre()): Promise<boolean> {
  const images = files.filter(isImage)
  const { doc, pageId } = documentStore.get()
  if (!images.length || !doc || !pageId || !canEdit()) return false
  const prepared = await Promise.all(
    images.map(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const size = await naturalSize(file)
      const asset: Asset = { mime: file.type, data: bytesToBase64(bytes), ...(size ? size : {}), ...(file.name ? { name: file.name } : {}) }
      return { id: await contentId(bytes), asset, size, name: file.name }
    }),
  )
  // The board may have been closed or replaced while the files were read.
  if (documentStore.get().doc !== doc) return false
  const added: string[] = []
  editor.transact('Insert image', (tx) => {
    prepared.forEach(({ id, asset, size, name }) => {
      if (!doc.board.assets[id]) tx.setAsset(id, asset)
      const natural = size ?? { w: 320, h: 240 }
      const scale = Math.min(1, MAX_IMAGE / Math.max(natural.w, natural.h))
      const w = Math.round(natural.w * scale)
      const h = Math.round(natural.h * scale)
      const spot = freeSpot(doc.board, pageId, snap(at.x - w / 2), snap(at.y - h / 2))
      const el: Element = {
        id: newId(doc.board, 'img'),
        type: 'image',
        x: spot.x,
        y: spot.y,
        w,
        h,
        src: id,
        ...(name ? { alt: name.replace(/\.[a-z0-9]+$/i, '') } : {}),
        createdAt: now(),
        updatedAt: now(),
      }
      tx.add(pageId, el)
      added.push(el.id)
    })
    reparent(tx, added, pageId)
  })
  selection.set(added)
  tools.set('toolSelect')
  return true
}

// Asks for image files, for the Image tool.
export function pickImages(): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  input.addEventListener('change', () => {
    void insertImages([...(input.files ?? [])])
  })
  // Picking nothing leaves the tool as it was before.
  input.addEventListener('cancel', () => tools.set('toolSelect'))
  input.click()
}

const URL_RE = /^https?:\/\/\S+$/i

// Pasted text becomes a link card when it is a single web address, a text block otherwise.
export function insertText(text: string, at: Point = viewCentre()): boolean {
  const { doc, pageId } = documentStore.get()
  const value = text.trim()
  if (!doc || !pageId || !canEdit() || !value) return false
  let el: Element
  if (URL_RE.test(value) && value.length <= 2048) {
    let host = value
    try {
      host = new URL(value).hostname.replace(/^www\./, '')
    } catch {
      return false
    }
    el = { id: newId(doc.board, 'l'), type: 'link', x: snap(at.x - 144), y: snap(at.y - 36), w: 288, h: 72, title: host, href: value, createdAt: now(), updatedAt: now() }
  } else {
    const wrap = value.length > 60 || value.includes('\n') ? 360 : undefined
    // Centred on `at` by its likely width (the drawn width takes over once it is on screen).
    const w = wrap ?? Math.min(480, value.length * 9)
    el = {
      id: newId(doc.board, 't'),
      type: 'text',
      x: snap(at.x - w / 2),
      y: snap(at.y - 12),
      w,
      h: 24,
      text: value,
      ...(wrap ? { wrap } : {}),
      createdAt: now(),
      updatedAt: now(),
    }
  }
  Object.assign(el, freeSpot(doc.board, pageId, el.x, el.y))
  // A live transaction, so the text is drawn and can be measured before it is recorded.
  const tx = editor.begin('Paste')
  tx.add(pageId, el)
  if (el.type === 'text') {
    const size = measure(el.id)
    if (size) tx.set(el.id, size)
  }
  reparent(tx, [el.id], pageId)
  tx.commit()
  selection.set([el.id])
  return true
}

// A BPMN diagram's XML, pasted or dropped: drawn in a frame where it lands.
export async function insertBpmn(text: string, at: Point = viewCentre()): Promise<boolean> {
  const diagram = await readBpmn(text)
  // The board may have been closed or replaced while the diagram was read.
  const { doc, pageId } = documentStore.get()
  if (!diagram || !doc || !pageId || !canEdit()) return false
  const el = bpmnElement(newId(doc.board, 'h'), diagram, at, now())
  editor.transact('Paste', (tx) => {
    tx.add(pageId, el)
    reparent(tx, [el.id], pageId)
  })
  selection.set([el.id])
  return true
}
