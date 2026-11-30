export type Camera = { x: number; y: number; z: number }
export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; w: number; h: number }

export const MIN_ZOOM = 0.1
export const MAX_ZOOM = 8
const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8]
const HISTORY_LIMIT = 50
const STEP_MS = 160
const JUMP_MS = 320

const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))

const same = (a: Camera, b: Camera) =>
  Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.z - b.z) < 1e-4

// A history entry also records which page it was on, so Go Back can switch page first.
type Stop = { cam: Camera; scope?: string }
export type HistoryScope = { current(): string | undefined; restore(scope: string): void }

// Screen point = world point * z + (x, y).
class CameraStore {
  private cam: Camera = { x: 0, y: 0, z: 1 }
  private size = { w: 0, h: 0 }
  private history: Stop[] = []
  private scope: HistoryScope | null = null
  private listeners = new Set<() => void>()
  private frame = 0
  private goal: Camera | null = null

  get(): Camera {
    return this.cam
  }

  get canGoBack(): boolean {
    return this.history.length > 0
  }

  // Where the camera is headed: the end of a move under way, or where it is.
  destination(): Camera {
    return this.goal ?? this.cam
  }

  get moving(): boolean {
    return this.goal !== null
  }

  viewport(): { w: number; h: number } {
    return this.size
  }

  setHistoryScope(scope: HistoryScope): void {
    this.scope = scope
  }

  clearHistory(): void {
    this.history = []
    this.emit()
  }

  // Moves at once, without history; used when a board opens or a page is first shown.
  show(target: Camera): void {
    this.stop()
    this.set({ ...target, z: clampZoom(target.z) })
  }

  // A camera that fits the rectangle, never zooming in past maxZoom.
  fitting(bounds: Rect | null, padding = 80, maxZoom = 1): Camera {
    if (!bounds) return this.framing(null, 1)
    const z = clampZoom(
      Math.min((this.size.w - padding * 2) / Math.max(bounds.w, 1), (this.size.h - padding * 2) / Math.max(bounds.h, 1), maxZoom),
    )
    return this.framing(bounds, z)
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  // Keeps the world point at the centre of the screen fixed when the window changes size.
  resize(w: number, h: number): void {
    const { x, y, z } = this.cam
    this.cam = this.size.w === 0 ? { x: w / 2, y: h / 2, z } : { x: x + (w - this.size.w) / 2, y: y + (h - this.size.h) / 2, z }
    this.size = { w, h }
    this.emit()
  }

  panBy(dx: number, dy: number): void {
    this.stop()
    this.set({ ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy })
  }

  zoomAt(p: Point, factor: number): void {
    this.stop()
    this.set(this.zoomedAround(p, this.cam.z * factor, this.cam))
  }

  zoomStep(direction: 1 | -1): void {
    const from = this.goal ?? this.cam
    const next =
      direction > 0
        ? (ZOOM_STEPS.find((s) => s > from.z + 1e-3) ?? MAX_ZOOM)
        : ([...ZOOM_STEPS].reverse().find((s) => s < from.z - 1e-3) ?? MIN_ZOOM)
    this.animateTo(this.zoomedAround(this.center(), next, from), STEP_MS)
  }

  zoomToActual(): void {
    this.jumpTo(this.zoomedAround(this.center(), 1, this.goal ?? this.cam))
  }

  centerOn(bounds: Rect | null): void {
    const { z } = this.goal ?? this.cam
    this.jumpTo(this.framing(bounds, z))
  }

  fit(bounds: Rect | null, padding = 80): void {
    this.jumpTo(this.fitting(bounds, padding))
  }

  back(): void {
    const previous = this.history.pop()
    if (!previous) return
    if (previous.scope !== undefined && previous.scope !== this.scope?.current()) {
      this.scope?.restore(previous.scope)
      this.show(previous.cam)
      return
    }
    this.animateTo(previous.cam, JUMP_MS)
  }

  // Flies to a target the way a map does: zoom out until both ends are in view,
  // travel, then zoom in. Recorded in history like any jump.
  flyTo(target: Camera, record = true): number {
    if (record) this.remember()
    const from = this.cam
    const c = this.center()
    const a = { x: (c.x - from.x) / from.z, y: (c.y - from.y) / from.z }
    const b = { x: (c.x - target.x) / target.z, y: (c.y - target.y) / target.z }
    const distance = Math.hypot(b.x - a.x, b.y - a.y)
    const l0 = Math.log(from.z)
    const l1 = Math.log(target.z)
    const span = Math.min(this.size.w, this.size.h) * 0.8
    const lMid = Math.min((l0 + l1) / 2, Math.log(clampZoom(span / Math.max(distance, 1))))
    // Quadratic in log-zoom through l0, lMid and l1.
    const q = 2 * lMid - (l0 + l1) / 2
    const duration = Math.min(1400, 520 + 220 * Math.log2(1 + distance / 600))
    this.run(target, duration, (e) => {
      const z = Math.exp((1 - e) * (1 - e) * l0 + 2 * e * (1 - e) * q + e * e * l1)
      return { x: c.x - (a.x + (b.x - a.x) * e) * z, y: c.y - (a.y + (b.y - a.y) * e) * z, z }
    }, (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2))
    return duration
  }

  private framing(bounds: Rect | null, z: number): Camera {
    const cx = bounds ? bounds.x + bounds.w / 2 : 0
    const cy = bounds ? bounds.y + bounds.h / 2 : 0
    return { x: this.size.w / 2 - cx * z, y: this.size.h / 2 - cy * z, z }
  }

  private center(): Point {
    return { x: this.size.w / 2, y: this.size.h / 2 }
  }

  private zoomedAround(p: Point, z: number, from: Camera): Camera {
    const nz = clampZoom(z)
    const k = nz / from.z
    return { x: p.x - (p.x - from.x) * k, y: p.y - (p.y - from.y) * k, z: nz }
  }

  // Jumps are remembered so Go Back can return to where you were.
  private jumpTo(target: Camera): void {
    if (same(this.goal ?? this.cam, target)) return
    this.remember()
    this.animateTo(target, JUMP_MS)
  }

  remember(): void {
    this.history.push({ cam: this.goal ?? this.cam, scope: this.scope?.current() })
    if (this.history.length > HISTORY_LIMIT) this.history.shift()
  }

  // Interpolates the world point under the screen centre and the log of the zoom,
  // so the view glides in a straight line instead of swinging around.
  private animateTo(target: Camera, duration: number): void {
    const from = this.cam
    const c = this.center()
    const a = { x: (c.x - from.x) / from.z, y: (c.y - from.y) / from.z }
    const b = { x: (c.x - target.x) / target.z, y: (c.y - target.y) / target.z }
    const za = Math.log(from.z)
    const zb = Math.log(target.z)
    this.run(target, duration, (e) => {
      const z = Math.exp(za + (zb - za) * e)
      return { x: c.x - (a.x + (b.x - a.x) * e) * z, y: c.y - (a.y + (b.y - a.y) * e) * z, z }
    }, (t) => 1 - (1 - t) ** 3)
  }

  private run(target: Camera, duration: number, at: (e: number) => Camera, ease: (t: number) => number): void {
    this.stop()
    const start = performance.now()
    this.goal = target
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      if (t >= 1) {
        this.frame = 0
        this.goal = null
        this.set(target)
        return
      }
      this.set(at(ease(t)))
      this.frame = requestAnimationFrame(tick)
    }
    this.frame = requestAnimationFrame(tick)
  }

  private stop(): void {
    if (this.frame) cancelAnimationFrame(this.frame)
    this.frame = 0
    this.goal = null
  }

  private set(cam: Camera): void {
    this.cam = cam
    this.emit()
  }

  private emit(): void {
    for (const fn of this.listeners) fn()
  }
}

export const camera = new CameraStore()
