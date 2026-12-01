import type { Page } from '@playwright/test'
import { expect, test, type App } from './app'

// A formula in LaTeX, drawn by KaTeX in a frame on the board.

const embeds = async (app: App) => Object.values(await app.elements()).filter((e) => e.type === 'html')
const frame = (page: Page) => page.frameLocator('.board-world .el--html')
// KaTeX splits a formula into many spans; the source rides along in its MathML.
const source = (page: Page) => frame(page).locator('.katex-mathml annotation')

async function typeFormula(app: App, latex: string) {
  await app.page.click('[data-command=toolEmbed]')
  await app.page.mouse.click(640, 400)
  await app.page.click('.ui-form-kinds [data-kind=latex]')
  await app.page.fill('.ui-form .ui-field--code', latex)
}

async function embedFormula(app: App, latex: string) {
  await typeFormula(app, latex)
  await app.page.click('.ui-form .ui-button--primary')
}

const wide = String.raw`\frac{a}{b} + \sqrt{x^2+1} = \sum_{k=1}^{n} k`

test('the Embed tool draws a LaTeX formula in a frame shaped like it', async ({ app, page }) => {
  await app.board([], 'Math')
  await typeFormula(app, wide)
  // The dialog shows it as it will be drawn.
  await expect(page.frameLocator('.ui-form-preview').locator('.katex-mathml annotation')).toHaveText(wide)
  await page.click('.ui-form .ui-button--primary')
  await expect(source(page)).toHaveText(wide)
  const [el] = await embeds(app)
  expect(el.html).toContain('<meta name="board-embed" content="latex">')
  expect(el.state).toEqual({ latex: wide })
  expect(el.w / el.h).toBeGreaterThan(2.5)
})

test('delimiters copied along with a formula are left out', async ({ app }) => {
  await app.board([], 'Math')
  await embedFormula(app, '$$ E = mc^2 $$')
  await expect(source(app.page)).toHaveText('E = mc^2')
  const [el] = await embeds(app)
  expect(el.state).toEqual({ latex: 'E = mc^2' })
})

test('every font a formula uses is in its frame, whatever the alphabet', async ({ app, page }) => {
  await app.board([], 'Math')
  const all = String.raw`\mathbb{R} \mathcal{F} \mathfrak{g} \mathscr{L} \mathsf{S} \mathtt{t} \boldsymbol{\beta} \left(\frac{1}{2}\right) \sum_i \int_0^1 \text{ok} \\ \Bigg[ x \Bigg]`
  await embedFormula(app, all)
  await expect(source(page)).toHaveText(all)
  const missing = await frame(page)
    .locator('#formula')
    .evaluate(async (root) => {
      await document.fonts.ready
      const loaded = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')))
      const wanted = new Set<string>()
      for (const node of root.querySelectorAll('.katex-html *'))
        if ([...node.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && c.textContent!.trim()))
          wanted.add(getComputedStyle(node).fontFamily.split(',')[0].replace(/["']/g, '').trim())
      return { wanted: [...wanted], missing: [...wanted].filter((f) => !loaded.has(f)) }
    })
  // The formula calls on many of KaTeX's families, and each of them is there.
  expect(missing.wanted.length).toBeGreaterThan(8)
  expect(missing.missing).toEqual([])
})

test('LaTeX that KaTeX cannot read is turned down, saying why, while it is typed', async ({ app, page }) => {
  await app.board([], 'Math')
  await typeFormula(app, String.raw`\frac{1}{`)
  await expect(page.locator('.ui-form-error')).toContainText("KaTeX can't read this:")
  await page.click('.ui-form .ui-button--primary')
  await expect(page.locator('.ui-form-error')).toContainText('Unexpected end of input')
  await expect(page.locator('.ui-form')).toBeVisible()
  expect(await embeds(app)).toHaveLength(0)
})

const LATEX_MARK = '<meta name="board-embed" content="latex">\n<p>A formula.</p>'

test('Edit formula keeps it as large on the board, and undo brings the old one back', async ({ app, page }) => {
  // Drawn four times its size, larger than a new formula is.
  await app.board([{ id: 'h-x', type: 'html', x: 100, y: 100, w: 200, h: 120, html: LATEX_MARK, state: { latex: 'x^2' } }], 'Math')
  await expect(source(page)).toHaveText('x^2')
  const before = await app.el('h-x')
  await app.select(before.id)
  await page.click('.ui-icon-btn[aria-label="Edit formula"]')
  await expect(page.locator('.ui-form .ui-dialog-title')).toHaveText('Edit formula')
  await expect(page.locator('.ui-form-kinds')).toHaveCount(0)
  await expect(page.locator('.ui-form .ui-field--code')).toHaveValue('x^2')
  await page.fill('.ui-form .ui-field--code', 'x^2 + y^2 + z^2 = r^2')
  await page.click('.ui-form .ui-button--primary')
  await expect(source(page)).toHaveText('x^2 + y^2 + z^2 = r^2')
  const after = await app.el(before.id)
  // Longer, not smaller: the frame grows along with the formula, from the same corner.
  expect(after.w).toBeGreaterThan(before.w * 2.5)
  expect(Math.abs(after.h - before.h)).toBeLessThan(8)
  expect([after.x, after.y]).toEqual([before.x, before.y])
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(source(page)).toHaveText('x^2')
  expect((await app.el(before.id)).w).toBe(before.w)
})

test('double-clicking a formula opens it for typing', async ({ app, page }) => {
  await app.board([], 'Math')
  await embedFormula(app, 'a+b')
  await expect(source(page)).toHaveText('a+b')
  const [el] = await embeds(app)
  const at = await app.centre(el.id)
  await page.mouse.dblclick(at.x, at.y)
  await expect(page.locator('.ui-form .ui-dialog-title')).toHaveText('Edit formula')
  await page.fill('.ui-form .ui-field--code', 'a-b')
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(source(page)).toHaveText('a-b')
})

test('a formula from a file that KaTeX cannot read says so in its frame', async ({ app, page }) => {
  await app.board(
    [{ id: 'h-bad', type: 'html', x: 0, y: 0, w: 320, h: 120, html: LATEX_MARK, state: { latex: String.raw`\frac{1}{` } }],
    'Math',
  )
  await expect(frame(page).getByText("This formula couldn't be drawn:")).toBeVisible()
  await expect(frame(page).getByText('A formula.')).toBeHidden()
})
