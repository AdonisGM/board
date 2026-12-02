import { documentStore } from '../model/document'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'
import { reopenFile } from './open'
import { changedOnDisk, isSaving, resolveConflict, setReopen } from './save'

// When the tab comes back into view, the open file is compared with the one on
// disk (where the browser gives Board the file: Chrome and Edge). If something
// else has changed it, it is read again at once when nothing here is unsaved;
// otherwise a notice says so and offers to reload, and nothing is lost until
// someone chooses. Save asks the same before writing over it (save.ts).

type ReadHandle = FileSystemFileHandle & { queryPermission?(options: { mode: 'read' }): Promise<PermissionState> }

// Typing that is not in the board yet: text being edited, a title or page being renamed.
function typing(): boolean {
  const el = document.activeElement
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)
}

export function installDiskWatch(): void {
  setReopen(reopenFile)
  let checking = false
  // The change already told about, so coming back again does not repeat the notice.
  let told: number | null = null
  // The click that brings the window back may be starting a drag; the board is
  // not swapped under it, but looked at again once it is let go.
  const held = new Set<number>()
  let waiting = false

  const check = async () => {
    const { doc } = documentStore.get()
    const handle = doc?.handle as ReadHandle | null | undefined
    if (checking || document.visibilityState !== 'visible' || !doc || !handle || isSaving()) return
    checking = true
    try {
      // Only where access was given already: asking for it needs a click.
      if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') return
      const modified = await changedOnDisk(doc)
      // Opened, saved elsewhere or saving since: what was checked is not what is open.
      if (modified === null || documentStore.get().doc !== doc || doc.handle !== handle || isSaving()) return
      if (held.size) {
        waiting = true
        return
      }
      // Read again at once, unless it is now locked with a password this board does not hold: then the notice.
      if (doc.saved && !typing() && (await reopenFile(handle, true))) return
      if (told === modified) return
      told = modified
      toast(t.notices.changedOnDisk(doc.name), { label: t.notices.reload, run: () => void resolveConflict(doc, 'notice') })
    } finally {
      checking = false
    }
  }

  window.addEventListener('pointerdown', (e) => held.add(e.pointerId), true)
  const release = (e: PointerEvent) => {
    held.delete(e.pointerId)
    if (held.size || !waiting) return
    waiting = false
    // After the board has finished with the pointer, so a drag that moved something counts as unsaved.
    window.setTimeout(() => void check())
  }
  window.addEventListener('pointerup', release, true)
  window.addEventListener('pointercancel', release, true)
  window.addEventListener('focus', () => void check())
  document.addEventListener('visibilitychange', () => void check())
}
