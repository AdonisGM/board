import { FILL_COLORS, INK_COLORS, TEXT_SIZES } from '../format/colors'
import type { Board, Element } from '../format/types'
import type { Rect } from '../geometry/bounds'
import { labelInsets, shapePath } from '../geometry/shapes'
import { routeOnBoard } from '../model/arrow-slots'
import { camera } from '../model/camera'
import { assetUrl } from './assets'
import { drawnSize } from './drawn'

// Zoomed far out over a big board, the browser spends tens of milliseconds a
// frame painting thousands of DOM elements. The scene then hides them and draws
// this simpler picture on one canvas instead: the same shapes, colours, arrows
// and pictures, with words as soft bars (as the DOM shows them that far out).

export type FarEntry = { id: string; el: Element; bounds: Rect | null }

type Palette = {
  fill: Record<string, string>
  ink: Record<string, string>
  onFill: string
  surface: string
  surface2: string
  line: string
  accent: string
}

// What an element draws, worked out once and kept until it changes.
type Drawing = { outline?: Path2D; detail?: Path2D; line?: Path2D }

const sizeOf = (size: unknown) => (typeof size === 'number' ? size : (TEXT_SIZES[size as keyof typeof TEXT_SIZES] ?? TEXT_SIZES.body))
const plain = (text: string) => text.replace(/[*_`#>]/g, '').replace(/^\s*([-+]|\d+\.)\s+/gm, '')

export type FarView = {
  draw(board: Board, entries: FarEntry[], matches: Set<string>): void
  clear(): void
  forget(id: string): void
  forgetAll(): void
}

export function createFarView(world: HTMLElement, redraw: () => void): FarView {
  const canvas = document.createElement('canvas')
  canvas.className = 'board-far'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.hidden = true
  world.after(canvas)
  const g = canvas.getContext('2d')!
  let shown = false

  // Colours come from the theme's tokens, read again when the theme changes.
  let palette: Palette | null = null
  let theme = ''
  const colors = (): Palette => {
    const now = document.documentElement.dataset.theme ?? ''
    if (palette && now === theme) return palette
    theme = now
    const css = getComputedStyle(world)
    const v = (name: string) => css.getPropertyValue(name).trim()
    palette = {
      fill: Object.fromEntries(FILL_COLORS.map((c) => [c, v(`--fill-${c}`)])),
      ink: Object.fromEntries(INK_COLORS.map((c) => [c, v(`--ink-${c}`)])),
      onFill: v('--on-fill'),
      surface: v('--el-surface'),
      surface2: v('--el-surface-2'),
      line: v('--el-line'),
      accent: v('--el-accent'),
    }
    return palette
  }
  new MutationObserver(() => shown && redraw()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  const drawings = new Map<string, Drawing>()
  const images = new Map<string, HTMLImageElement>()
  const imageOf = (src: string) => {
    let img = images.get(src)
    if (!img) {
      img = new Image()
      const url = assetUrl(src)
      if (url) {
        img.onload = () => shown && redraw()
        img.src = url
      }
      images.set(src, img)
    }
    return img.complete && img.naturalWidth ? img : null
  }

  const fillOf = (p: Palette, c: string | undefined, fallback: string) => (c?.startsWith('#') ? c : (p.fill[c ?? fallback] ?? p.fill[fallback]))
  const inkOf = (p: Palette, c: string | undefined) => (c?.startsWith('#') ? c : (p.ink[c ?? 'ink'] ?? p.ink.ink))

  // Bars standing for lines of words in a box: as many as the words would take.
  function bars(x: number, y: number, w: number, h: number, text: string, size: number, align: string, top: boolean, color: string) {
    const lineHeight = size * 1.4
    const paragraphs = plain(text).split('\n').filter((l) => l.trim())
    const perLine = Math.max(1, w / (size * 0.52))
    const rows: number[] = []
    for (const p of paragraphs) {
      let left = p.length
      while (left > 0 && rows.length < Math.max(1, Math.floor(h / lineHeight))) {
        rows.push(Math.min(1, left / perLine))
        left -= perLine
      }
    }
    if (!rows.length) return
    const total = rows.length * lineHeight
    let cy = top ? y : y + (h - total) / 2
    g.fillStyle = color
    for (const k of rows) {
      const bw = Math.max(size, w * k)
      const bx = align === 'center' ? x + (w - bw) / 2 : align === 'right' ? x + w - bw : x
      g.fillRect(bx, cy + lineHeight * 0.28, bw, size * 0.62)
      cy += lineHeight
    }
  }

  function element(board: Board, el: Element, p: Palette, hair: number) {
    let d = drawings.get(el.id)
    if (!d) {
      d = {}
      if (el.type === 'shape') {
        const path = shapePath(el.kind, el.w, el.h)
        d.outline = new Path2D(path.outline)
        if (path.detail) d.detail = new Path2D(path.detail)
      } else if (el.type === 'arrow') {
        const route = routeOnBoard(board, el)
        if (route) d.line = new Path2D(route.d)
      } else if (el.type === 'stroke' && el.points.length >= 4) {
        const line = new Path2D()
        line.moveTo(el.x + el.points[0], el.y + el.points[1])
        for (let i = 2; i < el.points.length; i += 2) line.lineTo(el.x + el.points[i], el.y + el.points[i + 1])
        d.line = line
      }
      drawings.set(el.id, d)
    }
    const round = (x: number, y: number, w: number, h: number, r: number) => {
      g.beginPath()
      g.roundRect(x, y, w, h, r)
    }
    switch (el.type) {
      case 'shape': {
        const note = el.kind === 'note'
        g.save()
        g.translate(el.x, el.y)
        if (!el.hollow) {
          g.fillStyle = fillOf(p, el.color, note ? 'yellow' : 'white')
          g.fill(d.outline!)
        }
        if (el.stroke || el.hollow) {
          g.strokeStyle = inkOf(p, el.stroke)
          g.lineWidth = Math.max(1.5, hair)
          g.stroke(d.outline!)
        }
        if (d.detail) {
          g.strokeStyle = el.stroke ? inkOf(p, el.stroke) : 'rgba(31, 33, 36, 0.35)'
          g.lineWidth = Math.max(1.5, hair)
          g.stroke(d.detail)
        }
        g.restore()
        if (el.text) {
          const inset = labelInsets(el.kind, el.w, el.h)
          g.globalAlpha *= 0.4
          bars(el.x + inset.left, el.y + inset.top + (note ? 4 : 0), el.w - inset.left - inset.right, el.h - inset.top - inset.bottom, el.text, sizeOf(el.size), el.textAlign ?? (note ? 'left' : 'center'), note, el.hollow ? inkOf(p, undefined) : p.onFill)
        }
        break
      }
      case 'text': {
        const box = drawnSize(el)
        g.globalAlpha *= 0.4
        bars(el.x, el.y, el.wrap ?? box.w, box.h, el.text, sizeOf(el.size), el.textAlign ?? 'left', true, inkOf(p, el.color))
        break
      }
      case 'container': {
        const color = fillOf(p, el.color, 'grey')
        round(el.x, el.y, el.w, el.h, 12)
        g.fillStyle = color
        const alpha = g.globalAlpha
        g.globalAlpha = alpha * 0.09
        g.fill()
        g.globalAlpha = alpha * 0.45
        g.strokeStyle = color
        g.lineWidth = Math.max(1.5, hair * 0.6)
        g.stroke()
        g.globalAlpha = alpha * 0.45
        g.fillStyle = inkOf(p, undefined)
        g.fillRect(el.x + 2, el.y - 20, Math.min(el.w, Math.max(24, el.title.length * 7)), 9)
        break
      }
      case 'arrow':
        if (!d.line) break
        g.strokeStyle = inkOf(p, el.color)
        g.lineWidth = Math.max(el.width ?? 2, hair)
        if (el.dash) g.setLineDash([6, 5])
        g.stroke(d.line)
        g.setLineDash([])
        break
      case 'stroke':
        if (!d.line) break
        g.strokeStyle = inkOf(p, el.color)
        g.lineWidth = Math.max(el.width ?? 2, hair)
        g.lineCap = 'round'
        g.lineJoin = 'round'
        g.stroke(d.line)
        break
      case 'image': {
        const img = imageOf(el.src)
        if (img) {
          // Covers the box, as the picture does on the board.
          const k = Math.max(el.w / img.naturalWidth, el.h / img.naturalHeight)
          const sw = el.w / k
          const sh = el.h / k
          g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, el.x, el.y, el.w, el.h)
        } else {
          g.fillStyle = p.surface2
          g.fillRect(el.x, el.y, el.w, el.h)
        }
        break
      }
      case 'table': {
        const box = drawnSize(el)
        round(el.x, el.y, el.w, box.h, 8)
        g.fillStyle = p.surface
        g.fill()
        g.fillStyle = p.surface2
        g.fillRect(el.x, el.y, el.w, Math.min(box.h, 36))
        g.strokeStyle = p.line
        g.lineWidth = Math.max(1, hair)
        g.stroke()
        break
      }
      case 'html':
        round(el.x, el.y, el.w, el.h, 8)
        g.fillStyle = '#fff'
        g.fill()
        break
      case 'link':
        round(el.x, el.y, el.w, el.h, 10)
        g.fillStyle = p.surface
        g.fill()
        g.strokeStyle = p.line
        g.lineWidth = Math.max(1, hair)
        g.stroke()
        g.globalAlpha *= 0.4
        bars(el.x + 52, el.y + 14, el.w - 66, el.h - 28, `${el.title}\n${el.href}`, 13, 'left', false, inkOf(p, undefined))
        break
      case 'sticker':
        g.beginPath()
        g.arc(el.x + el.w / 2, el.y + el.h / 2, el.w / 2, 0, Math.PI * 2)
        g.fillStyle = p.fill.yellow
        g.fill()
        break
    }
  }

  return {
    draw(board, entries, matches) {
      const { clientWidth: w, clientHeight: h } = canvas.parentElement!
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr)
        canvas.height = Math.round(h * dpr)
      }
      shown = true
      canvas.hidden = false
      const { x: cx, y: cy, z } = camera.get()
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.setTransform(z * dpr, 0, 0, z * dpr, cx * dpr, cy * dpr)
      // In world units: what is on screen, and one screen pixel (so thin lines stay visible).
      const view = { x: -cx / z, y: -cy / z, w: w / z, h: h / z }
      const hair = 1 / z
      const p = colors()
      for (const { id, el, bounds } of entries) {
        if (!bounds || bounds.x > view.x + view.w || bounds.y > view.y + view.h || bounds.x + bounds.w < view.x || bounds.y + bounds.h < view.y) continue
        g.save()
        g.globalAlpha = el.opacity ?? 1
        if (el.rotation && el.type !== 'arrow') {
          const mx = el.x + el.w / 2
          const my = el.y + el.h / 2
          g.translate(mx, my)
          g.rotate((el.rotation * Math.PI) / 180)
          g.translate(-mx, -my)
        }
        element(board, el, p, hair)
        g.restore()
        // Search matches keep their highlight.
        if (matches.has(id)) {
          g.strokeStyle = p.accent
          g.lineWidth = 3 * hair
          g.strokeRect(bounds.x - 4 * hair, bounds.y - 4 * hair, bounds.w + 8 * hair, bounds.h + 8 * hair)
        }
      }
    },
    clear() {
      if (!shown) return
      shown = false
      canvas.hidden = true
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, canvas.width, canvas.height)
    },
    forget(id) {
      drawings.delete(id)
    },
    forgetAll() {
      drawings.clear()
      images.clear()
    },
  }
}
