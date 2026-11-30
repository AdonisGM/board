import { documentStore } from '../model/document'
import { t } from '../ui/i18n'
import { toast } from '../ui/notices'
import { reopenFile } from './open'
import { changedOnDisk, isWriting, resolveConflict, setReopen } from './save'

// When the tab comes back into view, the open file is compared with the one on
// disk (where the browser gives Board the file: Chrome and Edge). If something
// else has changed it, it is read again at once when nothing here is unsaved;
// otherwise a notice says so and offers to reload, and nothing is lost until
// someone chooses. Save asks the same before writing over it (save.ts).

type ReadHandle = FileSystemFileHandle & { queryPermission?(options: { mode: 'read' }): Promise<PermissionState> }

export function installDiskWatch(): void {
  setReopen(reopenFile)
  let checking = false
  // The change already told about, so coming back again does not repeat the notice.
  let told: number | null = null

  const check = async () => {
    const { doc } = documentStore.get()
    if (checking || document.visibilityState !== 'visible' || !doc?.handle || isWriting()) return
    checking = true
    try {
      // Only where access was given already: asking for it needs a click.
      const handle = doc.handle as ReadHandle
      if (handle.queryPermission && (await handle.queryPermission({ mode: 'read' })) !== 'granted') return
      const modified = await changedOnDisk(doc)
      if (modified === null || documentStore.get().doc !== doc || isWriting()) return
      // Words still being typed into the board are not saved yet either.
      const typing = !!document.querySelector('.board-text-editor')
      if (doc.saved && !typing) {
        await reopenFile(doc.handle)
        return
      }
      if (told === modified) return
      told = modified
      toast(t.notices.changedOnDisk(doc.name), { label: t.notices.reload, run: () => void resolveConflict(doc, 'notice') })
    } finally {
      checking = false
    }
  }

  window.addEventListener('focus', () => void check())
  document.addEventListener('visibilitychange', () => void check())
}
