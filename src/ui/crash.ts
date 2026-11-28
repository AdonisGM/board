import { saveDraftNow } from '../storage/drafts'
import { t } from './i18n'
import { toast } from './notices'

// An error nothing caught. The board is kept at once in this tab's draft, and a
// short note says so, with a way to reload (which brings the draft back). The
// note shows at most once a minute, so a fault that repeats does not flood the
// screen. Errors from elsewhere (browser extensions) and a known harmless one
// are let be; every error still reaches the console.

const QUIET = 60_000
const HARMLESS = /ResizeObserver loop/
// Errors raised by browser extensions running in the page.
const EXTENSION = /^(chrome|moz|safari|safari-web)-extension:/

export function installErrorNotice(): void {
  let shown = 0
  const report = (error: unknown, file?: string) => {
    const message = error instanceof Error ? error.message : String(error ?? '')
    if (HARMLESS.test(message) || (error instanceof DOMException && error.name === 'AbortError')) return
    if (file && EXTENSION.test(file)) return
    try {
      saveDraftNow()
    } catch {
      // The draft is a safety net; failing to write it must not throw again here.
    }
    if (Date.now() - shown < QUIET) return
    shown = Date.now()
    toast(t.crash.message, { label: t.crash.reload, run: () => location.reload() })
  }
  window.addEventListener('error', (e) => report(e.error ?? e.message, e.filename))
  window.addEventListener('unhandledrejection', (e) => report(e.reason))
}
