import { camera } from '../../model/camera'
import { documentStore, hasUnsavedWork } from '../../model/document'
import { editor } from '../../model/editor'
import { tools, type ToolId } from '../../model/tools'
import { onLocaleChange, t } from '../i18n'
import { formatShortcut, IS_MAC } from '../shortcut'
import { view } from '../view-settings'
import { seasonOn, today } from './seasons'
import { drift, paperPlane, replay, sparkle } from './surprise'

// Between clicks the logo keeps itself busy. Every 10 to 30 seconds it does one
// thing: it waves, says something, hops, hides, looks around, spins, sends a
// paper plane. After a long quiet spell it falls asleep, and wakes when someone
// comes back. It keeps still while someone is working (a button held down,
// typing, a menu or dialog open, the pointer on the logo), in a hidden tab and
// under automation; with reduced motion it only talks.
//
// It also answers what people do: picking a tool gets a cheeky how-to (always
// the first time, now and then after), and it has something to say about
// hopping between tools, putting a tool down unused, drawing a long streak,
// deleting a lot at once or undoing over and over. View › Playful Logo turns
// all of it off.

export type Act = 'wave' | 'chat' | 'hop' | 'hide' | 'look' | 'wiggle' | 'spin' | 'heart' | 'plane'

const WEIGHTS: [Act, number][] = [
  ['chat', 32],
  ['wave', 12],
  ['hop', 8],
  ['hide', 8],
  ['look', 8],
  ['wiggle', 6],
  ['spin', 8],
  ['heart', 9],
  ['plane', 9],
]
// How long each act's own motion lasts, in ms (the CSS animations in layout.css).
const LENGTH: Record<Act, number> = { wave: 2500, chat: 0, hop: 1300, hide: 2800, look: 2200, wiggle: 800, spin: 900, heart: 1300, plane: 900 }
const HEARTS = ['❤️', '🧡', '💛', '💚', '💙', '💜']

let gap = { min: 10_000, max: 30_000 }
// Retried this soon when the moment was not right.
const RETRY = 4_000
// Someone who clicked or typed this recently is working.
const QUIET_AFTER_INPUT = 2_500
let sleepAfter = 90_000
// Set by boardDev.buddy.every, so tests in automated browsers can see it play.
let forced = false

const KEYS: Record<string, string> = {
  mod: IS_MAC ? '⌘' : 'Ctrl',
  shift: IS_MAC ? '⇧' : 'Shift',
  alt: IS_MAC ? '⌥' : 'Alt',
  undo: formatShortcut('mod+z'),
  save: formatShortcut('mod+s'),
  paste: formatShortcut('mod+v'),
}
const keys = (s: string) => s.replace(/\{(mod|shift|alt|undo|save|paste)\}/g, (_, k: string) => KEYS[k])

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

let button: HTMLElement
// Looked up each time: the panels around the logo are built again when the language changes.
const panel = () => button.parentElement!
const dock = () => button.closest<HTMLElement>('.ui-dock')!
let timer = 0
let lastAct: Act | null = null
let acting = false
let sleeping = false
let pressed = false
// Where the pointer was last seen, to keep still while it is near the logo and the menus.
let pointer = { x: -1e4, y: -1e4 }
const NEAR = 90
let lastInput = performance.now()
let lastSeen = performance.now()
let dirtySince = 0
const timers = new Set<number>()
const props: HTMLElement[] = []

function later(fn: () => void, ms: number): void {
  const id = window.setTimeout(() => {
    timers.delete(id)
    fn()
  }, ms)
  timers.add(id)
}

// ---- What it says ----

const recent: string[] = []
function pick(lines: readonly string[]): string {
  const fresh = lines.filter((l) => !recent.includes(l))
  const line = (fresh.length ? fresh : lines)[Math.floor(Math.random() * (fresh.length || lines.length))]
  recent.push(line)
  if (recent.length > 14) recent.shift()
  return keys(line)
}

// Each remark about the situation is made at most once in a while.
const said = new Map<string, number>()
function once(kind: string, every: number, line: () => string): string | null {
  const now = Date.now()
  if (now - (said.get(kind) ?? -Infinity) < every) return null
  said.set(kind, now)
  return line()
}

function hello(): string {
  const season = seasonOn()
  if (season && Math.random() < 0.5) return t.surprise.seasons[season.id].greeting
  const h = today().getHours()
  const part = h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 13 ? 'noon' : h >= 13 && h < 18 ? 'afternoon' : h >= 18 && h < 22 ? 'evening' : 'night'
  return pick(t.buddy.hello[part])
}

// Something about what is on screen, when there is something worth saying.
function remark(): string | null {
  const b = t.buddy
  const { doc, pageId } = documentStore.get()
  if (!doc) return once('none', 5 * 60_000, () => pick(b.noBoard))
  if (dirtySince && Date.now() - dirtySince > 3 * 60_000) {
    const nag = once('unsaved', 10 * 60_000, () => keys(b.unsaved))
    if (nag) return nag
  }
  const count = doc.board.pages.find((p) => p.id === pageId)?.order.length ?? 0
  const z = camera.get().z
  if (!count) return once('blank', 3 * 60_000, () => pick(b.blank))
  if (z < 0.25) return once('far', 3 * 60_000, () => pick(b.far))
  if (z > 3) return once('near', 3 * 60_000, () => pick(b.near))
  if (count > 150) return once('crowded', 15 * 60_000, () => b.crowded(count))
  const day = today().getDay()
  const days = day === 1 ? b.monday : day === 5 ? b.friday : day === 0 || day === 6 ? b.weekend : null
  return days ? once('day', 60 * 60_000, () => pick(days)) : null
}

function chatter(): string {
  const season = seasonOn()
  const situation = Math.random() < 0.35 ? remark() : null
  if (situation) return situation
  const r = Math.random()
  if (season && r < 0.25) return pick(t.surprise.seasons[season.id].lines)
  return r < 0.6 ? pick(t.buddy.tips) : pick([...t.buddy.babble, ...t.surprise.lines])
}

// A speech bubble under the logo; the words type themselves out. Returns how
// long it stays. A quick bubble (an answer to something just done) types faster.
function say(text: string, delay = 0, quick = false): number {
  const bubble = document.createElement('div')
  bubble.className = 'ui-buddy-bubble'
  bubble.setAttribute('aria-hidden', 'true')
  // The whole text, unseen, sizes the bubble from the start; the typed part sits over it.
  const full = document.createElement('span')
  full.className = 'ui-buddy-full'
  full.textContent = text
  const typed = document.createElement('span')
  typed.className = 'ui-buddy-typed'
  const dots = document.createElement('span')
  dots.className = 'ui-buddy-dots'
  dots.append(...[0, 1, 2].map(() => document.createElement('i')))
  bubble.append(full, typed, dots)
  const still = reducedMotion()
  const parts = still ? [text] : 'Segmenter' in Intl ? [...new Intl.Segmenter().segment(text)].map((s) => s.segment) : Array.from(text)
  const think = still ? 0 : quick ? 250 : 650
  const step = quick ? 18 : 32
  const typing = still ? 0 : parts.length * step
  const hold = Math.min(7000, 2400 + text.length * 45)
  later(() => {
    dock().append(bubble)
    props.push(bubble)
  }, delay)
  later(() => {
    bubble.classList.add('is-talking')
    let i = 0
    const type = () => {
      i++
      typed.textContent = parts.slice(0, i).join('')
      if (i < parts.length) later(type, step)
    }
    type()
  }, delay + think)
  later(() => bubble.classList.add('is-leaving'), delay + think + typing + hold)
  later(() => bubble.remove(), delay + think + typing + hold + 250)
  return delay + think + typing + hold + 250
}

// ---- What it does ----

function prop(className: string, text: string, parent: HTMLElement = panel()): HTMLElement {
  const el = document.createElement('span')
  el.className = className
  el.setAttribute('aria-hidden', 'true')
  el.textContent = text
  parent.append(el)
  props.push(el)
  return el
}

function perform(act: Act): number {
  const from = button.getBoundingClientRect()
  const season = seasonOn()
  if (act === 'chat') return say(chatter())
  panel().dataset.act = act
  switch (act) {
    case 'wave':
      // The hand floats out from the logo's corner, over the board.
      prop('ui-buddy-hand', '👋', dock())
      return Math.max(LENGTH.wave, say(hello(), 500))
    case 'hide':
      prop('ui-buddy-eyes', '👀')
      break
    case 'spin':
      delete panel().dataset.act
      replay(button, 'is-spinning')
      sparkle(from, season ? season.emoji : ['✨', '⭐'])
      break
    case 'heart':
      drift(from, season ? season.emoji : HEARTS)
      break
    case 'plane':
      later(() => paperPlane(button.getBoundingClientRect()), 280)
      break
    default:
      break
  }
  return LENGTH[act]
}

function choose(): Act {
  if (reducedMotion()) return 'chat'
  // It says hello first.
  if (!lastAct) return 'wave'
  const options = WEIGHTS.filter(([a]) => a !== lastAct)
  let r = Math.random() * options.reduce((sum, [, w]) => sum + w, 0)
  for (const [act, w] of options) {
    r -= w
    if (r < 0) return act
  }
  return 'chat'
}

export function playAct(act: Act): void {
  stop()
  acting = true
  lastAct = act
  dock().classList.add('is-performing')
  later(() => {
    stop()
    schedule()
  }, perform(act))
}

// Clears whatever is playing, at once.
function stop(): void {
  for (const id of timers) clearTimeout(id)
  timers.clear()
  for (const el of props.splice(0)) el.remove()
  delete panel().dataset.act
  dock().classList.remove('is-performing')
  acting = false
}

// ---- Sleep ----

function sleep(): void {
  stop()
  sleeping = true
  panel().dataset.act = 'sleep'
  dock().classList.add('is-performing')
  for (const i of [0, 1, 2]) prop('ui-buddy-z', i === 1 ? 'Z' : 'z', dock()).style.setProperty('--i', String(i))
}

function wake(): void {
  if (!sleeping) return
  sleeping = false
  stop()
  if (!view.get().playful || reducedMotion()) return schedule()
  acting = true
  lastAct = 'hop'
  panel().dataset.act = 'wake'
  dock().classList.add('is-performing')
  later(
    () => {
      stop()
      schedule()
    },
    say(pick(t.buddy.back), 450),
  )
}

// ---- Answers to what people do ----

// Tools that make something; picking one and putting it down untouched is changing your mind.
const MAKERS = new Set<ToolId>(['toolNote', 'toolShape', 'toolText', 'toolSection', 'toolArrow', 'toolPen', 'toolTable', 'toolEmbed', 'toolLink', 'toolSticker'])
const STREAKS = [5, 12, 25]
const introduced = new Set<ToolId>()
let tool: ToolId = 'toolSelect'
let pickedAt = 0
// When the board was last pressed, and when something was last made.
let usedAt = 0
let pending = 0
let picks: number[] = []
let streak = 0
let count = -1
let rewinds: number[] = []
let lastTalk = 0

const fill = (line: string, n: number) => line.replace('{n}', String(n))

// Says something now, replacing whatever was playing, with a little nod.
function talk(text: string | null): void {
  if (!text || !view.get().playful) return
  stop()
  sleeping = false
  acting = true
  lastTalk = Date.now()
  dock().classList.add('is-performing')
  if (!reducedMotion()) panel().dataset.act = 'nod'
  later(() => {
    if (panel().dataset.act === 'nod') delete panel().dataset.act
  }, 650)
  later(() => {
    stop()
    schedule()
  }, say(text, 0, true))
}

function onTool(next: ToolId): void {
  const prev = tool
  const prevAt = pickedAt
  const now = Date.now()
  tool = next
  pickedAt = now
  streak = 0
  window.clearTimeout(pending)
  if (!view.get().playful) return
  const b = t.buddy
  if (next === 'toolSelect' || next === 'toolHand') {
    // Held for a while, never pressed on the board, then put down.
    if (MAKERS.has(prev) && now - prevAt > 1500 && usedAt < prevAt && Math.random() < 0.6) {
      talk(once('changedMind', 2 * 60_000, () => pick(b.changedMind)))
    }
    if (next === 'toolSelect') return
  }
  // Double-clicking a tool holds it: the same tool again, now held.
  if (next === prev && tools.held()) {
    talk(once('held', 60_000, () => pick(b.held)))
    return
  }
  picks = [...picks.filter((at) => now - at < 5000), now]
  // A moment's wait, so running along the toolbar gets one answer, not one per tool.
  pending = window.setTimeout(() => {
    if (tools.get() !== next) return
    if (picks.length >= 4) {
      const line = once('hopping', 2 * 60_000, () => pick(b.hopping))
      if (line) return talk(line)
    }
    const lines = b.tools[next]
    if (!lines?.length) return
    if (!introduced.has(next) || (Math.random() < 0.25 && Date.now() - lastTalk > 30_000)) {
      introduced.add(next)
      talk(pick(lines))
    }
  }, 400)
}

function onEdit(replayed: boolean): void {
  const doc = documentStore.get().doc
  if (!doc) return
  const before = count
  count = Object.keys(doc.board.elements).length
  if (before < 0 || !view.get().playful) return
  const b = t.buddy
  const now = Date.now()
  if (replayed) {
    rewinds = [...rewinds.filter((at) => now - at < 10_000), now]
    if (rewinds.length >= 6) {
      rewinds = []
      talk(once('rewind', 2 * 60_000, () => pick(b.rewind)))
    }
    return
  }
  const delta = count - before
  if (delta > 0) {
    if (before === 0 && Math.random() < 0.6) return talk(once('first', 10 * 60_000, () => pick(b.first)))
    // Still holding a tool after it made something: a streak.
    if (MAKERS.has(tools.get()) && tools.get() === tool) {
      streak++
      if (STREAKS.includes(streak)) talk(fill(pick(b.streak), streak))
    }
  } else if (delta <= -8) {
    const gone = -delta
    talk(once('poof', 3 * 60_000, () => fill(pick(b.poof), gone)))
  }
}

// ---- When ----

function busy(): boolean {
  if (document.hidden || pressed) return true
  if (performance.now() - lastInput < QUIET_AFTER_INPUT) return true
  if (dock().classList.contains('is-active')) return true
  const r = dock().getBoundingClientRect()
  if (pointer.x > r.left - NEAR && pointer.x < r.right + NEAR && pointer.y > r.top - NEAR && pointer.y < r.bottom + NEAR) return true
  if (document.querySelector('dialog[open], .ui-board-menu, .board-text-editor, .ui [aria-expanded="true"]')) return true
  const a = document.activeElement
  return a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement || (a instanceof HTMLElement && a.isContentEditable)
}

function tick(): void {
  timer = 0
  if (!view.get().playful || acting || sleeping) return
  if (!document.hidden && performance.now() - lastSeen > sleepAfter && !reducedMotion()) return sleep()
  if (busy()) return schedule(RETRY + Math.random() * 2000)
  playAct(choose())
}

function schedule(ms = gap.min + Math.random() * (gap.max - gap.min)): void {
  clearTimeout(timer)
  timer = 0
  // Automated browsers (tests) get a still logo; boardDev.buddy can still play an act.
  if (!view.get().playful || (navigator.webdriver && !forced)) return
  timer = window.setTimeout(tick, ms)
}

// For trying it out: boardDev.buddy.every(2000, 4000) plays an act every few
// seconds; a third number is how long a quiet spell lasts before it sleeps.
export function setBuddyGap(min: number, max: number, sleepAfterMs = sleepAfter): void {
  gap = { min, max }
  sleepAfter = sleepAfterMs
  forced = true
  clearTimeout(timer)
  timer = window.setTimeout(tick, min)
}

export function installBuddy(brandButton: HTMLElement): void {
  button = brandButton

  const input = () => {
    lastInput = lastSeen = performance.now()
    wake()
  }
  window.addEventListener('pointerdown', (e) => {
    pressed = true
    input()
    if ((e.target as Element | null)?.closest?.('.board')) usedAt = Date.now()
    // A click on the logo takes over from whatever it was doing.
    if (button.contains(e.target as Node) && acting) {
      stop()
      schedule()
    }
  }, true)
  window.addEventListener('pointerup', () => (pressed = false), true)
  window.addEventListener('pointercancel', () => (pressed = false), true)
  window.addEventListener('keydown', input, true)
  window.addEventListener('wheel', input, { capture: true, passive: true })
  window.addEventListener('pointermove', (e) => {
    lastSeen = performance.now()
    pointer = { x: e.clientX, y: e.clientY }
    wake()
  }, { capture: true, passive: true })

  let shown: unknown = null
  documentStore.subscribe(() => {
    const doc = documentStore.get().doc
    if (!hasUnsavedWork(doc)) dirtySince = 0
    else if (!dirtySince) dirtySince = Date.now()
    // A board just opened is not something made; counting starts from what it holds.
    if (doc !== shown) {
      shown = doc
      count = doc ? Object.keys(doc.board.elements).length : -1
    }
  })
  tools.subscribe(onTool)
  // A new language: whatever was playing goes, and the logo greets in the new one once its panel is back.
  onLocaleChange(() => {
    stop()
    window.setTimeout(() => talk(pick(t.buddy.language)), 60)
  })
  editor.subscribe((change) => {
    if (change.content) onEdit(change.replay)
  })
  view.subscribe((s) => {
    if (s.playful) {
      if (!timer && !acting && !sleeping) schedule()
      return
    }
    clearTimeout(timer)
    timer = 0
    sleeping = false
    stop()
  })
  schedule()
}
