import { documentStore } from '../model/document'
import { view } from '../ui/view-settings'

// A board with a password locks itself after a while with nothing done in the
// tab, 30 minutes unless File › Auto-Lock says otherwise. Time away from the tab
// counts; a board without a password is left alone. Dialogs still open are
// cancelled first, since what they show may come from the board.

const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const
const CHECK_MS = 15_000

export function installAutoLock(lock: () => void): void {
  let last = Date.now()
  const active = () => void (last = Date.now())
  for (const type of ACTIVITY) window.addEventListener(type, active, { capture: true, passive: true })
  const check = () => {
    const minutes = view.get().autoLock
    if (!minutes || !documentStore.get().doc?.seal || Date.now() - last < minutes * 60_000) return
    last = Date.now()
    for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) dialog.close()
    lock()
  }
  window.setInterval(check, CHECK_MS)
  // Coming back to a tab whose timers the browser slowed down.
  document.addEventListener('visibilitychange', check)
}
