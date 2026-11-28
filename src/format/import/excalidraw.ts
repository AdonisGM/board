import { hrefKind } from '../links'
import { dataUriAsset, emptyBoard, hexColor, idMaker, num, parentsFirst, type RawBoard, type RawElement } from './shared'

// Excalidraw scenes (.excalidraw, and what Excalidraw puts on the clipboard).
// Shapes, text, arrows, lines, freehand, images and frames come across; a
// shape's bound text becomes its label, and bound arrows stay attached.

type Ex = Record<string, unknown> & { id: string; type: string; x: number; y: number; width: number; height: number }
type Scene = { type: string; elements: Ex[]; files?: Record<string, { dataURL?: string; mimeType?: string }> }

export const isExcalidraw = (v: unknown): v is Scene =>
  typeof v === 'object' && v !== null && ((v as Scene).type === 'excalidraw' || (v as Scene).type === 'excalidraw/clipboard') && Array.isArray((v as Scene).elements)

// Excalidraw's palette, mapped to the board's tokens so colours follow the theme.
const FILLS: Record<string, string> = {
  '#ffc9c9': 'pink', '#ffec99': 'yellow', '#b2f2bb': 'green', '#a5d8ff': 'blue', '#d0bfff': 'purple',
  '#ffd8a8': 'peach', '#eebefa': 'pink', '#e9ecef': 'grey', '#ced4da': 'grey', '#ffffff': 'white', '#99e9f2': 'blue', '#96f2d7': 'green',
}
const INKS: Record<string, string> = {
  '#1e1e1e': 'ink', '#000000': 'ink', '#343a40': 'ink', '#e03131': 'terracotta', '#f08c00': 'terracotta', '#e8590c': 'terracotta',
  '#2f9e44': 'green', '#099268': 'green', '#1971c2': 'blue', '#1864ab': 'blue', '#0c8599': 'blue', '#6741d9': 'purple', '#9c36b5': 'purple',
}
const fill = (c: unknown) => {
  const hex = hexColor(c)
  return hex ? (FILLS[hex] ?? hex) : undefined
}
const ink = (c: unknown) => {
  const hex = hexColor(c)
  return hex ? (INKS[hex] ?? hex) : undefined
}
const head = (h: unknown) => (!h ? 'none' : h === 'dot' || h === 'circle' || h === 'circle_outline' ? 'circle' : 'arrow')
const degrees = (rad: unknown) => {
  const d = Math.round(((num(rad) * 180) / Math.PI) * 10) / 10
  return d ? d : undefined
}

export function importExcalidraw(scene: Scene, title: string): RawBoard {
  const board = emptyBoard(title)
  const id = idMaker('x')
  const live = scene.elements.filter((e) => e && typeof e === 'object' && !e.isDeleted)
  const byId = new Map(live.map((e) => [e.id, e]))
  // Text bound to a shape or an arrow is that shape's text or that arrow's label.
  const boundText = new Map<string, string>()
  for (const e of live) {
    if (e.type === 'text' && typeof e.containerId === 'string' && byId.has(e.containerId)) boundText.set(e.containerId, String(e.originalText ?? e.text ?? ''))
  }

  const els: RawElement[] = []
  for (const e of live) {
    const eid = id(e.id)
    const box = { x: num(e.x), y: num(e.y), w: Math.max(1, Math.abs(num(e.width, 1))), h: Math.max(1, Math.abs(num(e.height, 1))) }
    const common: Record<string, unknown> = {}
    if (Array.isArray(e.groupIds) && e.groupIds.length) common.groups = (e.groupIds as unknown[]).map((g) => id(`g:${g}`))
    if (e.locked === true) common.locked = true
    if (typeof e.opacity === 'number' && e.opacity < 100) common.opacity = Math.max(0, e.opacity / 100)
    if (typeof e.link === 'string' && hrefKind(e.link) === 'external') common.href = e.link
    if (typeof e.frameId === 'string' && byId.has(e.frameId)) common.parent = id(e.frameId)
    let el: RawElement | null = null
    switch (e.type) {
      case 'rectangle':
      case 'ellipse':
      case 'diamond': {
        const kind = e.type === 'rectangle' ? (e.roundness ? 'rounded' : 'rect') : e.type
        const hollow = !hexColor(e.backgroundColor)
        el = { id: eid, type: 'shape', kind, ...box, ...common, rotation: degrees(e.angle), text: boundText.get(e.id) }
        if (hollow) Object.assign(el, { hollow: true, stroke: ink(e.strokeColor) ?? 'ink' })
        else Object.assign(el, { color: fill(e.backgroundColor), stroke: ink(e.strokeColor) === 'ink' ? undefined : ink(e.strokeColor) })
        break
      }
      case 'text': {
        if (typeof e.containerId === 'string' && byId.has(e.containerId)) continue
        const align = e.textAlign === 'center' || e.textAlign === 'right' ? e.textAlign : undefined
        el = { id: eid, type: 'text', ...box, ...common, rotation: degrees(e.angle), text: String(e.originalText ?? e.text ?? ''), size: num(e.fontSize, 20), textAlign: align, color: ink(e.strokeColor) === 'ink' ? undefined : ink(e.strokeColor) }
        break
      }
      case 'arrow':
      case 'line': {
        const pts = (Array.isArray(e.points) ? e.points : []).filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2).map(([px, py]) => [num(e.x) + px, num(e.y) + py] as [number, number])
        if (pts.length < 2) continue
        const bound = (b: unknown) => {
          const target = (b as { elementId?: string } | null)?.elementId
          return target && byId.has(target) && !['arrow', 'line', 'text'].includes(byId.get(target)!.type) ? id(target) : undefined
        }
        const from = bound(e.startBinding) ?? pts[0]
        const to = bound(e.endBinding) ?? pts[pts.length - 1]
        const heads = e.type === 'line' ? ['none', 'none'] : [head(e.startArrowhead), head(e.endArrowhead)]
        // Elbow arrows are routed again here; their many corner points would only fight the router.
        const route = e.elbowed ? 'elbow' : e.roundness ? 'curve' : 'straight'
        el = {
          id: eid,
          type: 'arrow',
          ...common,
          from,
          to,
          route,
          bends: !e.elbowed && pts.length > 2 ? pts.slice(1, -1) : undefined,
          heads: heads[0] === 'none' && heads[1] === 'arrow' ? undefined : heads,
          dash: e.strokeStyle === 'dashed' || e.strokeStyle === 'dotted' ? true : undefined,
          color: ink(e.strokeColor) === 'ink' ? undefined : ink(e.strokeColor),
          width: num(e.strokeWidth, 2) === 2 ? undefined : num(e.strokeWidth, 2),
          label: boundText.get(e.id),
        }
        break
      }
      case 'freedraw': {
        const abs = (Array.isArray(e.points) ? e.points : []).filter((p): p is [number, number] => Array.isArray(p) && p.length >= 2).map(([px, py]) => [num(e.x) + px, num(e.y) + py])
        if (abs.length < 2) continue
        const x0 = Math.min(...abs.map((p) => p[0]))
        const y0 = Math.min(...abs.map((p) => p[1]))
        const pressures = Array.isArray(e.pressures) && !e.simulatePressure && e.pressures.length === abs.length ? (e.pressures as number[]).map((p) => Math.min(1, Math.max(0, num(p, 0.5)))) : undefined
        el = {
          id: eid,
          type: 'stroke',
          ...common,
          x: x0,
          y: y0,
          w: Math.max(1, Math.max(...abs.map((p) => p[0])) - x0),
          h: Math.max(1, Math.max(...abs.map((p) => p[1])) - y0),
          points: abs.flatMap(([px, py]) => [Math.round((px - x0) * 10) / 10, Math.round((py - y0) * 10) / 10]),
          pressure: pressures,
          color: ink(e.strokeColor) ?? 'ink',
          width: Math.max(1, num(e.strokeWidth, 2) * 1.5),
        }
        break
      }
      case 'image': {
        const file = typeof e.fileId === 'string' ? scene.files?.[e.fileId] : undefined
        const asset = dataUriAsset(file?.dataURL)
        if (!asset) continue
        board.assets[asset.id] ??= { mime: asset.mime, data: asset.data }
        el = { id: eid, type: 'image', ...box, ...common, rotation: degrees(e.angle), src: asset.id }
        break
      }
      case 'frame':
      case 'magicframe':
        el = { id: eid, type: 'container', ...box, ...common, title: typeof e.name === 'string' ? e.name : 'Frame' }
        delete el.parent
        break
      case 'embeddable':
      case 'iframe':
        if (typeof e.link === 'string' && hrefKind(e.link) === 'external') {
          el = { id: eid, type: 'link', ...box, ...common, title: e.link.replace(/^https?:\/\/(www\.)?/, '').split('/')[0], href: e.link }
        }
        break
      default:
        break
    }
    if (el) els.push(el)
  }
  for (const el of els) {
    for (const [k, v] of Object.entries(el)) if (v === undefined) delete el[k]
    board.elements[el.id] = el
  }
  board.pages[0].order = parentsFirst(
    els.map((e) => e.id),
    board.elements,
  )
  return board
}
