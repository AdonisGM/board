import { expect, shape, test, type App } from './app'

// Text is edited as it is drawn (bold, lists, links), and stored as the Markdown subset.

const roundTrip = (app: App, text: string) => app.page.evaluate((t) => (window as never as { boardDev: { richText(t: string): string } }).boardDev.richText(t), text)

const CORPUS = [
  '',
  'plain',
  '**Bold** and *it* and ***both***',
  'a `code` b, `a*b`',
  '[Board](https://board.nmtung.dev) here',
  '[x](javascript:alert(1)) is kept as written',
  'a * b and 2 * 3',
  'one ` tick',
  '3. three\n4. four',
  'para\n- one\n- **two**\npara again',
  '\n\nmiddle\n\n\nend\n',
  '  leading spaces',
  'Tiếng Việt **đậm** và *nghiêng*',
  '- \n- x',
  '1. a\n- b',
]

test('Markdown goes into the editor and comes back unchanged', async ({ app }) => {
  for (const text of CORPUS) expect(await roundTrip(app, text), JSON.stringify(text)).toBe(text)
})

const note = (text: string) => shape('n', 200, 150, { kind: 'note', w: 320, h: 200, text })

async function edit(app: App, id = 'n') {
  await app.page.dblclick(`.board-world [data-id="${id}"]`)
  const editor = app.page.locator('.board-text-editor')
  await expect(editor).toBeFocused()
  return editor
}

test('the editor shows the text as drawn, and closing it untouched changes nothing', async ({ app, page }) => {
  // Numbered alike in the file, drawn 1, 2: read back from the editor it would be "1. a\n2. b".
  const text = '**Bold** *it* `code`\n1. a\n1. b'
  await app.board([note(text)])
  const editor = await edit(app)
  await expect(editor.locator('strong')).toHaveText('Bold')
  await expect(editor.locator('em')).toHaveText('it')
  await expect(editor.locator('code')).toHaveText('code')
  await expect(editor.locator('ol > li')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  expect((await app.el('n')).text).toBe(text)
  await expect(page.locator('.ui-history [data-command=undo]')).toHaveAttribute('aria-disabled', 'true')
})

test('Enter in a list adds an item, twice leaves the list, and ⌘B types bold', async ({ app, page }) => {
  await app.board([note('- one\n- two')])
  await edit(app)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await page.keyboard.type('three')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.type('after ')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type('strong')
  await page.keyboard.press('Escape')
  expect((await app.el('n')).text).toBe('- one\n- two\n- three\nafter **strong**')
})

test('pasting puts in plain text only, line by line', async ({ app, page }) => {
  await app.board([note('x')])
  const editor = await edit(app)
  await page.keyboard.press('ArrowRight')
  await editor.evaluate((box) => {
    const data = new DataTransfer()
    data.setData('text/html', '<img src="https://example.invalid/a.png"><a href="https://example.invalid">link</a>')
    data.setData('text/plain', ' one\ntwo')
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await expect(editor.locator('img, a[href]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect((await app.el('n')).text).toBe('x one\ntwo')
})

test('a title-sized text, bold all through, is not stored as bold', async ({ app, page }) => {
  await app.board([{ id: 't', type: 'text', x: 200, y: 150, w: 300, h: 60, size: 'title', text: 'Heading' }])
  await edit(app, 't')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type(' two')
  await page.keyboard.press('Escape')
  expect((await app.el('t')).text).toBe('Heading two')
})

test('a table cell keeps its bold, and Tab moves on to the next cell', async ({ app, page }) => {
  await app.board([
    {
      id: 'tb',
      type: 'table',
      x: 200,
      y: 150,
      w: 320,
      h: 80,
      cols: { c1: { at: 0, w: 160 }, c2: { at: 1, w: 160 } },
      rows: { r1: { at: 0, cells: { c1: '**A**', c2: 'B' } } },
    },
  ])
  await page.dblclick('.board-world [data-id="tb"] [data-row="r1"][data-col="c1"]')
  const editor = page.locator('.board-text-editor')
  await expect(editor).toBeFocused()
  await expect(editor.locator('strong')).toHaveText('A')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('1')
  await page.keyboard.press('Tab')
  await expect(editor).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await expect(editor).toHaveCount(0)
  const table = (await app.el('tb')) as unknown as { rows: Record<string, { cells: Record<string, string> }> }
  expect(table.rows.r1.cells).toEqual({ c1: '**A1**', c2: 'B2' })
})
