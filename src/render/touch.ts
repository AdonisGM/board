// Fingers on the board. One finger belongs to the tool that claims it as it goes
// down (the Select tool moving an element, a drawing tool drawing); unclaimed, it
// pans. A second finger cancels whatever the first began and the two pinch.
// The viewport keeps count of the fingers and pans; the tools claim and release.

export type InputKind = 'mouse' | 'pen' | 'touch'

// How far a finger may drift and still tap or long-press, and how close in time
// and place two taps make a double tap, in screen pixels and milliseconds.
export const TOUCH_SLOP = 8
export const TAP_TIME = 350
export const DOUBLE_TAP_TIME = 350
export const DOUBLE_TAP_REACH = 24
export const LONG_PRESS = 500
// How far from an element a finger still picks it, in screen pixels (a mouse: 4).
export const FINGER_REACH = 12

let claim: { id: number; cancel: () => void } | null = null
let fingers = 0
let penSeen = false
let swallowUntil = 0
// Fingers are the likely input on a device whose main pointer is coarse (a tablet).
let kind: InputKind = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse'
const listeners = new Set<() => void>()

export const touch = {
  // A tool takes this finger; `cancel` undoes what it began, if a second finger comes.
  claim(pointerId: number, cancel: () => void): void {
    claim = { id: pointerId, cancel }
  },
  claimed: (pointerId: number) => claim?.id === pointerId,
  release(pointerId: number): void {
    if (claim?.id === pointerId) claim = null
  },
  // A second finger: the first one's gesture gives way to the pinch.
  cancel(): void {
    const current = claim
    claim = null
    current?.cancel()
  },
  fingers: () => fingers,
  setFingers(n: number): void {
    fingers = n
  },
  // Once an Apple Pencil (or another pen) has drawn, a finger with the Pen tool pans instead.
  penSeen: () => penSeen,
  // What pressed the board last; the overlay sizes its handles for fingers.
  kind: () => kind,
  pressed(type: string): void {
    const next: InputKind = type === 'touch' ? 'touch' : type === 'pen' ? 'pen' : 'mouse'
    if (next === 'pen') penSeen = true
    if (next === kind) return
    kind = next
    for (const fn of listeners) fn()
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
  // A long press opened a menu: the click its lifting finger may still send is not a tap.
  swallowClicks(until: number): void {
    swallowUntil = until
  },
  swallows: (at: number) => at < swallowUntil,
}
