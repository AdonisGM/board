import { expect, shape, test, type App } from './app'

// The panels (the menu bar, the page and the title along the top; Undo and Redo,
// the tools, search and zoom along the bottom) stay on screen and clear of each
// other, on a computer and on an iPad held either way. Where the title and the page
// would run into the menu bar, they go down a row.

const SIZES = [
  { name: 'a desktop', width: 1440, height: 900, finger: false, below: false },
  { name: 'a laptop', width: 1280, height: 800, finger: false, below: false },
  { name: 'an iPad on its side', width: 1180, height: 820, finger: true, below: false },
  { name: 'an iPad upright', width: 820, height: 1180, finger: true, below: true },
  { name: 'an iPad mini upright', width: 744, height: 1133, finger: true, below: true },
]

const PANELS = {
  pages: '.ui-panel--pages',
  history: '.ui-panel--history',
  tools: '.ui-dock--bottom-center > .ui-panel:not(.ui-panel--history, .ui-panel--search)',
  search: '.ui-panel--search',
  zoom: '.ui-dock--bottom-right',
  menu: '.ui-dock--top-left',
  title: '.ui-dock--top-right > .ui-panel:not(.ui-panel--pages)',
}

// A board with several pages, and long names for the title and the page on screen.
async function manyPages(app: App) {
  const now = '2026-11-29T00:00:00.000Z'
  const titles = ['Giới thiệu hệ thống Core BO', 'Second page', 'Plans', 'Ideas', 'Notes']
  await app.open({
    format: 'board',
    version: 1,
    meta: { title: 'Giới thiệu hệ thống Core BO', created: now, updated: now },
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
      await expect(page.locator('.ui-page-current')).toHaveText('Giới thiệu hệ thống Core BO')
      // The top row is fitted on the frame after the board opens.
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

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
      expect(boxes.pages.top > boxes.menu.bottom, 'the page and title a row below the menu bar').toBe(size.below)
      expect(boxes.pages.top, 'the page beside the title').toBe(boxes.title.top)
    })
  })
}

test.describe('on an iPad on its side, below Safari’s tab bar', () => {
  test.use({ viewport: { width: 1180, height: 560 }, hasTouch: true, isMobile: true })

  test('a menu taller than the screen scrolls by finger, in front of the toolbar', async ({ app, page, browserName }) => {
    await manyPages(app)
    await page.tap('#ui-menu-trigger-view')
    const menu = page.locator('.ui-menu')
    const box = (await menu.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(560)
    // The menu covers part of the toolbar, and is what a finger there touches.
    const tools = (await page.locator('.ui-toolbar').boundingBox())!
    const x = Math.max(box.x, tools.x) + 10
    const y = tools.y + tools.height / 2
    expect(x).toBeLessThan(box.x + box.width)
    expect(await page.evaluate(([px, py]) => !!document.elementFromPoint(px, py)?.closest('.ui-menu'), [x, y] as const)).toBe(true)

    const last = menu.locator('[data-command=languageVietnamese]')
    expect((await last.boundingBox())!.y).toBeGreaterThan(560)
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.synthesizeScrollGesture', { x: box.x + box.width / 2, y: box.y + box.height - 40, yDistance: -600, gestureSourceType: 'touch', speed: 2000 })
    } else await menu.evaluate((el) => (el.scrollTop = el.scrollHeight))
    await expect.poll(() => menu.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await last.tap()
    await expect(page.locator('html')).toHaveAttribute('lang', 'vi')
  })
})
