import { expect, shape, test } from './app'

test('moves a shape, then undoes and redoes it', async ({ app, page }) => {
  await app.board([shape('a', 200, 200)])
  await app.drag(await app.centre('a'), { x: 157, y: 63 })
  expect(await app.el('a')).toMatchObject({ x: 357, y: 263 })
  await page.keyboard.press('ControlOrMeta+z')
  expect(await app.el('a')).toMatchObject({ x: 200, y: 200 })
  await page.keyboard.press('ControlOrMeta+Shift+z')
  expect(await app.el('a')).toMatchObject({ x: 357, y: 263 })
})

test('Undo and Redo beside the toolbar are always there, and work only when there is a step', async ({ app, page }) => {
  const undo = page.locator('.ui-history [data-command=undo]')
  const redo = page.locator('.ui-history [data-command=redo]')
  await app.board([shape('a', 200, 200)])
  await expect(undo).toHaveAttribute('aria-disabled', 'true')
  await expect(redo).toHaveAttribute('aria-disabled', 'true')

  await app.drag(await app.centre('a'), { x: 100, y: 0 })
  await expect(undo).toHaveAttribute('aria-disabled', 'false')
  await expect(redo).toHaveAttribute('aria-disabled', 'true')
  await undo.click()
  expect(await app.el('a')).toMatchObject({ x: 200, y: 200 })
  await expect(undo).toHaveAttribute('aria-disabled', 'true')
  await expect(redo).toHaveAttribute('aria-disabled', 'false')
  await redo.click()
  expect(await app.el('a')).toMatchObject({ x: 300, y: 200 })
  await expect(redo).toHaveAttribute('aria-disabled', 'true')

  // Another board starts with nothing to undo.
  await app.board([shape('b', 200, 200), shape('n', 400, 200, { kind: 'note', w: 168, h: 168, text: 'Hello' })])
  await expect(undo).toHaveAttribute('aria-disabled', 'true')

  // Pressed while typing, Undo takes back the words just typed. They become a step
  // only as the press closes the editor, so the button is still grey when pressed.
  await page.dblclick('.board-world [data-id="n"]')
  await expect(page.locator('.board-text-editor')).toBeFocused()
  await page.keyboard.type('Bye')
  await undo.click({ force: true })
  await expect(page.locator('.board-text-editor')).toHaveCount(0)
  expect((await app.el('n')).text).toBe('Hello')
})

test('snaps into line with its neighbours, and not with Alt held', async ({ app, page }) => {
  await app.board([shape('a', 100, 200), shape('b', 400, 200), shape('c', 700, 420)])
  // Brought to about the middle of a and b, in their row: equal gaps either side.
  await app.drag(await app.centre('c'), { x: 250 - 700 + 3, y: 200 - 420 + 4 })
  expect(await app.el('c')).toMatchObject({ x: 250, y: 200 })
  await page.keyboard.down('Alt')
  await app.drag(await app.centre('c'), { x: 3, y: 3 })
  await page.keyboard.up('Alt')
  expect(await app.el('c')).toMatchObject({ x: 253, y: 203 })
})

test('selects what a drawn marquee covers', async ({ app, page }) => {
  await app.board([shape('a', 100, 100), shape('b', 300, 100), shape('c', 700, 400)])
  await app.drag({ x: 60, y: 60 }, { x: 420, y: 200 })
  expect((await app.selection()).sort()).toEqual(['a', 'b'])
  void page
})

test('edits a label in place, in Vietnamese', async ({ app, page }) => {
  await app.board([shape('a', 200, 200, { text: 'old' })])
  await app.select('a')
  await page.keyboard.press('Enter')
  const editor = page.locator('.board-text-editor')
  await expect(editor).toBeVisible()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('Lục giác sáu cạnh')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  expect((await app.el('a')).text).toBe('Lục giác sáu cạnh')
})

test('right-click opens a menu with Select, and puts a drawing tool down', async ({ app, page }) => {
  await app.board([shape('a', 200, 200)])
  const at = await app.centre('a')
  await page.mouse.click(at.x, at.y, { button: 'right' })
  await expect(page.locator('.ui-board-menu')).toBeVisible()
  await expect(page.locator('.ui-board-menu [data-command=delete]')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.click('[data-command=toolNote]')
  await page.mouse.click(700, 500, { button: 'right' })
  await expect(page.locator('.ui-board-menu')).toHaveCount(0)
  await expect(page.locator('[data-command=toolSelect]')).toHaveAttribute('aria-pressed', 'true')
})

test('a double-clicked tool stays in hand until Escape', async ({ app, page }) => {
  await app.board([])
  await page.dblclick('[data-command=toolNote]')
  await page.mouse.click(300, 300)
  await page.mouse.click(600, 300)
  const notes = Object.values(await app.elements()).filter((e) => e.kind === 'note')
  expect(notes).toHaveLength(2)
  // The first Escape leaves the new note's text; the second puts the tool down.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-command=toolSelect]')).toHaveAttribute('aria-pressed', 'true')
})

test('arrows on one side of a box spread out', async ({ app }) => {
  const arrow = (id: string, from: string, to: string) => ({ id, type: 'arrow', from, to, fromSide: from === 'g' ? 'left' : 'right', toSide: to === 'g' ? 'left' : 'right' })
  await app.board([shape('t', 0, 0, { w: 400, h: 104 }), shape('m', 0, 140, { w: 400, h: 104 }), shape('g', 536, 0, { w: 400, h: 384 }), arrow('a1', 't', 'g'), arrow('a2', 'g', 'm')])
  // Two arrows on the gateway's left side: 24 apart around its middle (y 192).
  const ends = await app.page.evaluate(async () => {
    // The app's own module, served by Vite (a path TypeScript is not asked to resolve).
    const path = '/src/model/arrow-slots.ts'
    const { routeOnBoard } = await import(path)
    const board = (window as never as { boardDev: { document: { get(): { doc: { board: never } } } } }).boardDev.document.get().doc.board as { elements: Record<string, never> }
    return [routeOnBoard(board as never, board.elements.a1)!.end, routeOnBoard(board as never, board.elements.a2)!.start]
  })
  expect(ends).toEqual([
    { x: 536, y: 180 },
    { x: 536, y: 204 },
  ])
})

test('resizing snaps an edge to another element, and not with Shift (grid) held', async ({ app, page }) => {
  await app.board([shape('a', 100, 100), shape('b', 400, 100, { w: 200, h: 150 })])
  await app.select('a')
  const handle = page.locator('[data-handle="e"]')
  const box = (await handle.boundingBox())!
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  // The right edge brought to 4 px short of b's left edge (x 400): it snaps there.
  await app.drag(from, { x: 400 - 4 - 220, y: 0 })
  expect(await app.el('a')).toMatchObject({ x: 100, w: 300 })
  await page.keyboard.press('ControlOrMeta+z')
  // With Shift, the edge goes to the nearest grid line instead: 396 → 408 (17 × 24).
  await page.keyboard.down('Shift')
  await app.drag(from, { x: 400 - 4 - 220, y: 0 })
  await page.keyboard.up('Shift')
  expect(await app.el('a')).toMatchObject({ x: 100, w: 308 })
})

test('a click selects a group; another picks one element of it', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { groups: ['g'] }), shape('b', 300, 100, { groups: ['g'] }), shape('c', 600, 100)])
  const a = await app.centre('a')
  const b = await app.centre('b')
  await page.mouse.click(a.x, a.y)
  expect((await app.selection()).sort()).toEqual(['a', 'b'])
  await page.mouse.click(a.x, a.y)
  expect(await app.selection()).toEqual(['a'])
  // Inside the group, a press on a sibling takes just that one, and a drag moves only it.
  await app.drag(b, { x: 0, y: 100 })
  expect(await app.selection()).toEqual(['b'])
  expect(await app.el('a')).toMatchObject({ x: 100, y: 100 })
  expect((await app.el('b')).y).toBeGreaterThan(150)
  // Out of the group and back: the whole group again.
  await page.mouse.click(900, 600)
  await page.mouse.click(a.x, a.y)
  expect((await app.selection()).sort()).toEqual(['a', 'b'])
})
