import { expect, shape, test, type App } from './app'

// The panels along the bottom (page tabs, Undo and Redo, the tools, search, zoom)
// stay on screen and clear of each other, on a computer and on an iPad held either
// way. Where the row of tools leaves no room, the page tabs go up under the menu bar.

const SIZES = [
  { name: 'a desktop', width: 1440, height: 900, finger: false, pagesUp: false },
  { name: 'a laptop', width: 1280, height: 800, finger: false, pagesUp: false },
  { name: 'an iPad on its side', width: 1180, height: 820, finger: true, pagesUp: true },
  { name: 'an iPad upright', width: 820, height: 1180, finger: true, pagesUp: true },
  { name: 'an iPad mini upright', width: 744, height: 1133, finger: true, pagesUp: true },
]

const PANELS = {
  pages: '.ui-dock--bottom-left',
  history: '.ui-panel--history',
  tools: '.ui-dock--bottom-center > .ui-panel:not(.ui-panel--history, .ui-panel--search)',
  search: '.ui-panel--search',
  zoom: '.ui-dock--bottom-right',
  menu: '.ui-dock--top-left',
  title: '.ui-dock--top-right',
}

// A board with enough pages that the tabs would run under the tools if left alone.
async function manyPages(app: App) {
  const now = '2026-11-29T00:00:00.000Z'
  const titles = ['Overview', 'Second page', 'Plans', 'Ideas', 'Notes']
  await app.open({
    format: 'board',
    version: 1,
    meta: { title: 'Pages', created: now, updated: now },
    pages: titles.map((title, i) => ({ id: `p${i}`, title, order: i ? [] : ['a'] })),
    elements: { a: shape('a', 100, 100) },
  })
}

for (const size of SIZES) {
  test.describe(`on ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: size.finger, isMobile: size.finger })

    test('the panels stay on screen and clear of each other', async ({ app, page }) => {
      await manyPages(app)
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(size.finger)
      await expect(page.locator('.ui-page-tab')).toHaveCount(5)

      const boxes = await page.evaluate((panels) => {
        const out: Record<string, { left: number; right: number; top: number; bottom: number }> = {}
        for (const [name, query] of Object.entries(panels)) {
          const r = document.querySelector(query)!.getBoundingClientRect()
          out[name] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        }
        return out
      }, PANELS)
      for (const [name, b] of Object.entries(boxes)) {
        expect(b.right - b.left, `${name} is shown`).toBeGreaterThan(0)
        expect(b.left, `${name} on screen`).toBeGreaterThanOrEqual(0)
        expect(b.right, `${name} on screen`).toBeLessThanOrEqual(size.width)
        expect(b.bottom, `${name} on screen`).toBeLessThanOrEqual(size.height)
      }
      const names = Object.keys(boxes)
      for (const [i, a] of names.entries())
        for (const b of names.slice(i + 1)) {
          const p = boxes[a]
          const q = boxes[b]
          const overlap = p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom
          expect(overlap, `${a} and ${b} overlap`).toBe(false)
        }
      expect(boxes.pages.top < boxes.tools.top, 'page tabs above the tools').toBe(size.pagesUp)
    })
  })
}
