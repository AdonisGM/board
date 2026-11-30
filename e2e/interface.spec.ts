import { expect, shape, test } from './app'

test('File › Export opens on hover and works from the keyboard', async ({ app, page }) => {
  await app.openExample()
  await page.click('#ui-menu-trigger-file')
  await page.hover('[data-submenu=export]')
  const sub = page.locator('.ui-submenu')
  await expect(sub.locator('.ui-menu-item')).toHaveText(['PNG Image…⇧⌘E', 'SVG Image…', 'PDF Document…', 'JSON Canvas…'].map((t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('⇧⌘E', '.*'))))
  await page.hover('.ui-menu [data-command=import]')
  await expect(sub).toHaveCount(0)
  await page.focus('[data-submenu=export]')
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.ui-submenu [data-command=exportPng]')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.ui-submenu')).toHaveCount(0)
  await expect(page.locator('[data-submenu=export]')).toBeFocused()
})

test('the logo waves with a floating hand, leaving the panels where they are', async ({ app, page }) => {
  await app.newBoard()
  const menu = page.locator('.ui-dock--top-left .ui-panel--bar')
  const before = await menu.boundingBox()
  await page.evaluate(() => (window as never as { boardDev: { buddy: { play(a: string): void } } }).boardDev.buddy.play('wave'))
  await expect(page.locator('.ui-buddy-hand')).toBeVisible()
  await expect(page.locator('.ui-buddy-bubble')).toBeVisible()
  expect(await menu.boundingBox()).toEqual(before)
})

test('the logo explains a tool the first time it is picked', async ({ app, page }) => {
  await app.newBoard()
  await page.click('[data-command=toolArrow]')
  // One of the Arrow tool's lines, picked at random, typed out word by word.
  const lines = await page.evaluate(async () => {
    const path = '/src/ui/i18n.ts'
    const { t } = await import(path)
    return t.buddy.tools.toolArrow as string[]
  })
  await expect(page.locator('.ui-buddy-bubble')).toBeVisible()
  // The whole line sizes the bubble from the start (unseen while it types).
  expect(lines).toContain(await page.locator('.ui-buddy-full').textContent())
})

test('View › Playful Logo turns the play off and remembers it', async ({ app, page }) => {
  await app.newBoard()
  await app.menu('view', 'playfulLogo')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('board.view') ?? '{}').playful)).toBe(false)
  await page.click('[data-command=toolArrow]')
  await page.waitForTimeout(800)
  await expect(page.locator('.ui-buddy-bubble')).toHaveCount(0)
})

test('five quick clicks on the logo throw a party that ends, and the properties bar does not hop after it', async ({ app, page }) => {
  await app.board([shape('a', 200, 150)])
  for (let i = 0; i < 5; i++) await page.click('.ui-brand-btn')
  const ui = page.locator('.ui')
  await expect(ui).toHaveClass(/is-party/)
  await expect(ui).not.toHaveClass(/is-party/, { timeout: 4000 })
  await expect(page.locator('.ui-brand-btn')).not.toHaveClass(/is-spinning/)

  await app.select('a')
  const context = page.locator('.ui-dock--context')
  await expect(context).toBeVisible()
  expect(await context.evaluate((dock) => dock.getAnimations().length)).toBe(0)
})

test('over the board the panels dim a little, but the logo never does', async ({ app, page }) => {
  await app.board([shape('big', -200, -200, { w: 3000, h: 2000 })])
  await page.addStyleTag({ content: '.ui-fade, .ui-fade * { transition: none !important; }' })
  await page.mouse.move(640, 400)
  const opacity = (selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el).opacity)
  await expect(page.locator('.ui-dock--top-left')).toHaveAttribute('data-covered', 'true')
  await expect.poll(() => opacity('.ui-dock--top-left .ui-panel--bar')).toBe('0.6')
  expect(await opacity('.ui-dock--top-left')).toBe('1')
  expect(await opacity('.ui-panel--brand')).toBe('1')
  await page.hover('#ui-menu-trigger-file')
  await expect.poll(() => opacity('.ui-dock--top-left .ui-panel--bar')).toBe('1')
})

test('About links to the code on GitHub, in a new tab', async ({ app, page }) => {
  await app.menu('help', 'about')
  const link = page.locator('.ui-about-link')
  await expect(link).toHaveText('AdonisGM/board')
  await expect(link).toHaveAttribute('href', 'https://github.com/AdonisGM/board')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
})
