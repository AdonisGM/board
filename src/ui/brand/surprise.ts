import { camera } from '../../model/camera'
import { t } from '../i18n'
import { toast } from '../notices'
import { createBrandMark } from './brand'
import { openCredits } from './credits'
import { firstClickToday, seasonOn, type Season } from './seasons'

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
  // A ready-drawn picture: a blossom or a snowflake.
  image?: HTMLCanvasElement
  gravity?: number
  // Phase of a slow side-to-side drift, for things that float down.
  sway?: number
  // How much speed is kept each frame; 1 keeps it all, for things that glide.
  drag?: number
  // Turns the particle to face where it flies, plus this angle (for a paper plane).
  heading?: number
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
// A five-petal blossom, like hoa mai (yellow) or hoa đào (pink).
const blossoms = new Map<string, HTMLCanvasElement>()
function blossom(color: string): HTMLCanvasElement {
  let s = blossoms.get(color)
  if (s) return s
  s = document.createElement('canvas')
  s.width = s.height = SPRITE
  const g = s.getContext('2d')!
  g.translate(SPRITE / 2, SPRITE / 2)
  g.fillStyle = color
  for (let i = 0; i < 5; i++) {
    g.rotate((Math.PI * 2) / 5)
    g.beginPath()
    g.ellipse(0, -SPRITE * 0.2, SPRITE * 0.14, SPRITE * 0.22, 0, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = '#c0392b'
  g.beginPath()
  g.arc(0, 0, SPRITE * 0.07, 0, Math.PI * 2)
  g.fill()
  blossoms.set(color, s)
  return s
}

let flake: HTMLCanvasElement | null = null
function snowflake(): HTMLCanvasElement {
  if (flake) return flake
  flake = document.createElement('canvas')
  flake.width = flake.height = SPRITE
  const g = flake.getContext('2d')!
  const glow = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2)
  glow.addColorStop(0, 'rgba(255,255,255,1)')
  glow.addColorStop(0.45, 'rgba(255,255,255,0.85)')
  glow.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = glow
  g.fillRect(0, 0, SPRITE, SPRITE)
  return flake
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
  p.vy += p.gravity ?? (p.emoji ? 0.12 : 0.22)
  if (p.sway !== undefined) p.vx += Math.sin(age / 420 + p.sway) * 0.035
  p.vx *= p.drag ?? 0.985
  p.vy *= p.drag ?? (p.emoji ? 0.995 : 0.985)
  p.x += p.vx
  p.y += p.vy
  if (p.heading !== undefined) p.angle = Math.atan2(p.vy, p.vx) + p.heading
  else p.angle += p.spin
  c.globalAlpha = Math.min(1, (p.life - age) / 400)
  const cos = Math.cos(p.angle) * dpr
  const sin = Math.sin(p.angle) * dpr
  c.setTransform(cos, sin, -sin, cos, p.x * dpr, p.y * dpr)
  if (p.emoji || p.image) {
    c.drawImage(p.image ?? sprite(p.emoji!), -p.size / 2, -p.size / 2, p.size, p.size)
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

function confetti(from: DOMRect, season: Season | null, count = 110): void {
  if (season?.confetti === 'blossoms') return blossomBurst(from, season.colors, Math.round(count * 0.55))
  if (season?.confetti === 'snow') return snowfall(Math.round(count * 0.7))
  const now = performance.now()
  const colors = season ? season.colors : [...FILLS.map((f) => css(`--fill-${f}`)), css('--ink-terracotta'), css('--ink-blue')]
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

// Tết: hoa mai and hoa đào blow out of the logo and drift down.
function blossomBurst(from: DOMRect, colors: string[], count: number): void {
  const now = performance.now()
  const x = from.left + from.width / 2
  const y = from.top + from.height / 2
  for (let i = 0; i < count; i++) {
    const angle = (-10 + Math.random() * 110) * (Math.PI / 180)
    const speed = 3 + Math.random() * 7
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 2,
      spin: (Math.random() - 0.5) * 0.06,
      angle: Math.random() * Math.PI,
      size: 14 + Math.random() * 12,
      image: blossom(colors[i % colors.length]),
      gravity: 0.05,
      sway: Math.random() * Math.PI * 2,
      born: now + Math.random() * 120,
      life: 4200 + Math.random() * 1200,
    })
  }
  start()
}

// Christmas: soft snow falls over the whole screen.
function snowfall(count: number): void {
  const now = performance.now()
  for (let i = 0; i < count; i++) {
    particles.push({
      x: Math.random() * innerWidth,
      y: -20 - Math.random() * 60,
      vx: (Math.random() - 0.5) * 0.6,
      vy: 0.6 + Math.random() * 1.2,
      spin: 0,
      angle: 0,
      size: 5 + Math.random() * 9,
      image: snowflake(),
      gravity: 0.004,
      sway: Math.random() * Math.PI * 2,
      born: now + Math.random() * 2200,
      life: 6500,
    })
  }
  start()
}

function shower(emoji: string[], count = 28): void {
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
      emoji: emoji[Math.floor(Math.random() * emoji.length)],
      born: now + Math.random() * 1600,
      life: 4200,
    })
  }
  start()
}

function ripple(from: DOMRect, season: Season | null): void {
  // Colours are read once; reading styles on every frame would force the page to recalculate them.
  const colors = season && season.confetti !== 'snow' ? season.colors : FILLS.map((f) => css(`--fill-${f}`))
  ripples.push({ x: from.left + from.width / 2, y: from.top + from.height / 2, born: performance.now(), colors })
  start()
}

let lastLine = -1
function message(lines: readonly string[]): void {
  let i = Math.floor(Math.random() * lines.length)
  if (i === lastLine) i = (i + 1) % lines.length
  lastLine = i
  toast(lines[i])
}

const any = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]

// Small bursts for the logo's idle play (buddy.ts), all from the logo towards the board.
export function sparkle(from: DOMRect, emoji: readonly string[] = ['✨'], count = 8): void {
  const now = performance.now()
  for (let i = 0; i < count; i++) {
    const angle = (-30 + Math.random() * 150) * (Math.PI / 180)
    const speed = 1.6 + Math.random() * 2.4
    particles.push({
      x: from.left + from.width / 2,
      y: from.top + from.height / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      spin: (Math.random() - 0.5) * 0.1,
      angle: 0,
      size: 10 + Math.random() * 8,
      emoji: any(emoji),
      gravity: 0.015,
      born: now + Math.random() * 120,
      life: 900 + Math.random() * 500,
    })
  }
  start()
}

// Hearts (or the day's emoji) that rise gently out of the logo.
export function drift(from: DOMRect, emoji: readonly string[], count = 5): void {
  const now = performance.now()
  for (let i = 0; i < count; i++) {
    particles.push({
      x: from.left + from.width * (0.5 + Math.random() * 0.4),
      y: from.top + from.height * 0.6,
      vx: 0.4 + Math.random() * 1.4,
      vy: -0.2 - Math.random() * 0.8,
      spin: (Math.random() - 0.5) * 0.04,
      angle: (Math.random() - 0.5) * 0.4,
      size: 14 + Math.random() * 7,
      emoji: any(emoji),
      gravity: -0.012,
      sway: Math.random() * Math.PI * 2,
      born: now + i * 160,
      life: 1700 + Math.random() * 500,
    })
  }
  start()
}

// A paper plane thrown from the logo: it dips, then climbs away across the screen.
export function paperPlane(from: DOMRect): void {
  particles.push({
    x: from.right,
    y: from.bottom + 6,
    vx: 5.2,
    vy: 1.4,
    gravity: -0.018,
    drag: 1,
    // The emoji points up and to the right; this turns it to face its path.
    heading: Math.PI / 4,
    spin: 0,
    angle: 0,
    size: 26,
    emoji: '✈️',
    born: performance.now(),
    life: 4800,
  })
  start()
}

// Restarts a CSS animation even when it is already running, and takes the class
// off once the animation is over: left on, it would play again on anything that
// shows up later under it (the properties bar, when something is selected).
const plays = new WeakMap<Element, number>()

export function replay(el: Element, className: string): void {
  el.classList.remove(className)
  void (el as HTMLElement).offsetWidth
  el.classList.add(className)
  const play = (plays.get(el) ?? 0) + 1
  plays.set(el, play)
  const done = () => {
    if (plays.get(el) === play) el.classList.remove(className)
  }
  // Only what is on screen now is playing; an animation cut short settles as well,
  // and one that loops for ever (the logo asleep) is not waited for.
  const playing = el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
  Promise.allSettled(playing.map((a) => a.finished)).then(done)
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
  button.addEventListener('click', (e) => {
    // ⌘ or Ctrl rolls the credits.
    if (e.metaKey || e.ctrlKey) {
      openCredits()
      return
    }
    const now = performance.now()
    clicks = [...clicks.filter((at) => now - at < PARTY_WINDOW), now]
    const from = button.getBoundingClientRect()
    const season = seasonOn()
    const words = season ? t.surprise.seasons[season.id] : null
    const lines = words?.lines ?? t.surprise.lines
    const emoji = season?.emoji ?? EMOJI
    // On a festive day, the first click of the day says so, with that day's own burst.
    const greet = !!words && firstClickToday()
    if (greet) toast(words!.greeting)
    if (reducedMotion()) {
      if (!greet) message(lines)
      return
    }
    replay(button, 'is-spinning')
    if (greet) {
      confetti(from, season)
      return
    }
    if (clicks.length >= PARTY_CLICKS) {
      clicks = []
      confetti(from, season, 160)
      ripple(from, season)
      shower(emoji, 36)
      const ui = document.querySelector('.ui')
      if (ui) replay(ui, 'is-party')
      toast(t.surprise.party)
      return
    }
    const surprises = [() => confetti(from, season), () => ripple(from, season), () => shower(emoji), () => message(lines)]
    surprises[next % surprises.length]()
    next++
  })
  window.addEventListener('resize', resize)
  return button
}
