import { confirmDiscard } from './save'
import { openFile } from './open'

// The built app keeps itself for offline use (sw.js, written by vite.config.ts),
// and once installed, Chrome can open .board files in it: a double-click on
// one, or Open With, starts the app with the file in its launch queue. With the
// file comes its handle, so Save writes back to it.

type LaunchParams = { files: FileSystemFileHandle[] }
type LaunchWindow = Window & { launchQueue?: { setConsumer(consumer: (params: LaunchParams) => void): void } }

export function installOffline(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    // Not on plain http (a LAN address): the app then simply works online only.
    void navigator.serviceWorker.register('./sw.js').catch(() => {})
  }
  ;(window as LaunchWindow).launchQueue?.setConsumer(async ({ files }) => {
    const [handle] = files
    if (!handle || !(await confirmDiscard())) return
    await openFile(await handle.getFile(), handle)
  })
}
