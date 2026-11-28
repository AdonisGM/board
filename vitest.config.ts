import { defineConfig } from 'vitest/config'

// Node, not a DOM: format/ must work without a browser.
export default defineConfig({
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
})
