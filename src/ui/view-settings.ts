import { registerCommand } from './commands'
import { setLocale } from './i18n'

// View preferences that live in the browser, not in the board file.
export type ViewSettings = {
  theme: 'dark' | 'light'
  grid: boolean
  toolbar: boolean
  pages: boolean
  snapGrid: boolean
  snapObjects: boolean
  // The logo plays on its own now and then (brand/buddy.ts).
  playful: boolean
}

const KEY = 'board.view'
// Moving is free by default; elements still snap to each other. Grid snapping is opt-in.
const DEFAULTS: ViewSettings = { theme: 'dark', grid: true, toolbar: true, pages: true, snapGrid: false, snapObjects: true, playful: true }
// Bumped when a default changes in a way stored settings should not keep.
const VERSION = 2

function read(): ViewSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ViewSettings> & { v?: number }
    // Version 1 saved Snap to Grid as on for everyone; that was the old default, not a choice.
    if ((stored.v ?? 1) < 2) delete stored.snapGrid
    delete stored.v
    return { ...DEFAULTS, ...stored }
  } catch {
    return { ...DEFAULTS }
  }
}

let settings = read()
const listeners = new Set<(s: ViewSettings) => void>()

function apply(): void {
  const root = document.documentElement
  root.dataset.theme = settings.theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.theme === 'dark' ? '#141617' : '#f1f2f3')
}

export const view = {
  get: () => settings,
  set(patch: Partial<ViewSettings>): void {
    settings = { ...settings, ...patch }
    localStorage.setItem(KEY, JSON.stringify({ ...settings, v: VERSION }))
    apply()
    for (const fn of listeners) fn(settings)
  },
  subscribe(fn: (s: ViewSettings) => void): () => void {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}

type FullScreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void }
type FullScreenElement = HTMLElement & { webkitRequestFullscreen?: () => void }

// Older Safari only has the prefixed calls.
export const isFullScreen = () => !!(document.fullscreenElement ?? (document as FullScreenDocument).webkitFullscreenElement)

function toggleFullScreen(): void {
  const doc = document as FullScreenDocument
  const root = document.documentElement as FullScreenElement
  if (isFullScreen()) {
    if (document.exitFullscreen) void document.exitFullscreen().catch(() => {})
    else doc.webkitExitFullscreen?.()
  } else if (root.requestFullscreen) {
    void root.requestFullscreen().catch(() => {})
  } else root.webkitRequestFullscreen?.()
}

export function registerViewCommands(): void {
  apply()
  registerCommand('darkMode', () => view.set({ theme: settings.theme === 'dark' ? 'light' : 'dark' }))
  registerCommand('showGrid', () => view.set({ grid: !settings.grid }))
  registerCommand('toolbar', () => view.set({ toolbar: !settings.toolbar }))
  registerCommand('pages', () => view.set({ pages: !settings.pages }))
  registerCommand('snapGrid', () => view.set({ snapGrid: !settings.snapGrid }))
  registerCommand('snapObjects', () => view.set({ snapObjects: !settings.snapObjects }))
  registerCommand('playfulLogo', () => view.set({ playful: !settings.playful }))
  registerCommand('fullScreen', toggleFullScreen)
  registerCommand('languageEnglish', () => setLocale('en'))
  registerCommand('languageVietnamese', () => setLocale('vi'))
}
