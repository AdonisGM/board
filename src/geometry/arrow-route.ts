import type { Point, Rect } from './bounds'
import { pointsBounds } from './bounds'

export type Side = 'top' | 'right' | 'bottom' | 'left'
export type Route = 'elbow' | 'straight' | 'curve'

export type ArrowInput = {
  from: string | [number, number]
  to: string | [number, number]
  fromSide?: Side | 'auto'
  toSide?: Side | 'auto'
  route?: Route
  bends?: [number, number][]
}

export type ArrowPath = {
  d: string
  // Unit vectors pointing out of the line at each end, for drawing heads.
  startDir: Point
  endDir: Point
  start: Point
  end: Point
  label: Point
  bounds: Rect
  // The route as a polyline (curves are sampled), for hit testing.
  points: Point[]
}

const STUB = 24
const NORMALS: Record<Side, Point> = { top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 } }

type End = { point: Point; normal: Point | null }

const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

export function sideAnchor(r: Rect, side: Side): Point {
  switch (side) {
    case 'top':
      return { x: r.x + r.w / 2, y: r.y }
    case 'right':
      return { x: r.x + r.w, y: r.y + r.h / 2 }
    case 'bottom':
      return { x: r.x + r.w / 2, y: r.y + r.h }
    case 'left':
      return { x: r.x, y: r.y + r.h / 2 }
  }
}

// The side facing the given point, weighed by the box's proportions.
export function autoSide(r: Rect, toward: Point): Side {
  const c = center(r)
  const dx = (toward.x - c.x) / Math.max(r.w, 1)
  const dy = (toward.y - c.y) / Math.max(r.h, 1)
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'right' : 'left'
  return dy >= 0 ? 'bottom' : 'top'
}

function resolve(end: string | [number, number], box: (id: string) => Rect | null): Rect | Point | null {
  if (typeof end === 'string') return box(end)
  return { x: end[0], y: end[1] }
}

const isRect = (v: Rect | Point): v is Rect => 'w' in v

// `offset` moves the end along its side from the middle, so several arrows on one side do not meet in one point.
function endOf(target: Rect | Point, side: Side | 'auto' | undefined, toward: Point, offset = 0): End {
  if (!isRect(target)) return { point: target, normal: null }
  const s = side && side !== 'auto' ? side : autoSide(target, toward)
  const at = sideAnchor(target, s)
  const point = s === 'left' || s === 'right' ? { x: at.x, y: at.y + offset } : { x: at.x + offset, y: at.y }
  return { point, normal: NORMALS[s] }
}

const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k })
const unit = (from: Point, to: Point): Point => {
  const len = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return { x: (to.x - from.x) / len, y: (to.y - from.y) / len }
}
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01

// The plain right-angle path between two sides when there are no bends: one
// corner when it lies ahead of both ends; two, halfway across the gap, between
// sides that face each other; or around the outside when both point the same way.
function directElbow(start: End, end: End): Point[] | null {
  if (!start.normal || !end.normal) return null
  const s = start.point
  const e = end.point
  const ns = start.normal
  const ne = end.normal
  const across = (a: Point) => (ns.y === 0 ? a.x : a.y)
  const along = (a: Point) => (ns.y === 0 ? a.y : a.x)
  const at = (u: number, v: number): Point => (ns.y === 0 ? { x: u, y: v } : { x: v, y: u })
  const sign = ns.x + ns.y
  if ((ns.y === 0) === (ne.y === 0)) {
    // Sides that face each other, with room for both stubs between them.
    if (sign === -(ne.x + ne.y) && (across(e) - across(s)) * sign >= 2 * STUB) {
      if (Math.abs(along(e) - along(s)) < 0.5) return [s, e]
      const mid = (across(s) + across(e)) / 2
      return [s, at(mid, along(s)), at(mid, along(e)), e]
    }
    if (sign === ne.x + ne.y) {
      const out = sign > 0 ? Math.max(across(s), across(e)) + STUB : Math.min(across(s), across(e)) - STUB
      return [s, at(out, along(s)), at(out, along(e)), e]
    }
    return null
  }
  const corner = ns.y === 0 ? { x: e.x, y: s.y } : { x: s.x, y: e.y }
  const ahead = (p: Point, n: Point) => (corner.x - p.x) * n.x + (corner.y - p.y) * n.y > 0
  return ahead(s, ns) && ahead(e, ne) ? [s, corner, e] : null
}

// Right-angle path: leave and enter each box straight out of its side, pass
// through every bend, and turn corners alternately so segments stay orthogonal.
function elbowPoints(start: End, end: End, bends: Point[]): Point[] {
  const direct = bends.length ? null : directElbow(start, end)
  if (direct) return direct
  const waypoints = [start.point]
  if (start.normal) waypoints.push(add(start.point, start.normal, STUB))
  waypoints.push(...bends)
  if (end.normal) waypoints.push(add(end.point, end.normal, STUB))
  waypoints.push(end.point)

  const out: Point[] = [waypoints[0]]
  let horizontal = start.normal ? start.normal.y === 0 : Math.abs(waypoints[1].x - waypoints[0].x) >= Math.abs(waypoints[1].y - waypoints[0].y)
  for (let i = 1; i < waypoints.length; i++) {
    const prev = out[out.length - 1]
    const p = waypoints[i]
    if (prev.x !== p.x && prev.y !== p.y) {
      out.push(horizontal ? { x: p.x, y: prev.y } : { x: prev.x, y: p.y })
      horizontal = !horizontal
    } else {
      horizontal = prev.y === p.y
    }
    out.push(p)
  }
  return out.filter((p, i) => i === 0 || !same(p, out[i - 1]))
}

function pathLength(points: Point[]): number {
  let total = 0
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
  return total
}

function pointAlong(points: Point[], t: number): Point {
  let remaining = pathLength(points) * t
  for (let i = 1; i < points.length; i++) {
    const seg = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    if (remaining <= seg) {
      const k = seg ? remaining / seg : 0
      return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * k, y: points[i - 1].y + (points[i].y - points[i - 1].y) * k }
    }
    remaining -= seg
  }
  return points[points.length - 1]
}

function bezier(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const u = 1 - t
  return {
    x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
    y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
  }
}

// `offsets` moves each end along its side (see arrow-slots.ts).
export function routeArrow(arrow: ArrowInput, box: (id: string) => Rect | null, offsets: { from?: number; to?: number } = {}): ArrowPath | null {
  const fromTarget = resolve(arrow.from, box)
  const toTarget = resolve(arrow.to, box)
  if (!fromTarget || !toTarget) return null
  const bends = (arrow.bends ?? []).map(([x, y]) => ({ x, y }))
  const fromCenter = isRect(fromTarget) ? center(fromTarget) : fromTarget
  const toCenter = isRect(toTarget) ? center(toTarget) : toTarget
  const start = endOf(fromTarget, arrow.fromSide, bends[0] ?? toCenter, offsets.from)
  const end = endOf(toTarget, arrow.toSide, bends[bends.length - 1] ?? fromCenter, offsets.to)
  const route = arrow.route ?? 'elbow'

  if (route === 'curve') {
    const through = [start.point, ...bends, end.point]
    let d = `M${through[0].x} ${through[0].y}`
    const samples: Point[] = [through[0]]
    let firstC1 = through[0]
    let lastC2 = through[through.length - 1]
    for (let i = 0; i < through.length - 1; i++) {
      const p0 = through[i]
      const p1 = through[i + 1]
      const reach = Math.min(200, Math.max(24, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.4))
      // Ends leave along their side's normal; inner points follow a Catmull-Rom tangent.
      const t0 = i === 0 ? (start.normal ?? unit(p0, p1)) : unit(through[i - 1], p1)
      const t1 = i === through.length - 2 ? (end.normal ? { x: -end.normal.x, y: -end.normal.y } : unit(p0, p1)) : unit(p0, through[i + 2])
      const c1 = add(p0, t0, reach)
      const c2 = add(p1, t1, -reach)
      if (i === 0) firstC1 = c1
      if (i === through.length - 2) lastC2 = c2
      d += ` C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${p1.x} ${p1.y}`
      for (let k = 1; k <= 16; k++) samples.push(bezier(p0, c1, c2, p1, k / 16))
    }
    return {
      d,
      start: start.point,
      end: end.point,
      startDir: unit(firstC1, start.point),
      endDir: unit(lastC2, end.point),
      label: pointAlong(samples, 0.5),
      bounds: pointsBounds(samples, 12),
      points: samples,
    }
  }

  const points = route === 'straight' ? [start.point, ...bends, end.point] : elbowPoints(start, end, bends)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')
  return {
    d,
    start: points[0],
    end: points[points.length - 1],
    startDir: unit(points[1], points[0]),
    endDir: unit(points[points.length - 2], points[points.length - 1]),
    label: pointAlong(points, 0.5),
    bounds: pointsBounds(points, 12),
    points,
  }
}
