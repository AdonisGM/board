import type { Rect } from '../geometry/bounds'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { editor } from '../model/editor'
import { onPanelsRebuilt } from './layout'

// The floating panels dim only when there is something of the board beneath
// them, so they never get in the way of it; over empty space they stay lit.
// The dimming itself waits a moment (see .ui-fade in layout.css).

export function installPanelFading(covers: (world: Rect) => boolean): void {
  let frame = 0
  const update = () => {
    frame = 0
    const c = camera.get()
    for (const dock of document.querySelectorAll<HTMLElement>('.ui-dock.ui-fade')) {
      const r = dock.getBoundingClientRect()
      const world = { x: (r.left - c.x) / c.z, y: (r.top - c.y) / c.z, w: r.width / c.z, h: r.height / c.z }
      const covered = !!documentStore.get().doc && r.width > 0 && covers(world)
      if (dock.dataset.covered !== String(covered)) dock.dataset.covered = String(covered)
    }
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update)
  }
  camera.subscribe(schedule)
  editor.subscribe(schedule)
  documentStore.subscribe(schedule)
  window.addEventListener('resize', schedule)
  // Docks change size too: the toolbar hides, the search field opens, the page tabs grow.
  const observer = new ResizeObserver(schedule)
  const observe = () => {
    observer.disconnect()
    for (const dock of document.querySelectorAll('.ui-dock')) observer.observe(dock)
    schedule()
  }
  onPanelsRebuilt(observe)
  observe()
}
