import { expect, shape, test, type App } from './app'

// The page on screen sits in its own panel beside the board's title. Its list goes
// to another page and, on an editable board, adds, renames, moves and deletes
// pages. However a page is reached (a link, undo), the panel follows.

const now = '2026-11-29T00:00:00.000Z'

async function threePages(app: App, extra: Record<string, unknown> = {}) {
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
    ...extra,
  })
}

const current = (app: App) => app.page.locator('.ui-page-current-text')
const list = (app: App) => app.page.locator('.ui-page-menu')
const row = (app: App, title: string) => app.page.locator(`.ui-page-row:has-text("${title}")`)
const titles = (app: App) =>
  app.page.evaluate(() => (window as never as { boardDev: { document: { get(): { doc: { board: { pages: { title: string }[] } } } } } }).boardDev.document.get().doc.board.pages.map((p) => p.title))

test('the panel beside the title shows the page on screen, and its list goes to another', async ({ app, page }) => {
  await threePages(app)
  await expect(current(app)).toHaveText('Overview')
  await page.click('.ui-page-current')
  await expect(page.locator('.ui-page-row')).toHaveText(['Overview', 'Plans', 'Notes'])
  await expect(page.locator('.ui-page-row[aria-checked=true]')).toHaveText('Overview')
  await row(app, 'Plans').click()
  await expect(list(app)).toHaveCount(0)
  await expect(current(app)).toHaveText('Plans')
  await expect(page.locator('.board-world [data-id="b"]')).toBeVisible()
  await expect(page.locator('.board-world [data-id="a"]')).toHaveCount(0)

  // A click outside closes the list, and so does a second click on the panel.
  await page.click('.ui-page-current')
  await expect(list(app)).toBeVisible()
  await page.mouse.click(700, 500)
  await expect(list(app)).toHaveCount(0)
  await page.click('.ui-page-current')
  await page.click('.ui-page-current')
  await expect(list(app)).toHaveCount(0)
})

test('a link to an element on another page goes there, and undo comes back to it; the panel follows', async ({ app, page }) => {
  await threePages(app)
  await page.click('.board-world [data-id="a"]', { button: 'right' })
  await page.click('.ui-board-menu [data-command=openLink]')
  await expect(current(app)).toHaveText('Plans')

  await app.camera(0, 0, 1)
  await app.drag(await app.centre('b'), { x: 80, y: 0 })
  expect(await app.el('b')).toMatchObject({ x: 380, y: 200 })
  await page.click('.ui-page-current')
  await row(app, 'Overview').click()
  await expect(current(app)).toHaveText('Overview')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(current(app)).toHaveText('Plans')
  expect(await app.el('b')).toMatchObject({ x: 300, y: 200 })
})

test('the list adds, renames, moves and deletes pages, each one step to undo', async ({ app, page }) => {
  await threePages(app)
  await page.click('.ui-page-current')
  await page.click('.ui-page-add-item')
  const input = page.locator('.ui-page-input')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('Page 4')
  await page.keyboard.type('Ideas')
  await page.keyboard.press('Enter')
  await expect(current(app)).toHaveText('Ideas')
  expect(await titles(app)).toEqual(['Overview', 'Plans', 'Notes', 'Ideas'])

  await row(app, 'Notes').hover()
  await row(app, 'Notes').locator('[data-action=rename]').click()
  await expect(input).toBeFocused()
  await page.keyboard.type('Journal')
  await page.keyboard.press('Enter')
  expect(await titles(app)).toEqual(['Overview', 'Plans', 'Journal', 'Ideas'])

  // Dragged up past the first page.
  const from = (await row(app, 'Ideas').boundingBox())!
  const to = (await row(app, 'Overview').boundingBox())!
  await app.drag({ x: from.x + 60, y: from.y + from.height / 2 }, { x: 0, y: to.y + 4 - (from.y + from.height / 2) })
  expect(await titles(app)).toEqual(['Ideas', 'Overview', 'Plans', 'Journal'])
  await expect(list(app)).toBeVisible()
  await expect(current(app)).toHaveText('Ideas')

  // An empty page goes at once; one with something on it after asking.
  await row(app, 'Journal').hover()
  await row(app, 'Journal').locator('[data-action=delete]').click()
  expect(await titles(app)).toEqual(['Ideas', 'Overview', 'Plans'])
  await row(app, 'Plans').hover()
  await row(app, 'Plans').locator('[data-action=delete]').click()
  await page.click('.ui-confirm .ui-button--primary')
  await expect.poll(() => titles(app)).toEqual(['Ideas', 'Overview'])
  expect(await app.el('b')).toBeUndefined()

  const steps = [
    ['Ideas', 'Overview', 'Plans'],
    ['Ideas', 'Overview', 'Plans', 'Journal'],
    ['Overview', 'Plans', 'Journal', 'Ideas'],
    ['Overview', 'Plans', 'Notes', 'Ideas'],
    ['Overview', 'Plans', 'Notes', 'Page 4'],
    ['Overview', 'Plans', 'Notes'],
  ]
  for (const step of steps) {
    await page.keyboard.press('ControlOrMeta+z')
    expect(await titles(app)).toEqual(step)
  }
  expect(await app.el('b')).toMatchObject({ x: 300, y: 200 })
})

test('the list works from the keyboard', async ({ app, page }) => {
  await threePages(app)
  const button = page.locator('.ui-page-current')
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(row(app, 'Overview')).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(current(app)).toHaveText('Plans')
  await expect(list(app)).toHaveCount(0)
  await expect(button).toBeFocused()

  // ↓ opens it on the page on screen; Alt+↓ moves that page, F2 renames it, Escape closes the list.
  await page.keyboard.press('ArrowDown')
  await expect(row(app, 'Plans')).toBeFocused()
  await page.keyboard.press('Alt+ArrowDown')
  expect(await titles(app)).toEqual(['Overview', 'Notes', 'Plans'])
  await page.keyboard.press('F2')
  await expect(page.locator('.ui-page-input')).toBeFocused()
  await page.keyboard.type('Roadmap')
  await page.keyboard.press('Enter')
  expect(await titles(app)).toEqual(['Overview', 'Notes', 'Roadmap'])
  await expect(row(app, 'Roadmap')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(list(app)).toHaveCount(0)
  await expect(button).toBeFocused()
  await expect(current(app)).toHaveText('Roadmap')
})

test('on a read-only board the list only goes to pages', async ({ app, page }) => {
  await threePages(app, { version: 2 })
  await expect(page.locator('.ui-board-badge')).toHaveText('Read-only')
  await page.click('.ui-page-current')
  await expect(page.locator('.ui-page-row')).toHaveCount(3)
  await expect(page.locator('.ui-page-menu :is(.ui-page-action, .ui-page-grip, .ui-page-add-item)')).toHaveCount(0)
  await row(app, 'Notes').click()
  await expect(current(app)).toHaveText('Notes')
})

test('Window › Pages hides the panel and shows it again', async ({ app, page }) => {
  await threePages(app)
  const panel = page.locator('.ui-panel--pages')
  await expect(panel).toBeVisible()
  await app.menu('window', 'pages')
  await expect(panel).toBeHidden()
  await expect(page.locator('.ui-board-info')).toBeVisible()
  await app.menu('window', 'pages')
  await expect(panel).toBeVisible()
})

test.describe('by finger', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  test('a tap opens the list, with its edits in reach, and another tap goes to a page', async ({ app, page }) => {
    await threePages(app)
    await page.tap('.ui-page-current')
    await expect(row(app, 'Plans').locator('[data-action=delete]')).toBeVisible()
    await expect(row(app, 'Plans').locator('.ui-page-grip')).toBeVisible()
    await row(app, 'Plans').locator('.ui-menu-label').tap()
    await expect(current(app)).toHaveText('Plans')
    await expect(list(app)).toHaveCount(0)
  })
})
