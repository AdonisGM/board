import { expect, shape, test, type App } from './app'

// After a link inside the board flies away, a button leads back to where it was
// followed from, and goes once the view is back there or another page is picked.

const now = '2026-11-29T00:00:00.000Z'
type Cam = { x: number; y: number; z: number; moving: boolean }

const back = (app: App) => app.page.locator('.ui-link-back-go')
const current = (app: App) => app.page.locator('.ui-page-current-text')

// The camera once it has landed.
async function landed(app: App): Promise<Cam> {
  await app.page.waitForFunction(() => !(window as never as { boardDev: { camera: Cam } }).boardDev.camera.moving)
  return app.page.evaluate(() => {
    const { camera } = (window as never as { boardDev: { camera: { get(): Cam } } }).boardDev
    return camera.get()
  })
}

async function follow(app: App, id: string) {
  await app.page.click(`.board-world [data-id="${id}"]`, { button: 'right' })
  await app.page.click('.ui-board-menu [data-command=openLink]')
}

const expectAt = (cam: Cam, x: number, y: number, z: number) => {
  expect(cam.x).toBeCloseTo(x, 0)
  expect(cam.y).toBeCloseTo(y, 0)
  expect(cam.z).toBeCloseTo(z, 3)
}

test('a link far along the page offers the way back, which goes there and then away', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 3000, 2000)])
  await follow(app, 'a')
  await expect(back(app)).toHaveText('Back to where you were')
  expect((await landed(app)).x).toBeLessThan(-1000)
  await back(app).click()
  await expect(back(app)).toBeHidden()
  expectAt(await landed(app), 0, 0, 1)
  await expect(back(app)).toBeHidden()
  // Go Back still steps back through the jumps, as before.
  await expect(page.locator('.ui-navbar [data-command=goBack]')).toHaveAttribute('aria-disabled', 'false')
})

test('the button goes once the view is back near where the link was followed from, by hand', async ({ app }) => {
  await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 3000, 2000)])
  await follow(app, 'a')
  await expect(back(app)).toBeVisible()
  const there = await landed(app)
  await app.camera(there.x + 60, there.y, there.z)
  await expect(back(app)).toBeVisible()
  await app.camera(40, -30, 1.2)
  await expect(back(app)).toBeHidden()
})

test('a link to something already in view offers no way back', async ({ app }) => {
  // b is about the middle of the screen at 100%.
  await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 580, 360)])
  await follow(app, 'a')
  await landed(app)
  await expect(back(app)).toBeHidden()
})

test('links followed one after another go back one at a time', async ({ app }) => {
  await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 3000, 2000, { href: '#c' }), shape('c', -3000, 3000)])
  await follow(app, 'a')
  await expect(back(app)).toBeVisible()
  const atB = await landed(app)
  await follow(app, 'b')
  await expect(back(app)).toBeVisible()
  await landed(app)
  await back(app).click()
  await expect(back(app)).toBeVisible()
  const again = await landed(app)
  expectAt(again, atB.x, atB.y, atB.z)
  await back(app).click()
  await expect(back(app)).toBeHidden()
  expectAt(await landed(app), 0, 0, 1)
})

async function pages(app: App) {
  await app.open({
    format: 'board',
    version: 1,
    meta: { title: 'Pages', created: now, updated: now },
    pages: [
      { id: 'p1', title: 'Overview', order: ['a'] },
      { id: 'p2', title: 'Plans', order: ['b'] },
      { id: 'p3', title: 'Notes', order: [] },
    ],
    elements: { a: shape('a', 100, 100, { href: '#b' }), b: shape('b', 300, 200) },
  })
  await app.camera(0, 0, 1)
}

test('a link to another page offers the way back to the page it was on, and to the same view', async ({ app }) => {
  await pages(app)
  await follow(app, 'a')
  await expect(current(app)).toHaveText('Plans')
  await expect(back(app)).toHaveText('Back to Overview')
  await back(app).click()
  await expect(current(app)).toHaveText('Overview')
  await expect(back(app)).toBeHidden()
  expectAt(await landed(app), 0, 0, 1)
})

test('picking another page, or opening another board, takes the way back away', async ({ app, page }) => {
  await pages(app)
  await follow(app, 'a')
  await expect(back(app)).toBeVisible()
  await page.click('.ui-page-current')
  await page.click('.ui-page-row:has-text("Notes")')
  await expect(back(app)).toBeHidden()
  await page.click('.ui-page-current')
  await page.click('.ui-page-row:has-text("Plans")')
  await expect(back(app)).toBeHidden()

  await page.click('.ui-page-current')
  await page.click('.ui-page-row:has-text("Overview")')
  await follow(app, 'a')
  await expect(back(app)).toBeVisible()
  await app.board([shape('x', 0, 0)])
  await expect(back(app)).toBeHidden()
})

test('closing the button, or an address ending in #id, leaves no way back', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 3000, 2000)])
  await follow(app, 'a')
  await expect(back(app)).toBeVisible()
  await page.click('.ui-link-back-close')
  await expect(back(app)).toBeHidden()

  await app.camera(0, 0, 1)
  await page.evaluate(() => (location.hash = '#a'))
  await page.evaluate(() => (location.hash = '#b'))
  await landed(app)
  await page.waitForTimeout(200)
  await expect(back(app)).toBeHidden()
})

test('the button sits above the properties bar while something is selected', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 3000, 2000)])
  await follow(app, 'a')
  await expect(back(app)).toBeVisible()
  await landed(app)
  await app.select('b')
  await expect(page.locator('.ui-dock--context')).toBeVisible()
  const button = (await page.locator('.ui-dock--link-back').boundingBox())!
  const props = (await page.locator('.ui-dock--context').boundingBox())!
  expect(button.y + button.height).toBeLessThanOrEqual(props.y)
  // The selection does not count as moving away or back.
  await expect(back(app)).toBeVisible()
})
