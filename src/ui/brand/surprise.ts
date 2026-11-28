import { camera } from '../../model/camera'
import { t } from '../i18n'
import { toast } from '../notices'
import { createBrandMark } from './brand'

// The logo is a toy: each click plays the next surprise, and five quick clicks
// throw a party. Everything is drawn on a passing overlay and never touches the board.

const FILLS = ['yellow', 'peach', 'pink', 'green', 'blue', 'purple']
const EMOJI = ['🎉', '✨', '💛', '🌟', '🎈', '🍀', '🦄', '🍩', '🚀', '😺', '🌈', '🫶']
const PARTY_CLICKS = 5
const PARTY_WINDOW = 1600
// The overlay never draws sharper than this; it covers the whole screen, and every extra pixel costs.
const MAX_DPR = 1.5
const SPRITE = 64

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  spin: number
  angle: number
  size: number
  color?: string
  emoji?: string
  born: number
  life: number
  round?: boolean
}

type Ripple = { x: number; y: number; born: number; colors: string[] }

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

let canvas: HTMLCanvasElement | null = null
let ctx: CanvasRenderingContext2D | null = null
let dpr = 1

// Colour emoji are slow to draw as text, so each one is drawn once into a small bitmap and reused.
const sprites = new Map<string, HTMLCanvasElement>()
function sprite(emoji: string): HTMLCanvasElement {
  let s = sprites.get(emoji)
  if (s) return s
  s = document.createElement('canvas')
  s.width = s.height = SPRITE
  const g = s.getContext('2d')!
  g.font = `${SPRITE * 0.8}px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(emoji, SPRITE / 2, SPRITE / 2 + SPRITE * 0.04)
  sprites.set(emoji, s)
  return s
}
let particles: Particle[] = []
let ripples: Ripple[] = []
let frame = 0

function ensureCanvas(): CanvasRenderingContext2D {
  if (canvas && ctx) return ctx
  canvas = document.createElement('canvas')
  canvas.className = 'ui-surprise'
  canvas.setAttribute('aria-hidden', 'true')
  document.body.append(canvas)
  ctx = canvas.getContext('2d')!
  resize()
  return ctx
}

function resize(): void {
  if (!canvas || !ctx) return
  dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
  canvas.width = Math.round(innerWidth * dpr)
  canvas.height = Math.round(innerHeight * dpr)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
}

function start(): void {
  ensureCanvas()
  if (!frame) frame = requestAnimationFrame(tick)
}

function tick(now: number): void {
  frame = 0
  const c = ctx!
  c.clearRect(0, 0, innerWidth, innerHeight)
  ripples = ripples.filter((r) => drawRipple(c, r, now))
  particles = particles.filter((p) => drawParticle(c, p, now))
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.globalAlpha = 1
  if (particles.length || ripples.length) {
    frame = requestAnimationFrame(tick)
    return
  }
  canvas?.remove()
  canvas = null
  ctx = null
}

function drawParticle(c: CanvasRenderingContext2D, p: Particle, now: number): boolean {
  const age = now - p.born
  if (age < 0) return true
  if (age > p.life || p.y > innerHeight + 60) return false
  p.vy += p.emoji ? 0.12 : 0.22
  p.vx *= 0.985
  p.vy *= p.emoji ? 0.995 : 0.985
  p.x += p.vx
  p.y += p.vy
  p.angle += p.spin
  c.globalAlpha = Math.min(1, (p.life - age) / 400)
  const cos = Math.cos(p.angle) * dpr
  const sin = Math.sin(p.angle) * dpr
  c.setTransform(cos, sin, -sin, cos, p.x * dpr, p.y * dpr)
  if (p.emoji) {
    c.drawImage(sprite(p.emoji), -p.size / 2, -p.size / 2, p.size, p.size)
  } else {
    c.fillStyle = p.color!
    if (p.round) {
      c.beginPath()
      c.arc(0, 0, p.size / 2, 0, Math.PI * 2)
      c.fill()
    } else {
      // A strip that flutters: its width swings as it turns.
      c.scale(1, Math.cos(p.angle * 2.3))
      c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
    }
  }
  return true
}

// A wave that runs out from a point across the dot grid, lighting dots in the board's colours.
function drawRipple(c: CanvasRenderingContext2D, r: Ripple, now: number): boolean {
  const age = now - r.born
  const radius = age * 1.3
  const band = 110
  const far = Math.hypot(Math.max(r.x, innerWidth - r.x), Math.max(r.y, innerHeight - r.y))
  if (radius - band > far) return false
  const cam = camera.get()
  const base = 24 * cam.z
  const gap = base * 2 ** Math.max(0, Math.ceil(Math.log2(12 / base)))
  const colors = r.colors
  // Dots are gathered into one path per colour and brightness step, so a frame is a few dozen fills.
  const LEVELS = 5
  const paths = colors.map(() => Array.from({ length: LEVELS }, () => new Path2D()))
  const outer = radius + band
  const inner = Math.max(0, radius - band)
  const i0 = Math.max(Math.ceil(-cam.x / gap), Math.ceil((r.x - outer - cam.x) / gap))
  const i1 = Math.min(Math.floor((innerWidth - cam.x) / gap), Math.floor((r.x + outer - cam.x) / gap))
  const jMin = Math.ceil(-cam.y / gap)
  const jMax = Math.floor((innerHeight - cam.y) / gap)
  const visit = (x: number, from: number, to: number) => {
    const j0 = Math.max(jMin, Math.ceil((from - cam.y) / gap))
    const j1 = Math.min(jMax, Math.floor((to - cam.y) / gap))
    for (let j = j0; j <= j1; j++) {
      const y = cam.y + j * gap
      const k = 1 - Math.abs(Math.hypot(x - r.x, y - r.y) - radius) / band
      if (k <= 0) continue
      const hue = Math.floor(((Math.atan2(y - r.y, x - r.x) + Math.PI) / (Math.PI * 2)) * colors.length * 2) % colors.length
      const level = Math.min(LEVELS - 1, Math.floor(k * LEVELS))
      const size = 1 + 2.6 * ((level + 0.5) / LEVELS)
      paths[hue][level].moveTo(x + size, y)
      paths[hue][level].arc(x, y, size, 0, Math.PI * 2)
    }
  }
  // Only the ring is visited: for each column, the dots above and below the wave's hollow middle.
  for (let i = i0; i <= i1; i++) {
    const x = cam.x + i * gap
    const dx = Math.abs(x - r.x)
    if (dx > outer) continue
    const yOut = Math.sqrt(outer * outer - dx * dx)
    const yIn = dx < inner ? Math.sqrt(inner * inner - dx * dx) : 0
    visit(x, r.y - yOut, r.y - yIn)
    visit(x, r.y + yIn + (yIn ? 0 : gap / 2), r.y + yOut)
  }
  const fade = Math.max(0, 1 - radius / (far + band))
  paths.forEach((byLevel, hue) => {
    c.fillStyle = colors[hue]
    byLevel.forEach((path, level) => {
      c.globalAlpha = ((level + 0.5) / LEVELS) * fade
      c.fill(path)
    })
  })
  c.globalAlpha = 1
  return true
}

function confetti(from: DOMRect, count = 110): void {
  const now = performance.now()
  const colors = [...FILLS.map((f) => css(`--fill-${f}`)), css('--ink-terracotta'), css('--ink-blue')]
  const x = from.left + from.width / 2
  const y = from.top + from.height / 2
  for (let i = 0; i < count; i++) {
    // The logo sits in the top-left corner, so the burst opens towards the board.
    const angle = (-15 + Math.random() * 120) * (Math.PI / 180)
    const speed = 5 + Math.random() * 11
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 3,
      spin: (Math.random() - 0.5) * 0.4,
      angle: Math.random() * Math.PI,
      size: 6 + Math.random() * 7,
      color: colors[i % colors.length],
      round: Math.random() < 0.25,
      born: now + Math.random() * 60,
      life: 1800 + Math.random() * 900,
    })
  }
  start()
}

function shower(count = 28): void {
  const now = performance.now()
  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * innerWidth,
      y: -40 - Math.random() * 80,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 1 + Math.random() * 2,
      spin: (Math.random() - 0.5) * 0.08,
      angle: (Math.random() - 0.5) * 0.6,
      size: 22 + Math.random() * 16,
      emoji: EMOJI[Math.floor(Math.random() * EMOJI.length)],
      born: now + Math.random() * 1600,
      life: 4200,
    })
  }
  start()
}

function ripple(from: DOMRect): void {
  // Colours are read once; reading styles on every frame would force the page to recalculate them.
  ripples.push({ x: from.left + from.width / 2, y: from.top + from.height / 2, born: performance.now(), colors: FILLS.map((f) => css(`--fill-${f}`)) })
  start()
}

let lastLine = -1
function message(lines: readonly string[]): void {
  let i = Math.floor(Math.random() * lines.length)
  if (i === lastLine) i = (i + 1) % lines.length
  lastLine = i
  toast(lines[i])
}

// Restarts a CSS animation even when it is already running.
function replay(el: Element, className: string): void {
  el.classList.remove(className)
  void (el as HTMLElement).offsetWidth
  el.classList.add(className)
}

export function createBrandButton(): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'ui-brand-btn'
  button.setAttribute('aria-label', 'AdonisGM')
  const mark = createBrandMark()
  mark.removeAttribute('role')
  mark.removeAttribute('aria-label')
  mark.setAttribute('aria-hidden', 'true')
  button.append(mark)

  let next = 0
  let clicks: number[] = []
  button.addEventListener('click', () => {
    const now = performance.now()
    clicks = [...clicks.filter((at) => now - at < PARTY_WINDOW), now]
    const from = button.getBoundingClientRect()
    if (reducedMotion()) {
      message(t.surprise.lines)
      return
    }
    replay(button, 'is-spinning')
    if (clicks.length >= PARTY_CLICKS) {
      clicks = []
      confetti(from, 160)
      ripple(from)
      shower(36)
      const ui = document.querySelector('.ui')
      if (ui) replay(ui, 'is-party')
      toast(t.surprise.party)
      return
    }
    const surprises = [() => confetti(from), () => ripple(from), () => shower(), () => message(t.surprise.lines)]
    surprises[next % surprises.length]()
    next++
  })
  window.addEventListener('resize', resize)
  return button
}
