// SVG paths for every shape kind, in the element's own box (0, 0, w, h).
// `outline` is filled and stroked; `detail` is stroked only (rims, folds).

export type ShapePath = { outline: string; detail?: string }

const r2 = (n: number) => Math.round(n * 100) / 100

function roundedRect(w: number, h: number, r: number): string {
  const k = Math.max(0, Math.min(r, w / 2, h / 2))
  return `M${k} 0H${w - k}A${k} ${k} 0 0 1 ${w} ${k}V${h - k}A${k} ${k} 0 0 1 ${w - k} ${h}H${k}A${k} ${k} 0 0 1 0 ${h - k}V${k}A${k} ${k} 0 0 1 ${k} 0Z`
}

const polygon = (points: [number, number][]) => `M${points.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L')}Z`

export function shapePath(kind: string, w: number, h: number): ShapePath {
  switch (kind) {
    case 'rect':
      return { outline: `M0 0H${w}V${h}H0Z` }
    case 'rounded':
      return { outline: roundedRect(w, h, Math.min(16, Math.min(w, h) / 4)) }
    case 'note':
      return { outline: roundedRect(w, h, 6) }
    case 'pill':
      return { outline: roundedRect(w, h, Math.min(w, h) / 2) }
    case 'ellipse':
      return { outline: `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 1 0 ${h / 2}Z` }
    case 'diamond':
      return { outline: polygon([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) }
    case 'hexagon': {
      const i = Math.min(w * 0.22, h * 0.5)
      return { outline: polygon([[i, 0], [w - i, 0], [w, h / 2], [w - i, h], [i, h], [0, h / 2]]) }
    }
    case 'parallelogram': {
      const s = Math.min(w * 0.2, h * 0.6)
      return { outline: polygon([[s, 0], [w, 0], [w - s, h], [0, h]]) }
    }
    case 'database': {
      const ry = Math.min(h * 0.14, w * 0.18)
      return {
        outline: `M0 ${ry}A${w / 2} ${ry} 0 0 1 ${w} ${ry}V${h - ry}A${w / 2} ${ry} 0 0 1 0 ${h - ry}Z`,
        detail: `M0 ${ry}A${w / 2} ${ry} 0 0 0 ${w} ${ry}`,
      }
    }
    case 'queue': {
      const rx = Math.min(w * 0.12, h * 0.25)
      return {
        outline: `M${rx} 0H${w - rx}A${rx} ${h / 2} 0 0 1 ${w - rx} ${h}H${rx}A${rx} ${h / 2} 0 0 1 ${rx} 0Z`,
        detail: `M${w - rx} 0A${rx} ${h / 2} 0 0 0 ${w - rx} ${h}`,
      }
    }
    case 'document': {
      const wave = Math.min(h * 0.12, 14)
      return {
        outline: `M0 0H${w}V${h - wave}C${w * 0.75} ${h - wave * 2.6} ${w * 0.25} ${h + wave * 0.6} 0 ${h - wave}Z`,
      }
    }
    case 'cloud': {
      // Five bumps on an ellipse-like frame, scaled to the box.
      const p = (x: number, y: number) => `${r2(x * w)} ${r2(y * h)}`
      const a = (rx: number, ry: number, x: number, y: number) => `A${r2(rx * w)} ${r2(ry * h)} 0 0 1 ${p(x, y)}`
      return {
        outline: `M${p(0.22, 0.86)}${a(0.17, 0.2, 0.16, 0.42)}${a(0.2, 0.26, 0.42, 0.16)}${a(0.2, 0.24, 0.74, 0.22)}${a(0.17, 0.22, 0.88, 0.62)}${a(0.14, 0.18, 0.76, 0.86)}Z`,
      }
    }
    case 'person': {
      const r = Math.min(w, h) * 0.2
      const cx = w / 2
      const headY = r + 2
      const body = Math.min(h - (headY + r + 6), h * 0.55)
      const top = h - body
      const sw = Math.min(w * 0.42, body * 0.9)
      return {
        outline:
          `M${cx - r} ${headY}A${r} ${r} 0 1 1 ${cx + r} ${headY}A${r} ${r} 0 1 1 ${cx - r} ${headY}Z` +
          `M${cx - sw} ${h}V${top + sw * 0.6}A${sw} ${sw * 0.6} 0 0 1 ${cx + sw} ${top + sw * 0.6}V${h}Z`,
      }
    }
    default:
      return { outline: `M0 0H${w}V${h}H0Z` }
  }
}

// Where a label sits inside each kind, as insets from the box, so text stays inside the visible shape.
export function labelInsets(kind: string, w: number, h: number): { top: number; right: number; bottom: number; left: number } {
  switch (kind) {
    case 'diamond':
      return { top: h * 0.22, right: w * 0.22, bottom: h * 0.22, left: w * 0.22 }
    case 'hexagon':
      return { top: 8, right: w * 0.18, bottom: 8, left: w * 0.18 }
    case 'parallelogram':
      return { top: 8, right: w * 0.12, bottom: 8, left: w * 0.12 }
    case 'ellipse':
    case 'cloud':
      return { top: h * 0.16, right: w * 0.14, bottom: h * 0.16, left: w * 0.14 }
    case 'database':
      return { top: Math.min(h * 0.28, w * 0.36), right: 10, bottom: 8, left: 10 }
    case 'document':
      return { top: 8, right: 12, bottom: Math.min(h * 0.18, 20), left: 12 }
    case 'person': {
      // Same proportions as the body in shapePath, so the label stays on the filled part.
      const r = Math.min(w, h) * 0.2
      const body = Math.min(h - (2 * r + 8), h * 0.55)
      const side = Math.max(6, w / 2 - Math.min(w * 0.42, body * 0.9) + 6)
      return { top: h - body * 0.72, right: side, bottom: 4, left: side }
    }
    default:
      return { top: 10, right: 12, bottom: 10, left: 12 }
  }
}
