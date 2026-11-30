import { CornerUpLeft, createElement, X } from 'lucide'
import { camera } from '../model/camera'
import { documentStore, flyToView } from '../model/document'
import { t } from './i18n'
import { own } from './scope'

// Once a link inside the board has flown somewhere else (further along the page,
// or to another page), a button offers the way back to where it was followed from.
// It goes once the view is back there, by this button or by hand, once another
// page is picked, or when closed. Links followed one after another go back one at
// a time. This is apart from Go Back, which steps back through every jump.

// Where a link was followed from: the world point at the centre of the screen, and the zoom.
type Spot = { pageId: string; x: number; y: number; z: number }

const spots: Spot[] = []
// A page change made while this is set is a link's own, or this button's, not one the user picked.
let steering = false
// A flight to a link's target, or back, is under way; the button waits for it to land.
let landing = false
let render = () => {}

function here(): Spot | null {
  const { pageId } = documentStore.get()
  if (!pageId) return null
  const cam = camera.destination()
  const { w, h } = camera.viewport()
  return { pageId, x: (w / 2 - cam.x) / cam.z, y: (h / 2 - cam.y) / cam.z, z: cam.z }
}

// Back near a spot: on its page, with the centre of the screen within a fifth of
// the screen of it, and the zoom within half as much again.
const NEAR_SCREEN = 0.2
const NEAR_ZOOM = Math.log(1.5)

function near(spot: Spot): boolean {
  const now = here()
  if (!now || now.pageId !== spot.pageId) return false
  const { w, h } = camera.viewport()
  return Math.abs(Math.log(now.z / spot.z)) < NEAR_ZOOM && Math.hypot(now.x - spot.x, now.y - spot.y) * spot.z < Math.min(w, h) * NEAR_SCREEN
}

// Drops the spots the view is back at, once it has stopped moving.
function settle(): void {
  if (camera.moving) return
  landing = false
  while (spots.length && near(spots[spots.length - 1])) spots.pop()
  render()
}

// Moves the view by `go`, which says whether it went anywhere.
function travel(go: () => boolean): boolean {
  steering = true
  let went = false
  try {
    went = go()
  } finally {
    steering = false
  }
  if (!went) return false
  landing = true
  render()
  settle()
  return true
}

// Follows a link by `go`, remembering where it was followed from.
export function followFrom(go: () => boolean): void {
  const from = here()
  travel(() => {
    if (!go()) return false
    if (from) spots.push(from)
    return true
  })
}

function back(): void {
  const spot = spots.pop()
  if (!spot) return
  const { w, h } = camera.viewport()
  if (!travel(() => flyToView(spot.pageId, { x: w / 2 - spot.x * spot.z, y: h / 2 - spot.y * spot.z, z: spot.z }) !== null)) render()
}

export function createLinkBack(onVisibility: (visible: boolean) => void): HTMLElement {
  const root = document.createElement('div')
  root.className = 'ui-link-back'

  const go = document.createElement('button')
  go.type = 'button'
  go.className = 'ui-link-back-go'
  const text = document.createElement('span')
  text.className = 'ui-link-back-text'
  go.append(createElement(CornerUpLeft, { 'aria-hidden': 'true' }), text)
  go.addEventListener('click', back)

  const close = document.createElement('button')
  close.type = 'button'
  close.className = 'ui-link-back-close'
  close.setAttribute('aria-label', t.close)
  close.append(createElement(X, { 'aria-hidden': 'true' }))
  close.addEventListener('click', () => {
    spots.length = 0
    render()
  })
  root.append(go, close)

  render = () => {
    const { doc, pageId } = documentStore.get()
    const spot = spots[spots.length - 1]
    const visible = !!doc && !!spot && !landing
    onVisibility(visible)
    if (!visible) return
    // Named after its page when that is not the one on screen, by the page's name now.
    const page = spot.pageId !== pageId ? doc.board.pages.find((p) => p.id === spot.pageId) : undefined
    text.textContent = page ? t.viewer.backToPage(page.title) : t.viewer.backToSpot
  }

  let { doc, pageId } = documentStore.get()
  own(
    documentStore.subscribe(() => {
      const now = documentStore.get()
      // Another board, or another page picked: the way back is gone.
      if (now.doc !== doc || (now.pageId !== pageId && !steering)) spots.length = 0
      doc = now.doc
      pageId = now.pageId
      // So is the way back to a page that was deleted.
      const pages = new Set(doc?.board.pages.map((p) => p.id))
      for (let i = spots.length - 1; i >= 0; i--) if (!pages.has(spots[i].pageId)) spots.splice(i, 1)
      render()
    }),
  )
  own(
    camera.subscribe(() => {
      if (spots.length && !steering) settle()
    }),
  )
  render()
  return root
}
