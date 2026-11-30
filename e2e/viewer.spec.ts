import { expect, shape, test } from './app'

test('starts on the start screen', async ({ app, page }) => {
  void app
  await expect(page).toHaveTitle('AdonisGM | Board')
  await expect(page.locator('.ui-empty-button')).toHaveCount(2)
})

test('opens the example and moves between its pages', async ({ app, page }) => {
  await app.openExample()
  await expect(page).toHaveTitle('Board showcase · AdonisGM | Board')
  await expect(page.locator('.ui-board-info')).toContainText('48 items')
  await page.click('.ui-page-current')
  await page.click('.ui-page-row:has-text("Second page")')
  await expect(page.locator('.ui-page-current')).toHaveText('Second page')
  await expect(page.locator('.board-world [data-id="s-rect"]')).toHaveCount(0)
  await page.click('.ui-page-current')
  await page.click('.ui-page-row:has-text("Overview")')
  await expect(page.locator('.board-world [data-id="s-rect"]')).toBeVisible()
})

test('finds words without their accents', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { kind: 'note', text: 'Cà phê sáng' }), shape('b', 300, 100, { text: 'Trà chiều' })])
  await page.click('.board', { position: { x: 900, y: 600 } })
  await page.keyboard.press('ControlOrMeta+f')
  await page.keyboard.type('ca phe')
  await expect(page.locator('.ui-search-item')).toHaveCount(1)
  await expect(page.locator('.ui-search-item')).toContainText('Cà phê')
})

test('switches the theme and remembers it', async ({ app, page }) => {
  await app.newBoard()
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme)
  expect(await theme()).toBe('dark')
  await app.menu('view', 'darkMode')
  expect(await theme()).toBe('light')
  await page.reload()
  await page.waitForFunction(() => 'boardDev' in window)
  expect(await theme()).toBe('light')
})

test('switches the language at once, keeping the board as it was', async ({ app, page }) => {
  await app.openExample()
  await app.select('s-rect', 's-pill')
  await page.keyboard.press('Shift+ArrowRight')
  await app.menu('view', 'languageVietnamese')
  await expect(page.locator('#ui-menu-trigger-file')).toHaveText('Tệp')
  await expect(page.locator('.ui-board-info')).toContainText('48 mục')
  expect(await app.selection()).toEqual(['s-rect', 's-pill'])
  // Undo still undoes the move made before the switch.
  const moved = (await app.el('s-rect')).x
  await page.keyboard.press('ControlOrMeta+z')
  expect((await app.el('s-rect')).x).toBeLessThan(moved)
  await app.menu('view', 'languageEnglish')
  await expect(page.locator('#ui-menu-trigger-file')).toHaveText('File')
})

test('draws a big board on one canvas when zoomed far out', async ({ app, page }) => {
  await page.evaluate(() => (window as never as { boardDev: { stress(n: number, a: boolean): Promise<void> } }).boardDev.stress(2000, true))
  await app.dismissToasts()
  const far = page.locator('.board-far')
  await app.camera(20, 20, 0.08)
  await expect(far).toBeVisible()
  await expect(page.locator('.board-world')).toHaveCSS('visibility', 'hidden')
  await app.camera(0, 0, 1)
  await expect(far).toBeHidden()
  await expect(page.locator('.board-world')).toHaveCSS('visibility', 'visible')
})
