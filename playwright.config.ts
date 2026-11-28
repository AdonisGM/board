import { defineConfig } from '@playwright/test'

// Browser tests (e2e/). They drive the app on its own dev server, because they
// lean on the development helpers in src/dev.ts (window.boardDev).
const PORT = 5199

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: 4,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    acceptDownloads: true,
  },
  // Chromium and WebKit (Safari's engine), each with its own user agent: the
  // device presets would pass Chrome off as Windows, and the app picks ⌘ or Ctrl
  // for its shortcuts from it, while tests press ControlOrMeta for the machine
  // they run on. Firefox is left out: Playwright's build of it does not start on
  // every macOS; add it where it does.
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  // Its own dev server, beside any you have running: a separate cache (vite.config.ts),
  // so Vite's guard against two servers of one project can be passed.
  webServer: {
    command: `BOARD_E2E=1 pnpm exec vite --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
})
