import type { Camera } from '../model/camera'

const STEP = 24
const MAJOR_EVERY = 8
const MIN_GAP = 12
const FADE_RANGE = 6
const RADIUS = 1

export type GridColors = { minor: string; major: string }

// When zoomed out, the world step doubles so dots never sit closer than MIN_GAP
// on screen. The finer level fades out first, so density changes without a pop.
// Each dot is drawn once, in the bucket of its strongest role, so overlapping
// levels never darken a dot.
export function drawGrid(ctx: CanvasRenderingContext2D, cam: Camera, w: number, h: number, colors: GridColors): void {
  ctx.clearRect(0, 0, w, h)

  const base = STEP * cam.z
  const level = Math.max(0, Math.ceil(Math.log2(MIN_GAP / base)))
  const gap = base * 2 ** level
  const fade = Math.min(1, Math.max(0, (gap - MIN_GAP) / FADE_RANGE))

  const minor = new Path2D()
  const minorFading = new Path2D()
  const major = new Path2D()
  const majorFading = new Path2D()
  const add = (path: Path2D, x: number, y: number) => {
    path.moveTo(x + RADIUS, y)
    path.arc(x, y, RADIUS, 0, Math.PI * 2)
  }

  const i0 = Math.ceil(-cam.x / gap)
  const i1 = Math.floor((w - cam.x) / gap)
  const j0 = Math.ceil(-cam.y / gap)
  const j1 = Math.floor((h - cam.y) / gap)

  for (let i = i0; i <= i1; i++) {
    const x = cam.x + i * gap
    for (let j = j0; j <= j1; j++) {
      const y = cam.y + j * gap
      if (i % (MAJOR_EVERY * 2) === 0 && j % (MAJOR_EVERY * 2) === 0) add(major, x, y)
      else if (i % MAJOR_EVERY === 0 && j % MAJOR_EVERY === 0) add(majorFading, x, y)
      else if (i % 2 === 0 && j % 2 === 0) add(minor, x, y)
      else if (fade > 0) add(minorFading, x, y)
    }
  }

  ctx.fillStyle = colors.minor
  ctx.globalAlpha = 1
  ctx.fill(minor)
  ctx.globalAlpha = fade
  ctx.fill(minorFading)
  ctx.globalAlpha = 1 - fade
  ctx.fill(majorFading)

  ctx.fillStyle = colors.major
  ctx.globalAlpha = fade
  ctx.fill(majorFading)
  ctx.globalAlpha = 1
  ctx.fill(major)
}
