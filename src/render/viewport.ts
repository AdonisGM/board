import { camera, type Point } from '../model/camera'
import { tools } from '../model/tools'
import { drawGrid, type GridColors } from './grid'
import { boardInput, type GesturePhase, type WheelInput } from './input'
import { touch } from './touch'

const WHEEL_ZOOM = 0.002
// Below this zoom, body text is under 4 px on screen; skipping it keeps large boards fluid.
// Below this zoom text is too small to read: it is drawn as bars (elements.css, far.ts).
export const FAR_ZOOM = 0.25
const PINCH_ZOOM = 0.01

type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number }

export type Viewport = { board: HTMLElement; world: HTMLElement; setGridVisible(visible: boolean): void }

// Sent on the board element as 'board-context' for a right-click that did not pan,
// or a finger held still (`finger`, which reaches a little further).
export type BoardContext = { x: number; y: number; finger?: boolean }

export function mountViewport(root: HTMLElement): Viewport {
  const board = document.createElement('div')
  board.className = 'board'
  board.dataset.tool = tools.get()

  const canvas = document.createElement('canvas')
  canvas.className = 'board-grid'
  canvas.setAttribute('aria-hidden', 'true')

  const world = document.createElement('div')
  world.className = 'board-world'

  board.append(canvas, world)
  root.prepend(board)

  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is not available')

  let width = 0
  let height = 0
  let colors = readColors()
  let frame = 0
  let gridVisible = true

  const render = () => {
    frame = 0
    const cam = camera.get()
    world.style.transform = `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})`
    const far = cam.z < FAR_ZOOM
    if (far !== (world.dataset.lod === 'far')) world.dataset.lod = far ? 'far' : 'near'
    if (gridVisible) drawGrid(ctx, cam, width, height, colors)
    else ctx.clearRect(0, 0, width, height)
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render)
  }

  const resize = () => {
    const dpr = window.devicePixelRatio || 1
    width = board.clientWidth
    height = board.clientHeight
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    camera.resize(width, height)
    render()
  }

  new ResizeObserver(resize).observe(board)
  window.addEventListener('resize', resize)
  camera.subscribe(schedule)
  tools.subscribe((tool) => (board.dataset.tool = tool))
  new MutationObserver(() => {
    colors = readColors()
    schedule()
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

  installGestures(board)
  return {
    board,
    world,
    setGridVisible(visible) {
      gridVisible = visible
      render()
    },
  }
}

function readColors(): GridColors {
  const style = getComputedStyle(document.documentElement)
  return { minor: style.getPropertyValue('--dot').trim(), major: style.getPropertyValue('--dot-major').trim() }
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || !!target.closest('input, textarea, select'))
}

// Chrome and Safari report a trackpad scroll with wheelDeltaY = -3 × deltaY; a
// mouse wheel reports notches of 120. Firefox mice scroll in lines.
function isMouseWheel(e: WheelInput): boolean {
  if (e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL) return true
  const legacy = e.wheelDeltaY
  if (legacy) return Math.abs(legacy + 3 * e.deltaY) > 1
  return e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50
}

const pick = (e: WheelEvent): WheelInput => ({
  deltaX: e.deltaX,
  deltaY: e.deltaY,
  deltaMode: e.deltaMode,
  ctrlKey: e.ctrlKey,
  metaKey: e.metaKey,
  clientX: e.clientX,
  clientY: e.clientY,
})

function installGestures(board: HTMLElement): void {
  const pointers = new Map<number, Point>()
  let pinch: { mid: Point; dist: number } | null = null
  let travel = 0
  let suppressClick = false
  let spaceHeld = false
  let safariGesture: number | null = null

  let secondary: number | null = null
  const pinchState = () => {
    const [a, b] = [...pointers.values()]
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) }
  }

  // A press on the board leaves any field of the panels (the board title being
  // renamed, the search box). The tools cancel the press's default action, and in
  // Safari that alone would keep the field focused, so keys and pastes went to it.
  board.addEventListener(
    'pointerdown',
    (e) => {
      touch.pressed(e.pointerType)
      // A finger that moved sends no click at all, so what a pan left to swallow ends with the next press.
      suppressClick = false
      const field = document.activeElement
      if (field instanceof HTMLElement && field.closest('.ui')) field.blur()
      // Safari keeps aiming copy and paste at a panel field whose text stays selected.
      const selected = window.getSelection()
      const at = selected?.anchorNode
      if ((at instanceof Element ? at : at?.parentElement)?.closest('.ui')) selected?.removeAllRanges()
    },
    true,
  )

  // Middle or right drag pans anywhere; left drag pans with the Hand tool or while
  // Space is held. A finger pans unless a tool claims it (see touch.ts), and two
  // fingers pinch.
  const fingers = new Set<number>()
  // What kind of pointer each one held down is, to clear out the ones left behind.
  const kinds = new Map<number, string>()
  // Lets go of a pointer whose lifting never reached the page: the system took the
  // touch, the page went to the background, or Safari sent it to an element the
  // board had just redrawn away. Kept, it would pair with the next finger, which then
  // zooms instead of moving the board.
  const forget = (id: number) => {
    pointers.delete(id)
    kinds.delete(id)
    if (fingers.delete(id)) touch.setFingers(fingers.size)
    touch.release(id)
    if (secondary === id) secondary = null
  }
  const forgetAll = () => {
    for (const id of [...pointers.keys(), ...fingers]) forget(id)
    pinch = null
    board.classList.remove('is-panning')
  }
  board.addEventListener('pointerdown', (e) => {
    const finger = e.pointerType === 'touch'
    // The first finger (or pen) on the glass, with no other down: any still held of that kind are left over.
    if (e.isPrimary) for (const [id, kind] of kinds) if (kind === e.pointerType && id !== e.pointerId) forget(id)
    if (!pointers.size) board.classList.remove('is-panning')
    const pan = finger || e.button === 1 || e.button === 2 || (e.button === 0 && (tools.get() === 'toolHand' || spaceHeld))
    if (!pan) return
    e.preventDefault()
    board.setPointerCapture(e.pointerId)
    if (pointers.size === 0) travel = 0
    secondary = e.button === 2 && !finger ? e.pointerId : null
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    kinds.set(e.pointerId, e.pointerType)
    if (finger) {
      fingers.add(e.pointerId)
      touch.setFingers(fingers.size)
      if (fingers.size >= 2) touch.cancel()
    }
    pinch = pointers.size >= 2 ? pinchState() : null
    board.classList.add('is-panning')
  })

  board.addEventListener('pointermove', (e) => {
    const previous = pointers.get(e.pointerId)
    if (!previous) return
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    travel += Math.hypot(e.clientX - previous.x, e.clientY - previous.y)
    if (pointers.size >= 2 && pinch) {
      const next = pinchState()
      camera.panBy(next.mid.x - pinch.mid.x, next.mid.y - pinch.mid.y)
      camera.zoomAt(next.mid, next.dist / pinch.dist)
      pinch = next
      return
    }
    // A tool has this finger: it moves an element or draws, so the board stays put.
    if (touch.claimed(e.pointerId)) return
    camera.panBy(e.clientX - previous.x, e.clientY - previous.y)
  })

  const release = (e: PointerEvent) => {
    if (fingers.delete(e.pointerId)) touch.setFingers(fingers.size)
    touch.release(e.pointerId)
    kinds.delete(e.pointerId)
    if (!pointers.delete(e.pointerId)) return
    pinch = pointers.size >= 2 ? pinchState() : null
    if (pointers.size === 0) {
      board.classList.remove('is-panning')
      suppressClick = travel > 4
      // A right press that did not pan is a right-click: the editor answers it (a menu, or leaving a drawing tool).
      if (e.pointerId === secondary && travel <= 4 && e.type === 'pointerup') {
        board.dispatchEvent(new CustomEvent<BoardContext>('board-context', { detail: { x: e.clientX, y: e.clientY } }))
      }
      secondary = null
    }
  }

  // A pan that ends over a link must not follow it.
  board.addEventListener(
    'click',
    (e) => {
      if (touch.swallows(e.timeStamp)) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (!suppressClick) return
      suppressClick = false
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )
  // On the window, before anything else hears it, so a pointer that lifts where the
  // board does not hear it (its capture lost) is still let go.
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', release, true)
  // Away from the page (another app, another tab), no lift may ever come.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) forgetAll()
  })

  const applyWheel = (e: WheelInput) => {
    if (safariGesture !== null) return
    const scale = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? board.clientHeight : 1
    const dx = e.deltaX * scale
    const dy = e.deltaY * scale
    const at = { x: e.clientX, y: e.clientY }
    if (e.ctrlKey || e.metaKey) camera.zoomAt(at, Math.exp(-dy * (isMouseWheel(e) ? WHEEL_ZOOM : PINCH_ZOOM)))
    else if (isMouseWheel(e)) camera.zoomAt(at, Math.exp(-dy * WHEEL_ZOOM))
    else camera.panBy(-dx, -dy)
  }

  // Safari sends its own gesture events for a trackpad pinch. On an iPad it sends
  // them for a two-finger pinch too, which the pointers above already zoom.
  const applyGesture = (phase: GesturePhase, scale: number, x: number, y: number) => {
    if (fingers.size) {
      safariGesture = null
      return
    }
    if (phase === 'start') safariGesture = 1
    else if (phase === 'end') safariGesture = null
    else if (safariGesture !== null) {
      camera.zoomAt({ x, y }, scale / safariGesture)
      safariGesture = scale
    }
  }
  boardInput.wheel = applyWheel
  boardInput.gesture = applyGesture

  // On the window so a pinch over a panel still zooms the board, never the page.
  window.addEventListener(
    'wheel',
    (e) => {
      const overUi = e.target instanceof Element && e.target.closest('.ui-panel, .ui-menu, dialog')
      if (overUi && !e.ctrlKey) return
      e.preventDefault()
      applyWheel({ ...pick(e), wheelDeltaY: (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY })
    },
    { passive: false },
  )
  for (const phase of ['start', 'change', 'end'] as const) {
    window.addEventListener(`gesture${phase}`, (e) => {
      e.preventDefault()
      const g = e as GestureEvent
      applyGesture(phase, g.scale, g.clientX, g.clientY)
    })
  }

  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || isEditable(e.target) || document.querySelector('dialog[open]')) return
    e.preventDefault()
    if (e.repeat) return
    spaceHeld = true
    board.classList.add('is-space')
  })
  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || !spaceHeld) return
    e.preventDefault()
    spaceHeld = false
    board.classList.remove('is-space')
  })
  window.addEventListener('blur', () => {
    spaceHeld = false
    board.classList.remove('is-space')
  })
}
