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

test('gives a table row the height it asks for, and lets a longer text grow it', async ({ app, page }) => {
  const long = 'A note long enough to wrap onto several lines in a narrow column, well past its row.'
  await app.board([
    {
      id: 'tb',
      type: 'table',
      x: 100,
      y: 100,
      w: 240,
      h: 300,
      cols: { c1: { at: 0, w: 120 }, c2: { at: 1, w: 120 } },
      rows: {
        r0: { at: 0, cells: { c1: 'Name', c2: 'Formula' } },
        r1: { at: 1, h: 96, cells: { c1: 'Tall' } },
        r2: { at: 2, h: 48, cells: { c1: long } },
        r3: { at: 3, h: 24, cells: { c1: 'Short' } },
      },
      spans: [{ row: 'r1', col: 'c2', rows: 2, cols: 1 }],
    },
  ])
  const height = async (row: string, col = 'c1') => (await page.locator(`.board-world [data-id="tb"] [data-row="${row}"][data-col="${col}"]`).boundingBox())!.height
  // A row without a height fits its line of text; one with a height is at least that tall.
  const line = await height('r0')
  expect(line).toBeLessThan(48)
  expect(await height('r1')).toBeCloseTo(96, 0)
  // Text longer than the row grows it, as in an export.
  expect(await height('r2')).toBeGreaterThan(48)
  // A height below a line of text still leaves room for the line.
  expect(await height('r3')).toBeCloseTo(line, 0)
  // A cell spanning rows covers them all.
  expect(await height('r1', 'c2')).toBeCloseTo(96 + (await height('r2')), 0)
  // The selection frame follows the table as drawn.
  await app.select('tb')
  const table = (await page.locator('.board-world [data-id="tb"]').boundingBox())!
  // Rows, and the table's border above and below.
  expect(table.height).toBeCloseTo(line + 96 + (await height('r2')) + line + 2, 0)
  const corner = (await page.locator('.board-overlay .ov-handle[data-handle="se"]').boundingBox())!
  expect(corner.y + corner.height / 2).toBeCloseTo(table.y + table.height, -1)
})
