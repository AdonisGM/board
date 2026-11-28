// A small toy in the dot grid: a quick sweep of the pointer pushes nearby dots
// aside, and they spring back. Each fast move leaves an impulse; a dot's offset
// is the sum of the impulses near it, each fading as a damped spring.

const MIN_SPEED = 1.1 // px/ms before the dots notice
const RADIUS = 130
const MAX_PUSH = 30
const LIFE = 1600
const EVERY = 24 // ms between impulses
const MAX_IMPULSES = 18

type Impulse = { x: number; y: number; vx: number; vy: number; push: number; at: number }

export type Field = {
  // The box the impulses can reach, for a quick skip of far dots.
  x0: number
  y0: number
  x1: number
  y1: number
  // Adds the offset at (x, y) to out.
  at(x: number, y: number, out: { x: number; y: number }): void
}

export function createMagnet() {
  let impulses: Impulse[] = []
  let last: { x: number; y: number; t: number } | null = null
  let lastImpulse = 0

  return {
    move(x: number, y: number, t: number): boolean {
      const prev = last
      last = { x, y, t }
      if (!prev || t <= prev.t) return false
      const dx = x - prev.x
      const dy = y - prev.y
      const dist = Math.hypot(dx, dy)
      const speed = dist / (t - prev.t)
      if (speed < MIN_SPEED || t - lastImpulse < EVERY) return false
      lastImpulse = t
      impulses.push({ x, y, vx: dx / dist, vy: dy / dist, push: Math.min(MAX_PUSH, speed * 10), at: t })
      if (impulses.length > MAX_IMPULSES) impulses.shift()
      return true
    },
    leave(): void {
      last = null
    },
    // The field at time `now`, or null once every dot has settled.
    field(now: number): Field | null {
      impulses = impulses.filter((i) => now - i.at < LIFE)
      if (!impulses.length) return null
      const live = impulses.map((i) => {
        const age = now - i.at
        // A damped spring: out, a little past home, then still.
        return { ...i, k: Math.exp(-age / 420) * Math.cos(age / 140) }
      })
      return {
        x0: Math.min(...live.map((i) => i.x)) - RADIUS,
        y0: Math.min(...live.map((i) => i.y)) - RADIUS,
        x1: Math.max(...live.map((i) => i.x)) + RADIUS,
        y1: Math.max(...live.map((i) => i.y)) + RADIUS,
        at(x, y, out) {
          for (const i of live) {
            const dx = x - i.x
            const dy = y - i.y
            const d = Math.hypot(dx, dy)
            if (d >= RADIUS || d < 0.01) continue
            const fall = (1 - d / RADIUS) ** 1.5 * i.push * i.k
            // Away from the pointer, with a little wake in the direction it went.
            out.x += (dx / d + i.vx * 0.5) * fall
            out.y += (dy / d + i.vy * 0.5) * fall
          }
        },
      }
    },
  }
}
