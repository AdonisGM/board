import { readFileSync } from 'node:fs'
import { expect, shape, test } from './app'

test('saves a compact .board that opens again the same', async ({ app, page }) => {
  await app.board([shape('a', 200, 200, { text: 'Kế hoạch' })], 'Plan')
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  const file = await download
  expect(file.suggestedFilename()).toBe('Plan.board')
  const text = readFileSync(await file.path(), 'utf8')
  expect(text).not.toMatch(/\n\s/)
  const saved = JSON.parse(text)
  expect(saved.elements.a.text).toBe('Kế hoạch')
  await app.open(saved, 'Plan.board')
  expect((await app.el('a')).text).toBe('Kế hoạch')
})

test('imports an Excalidraw file dropped on the page', async ({ app, page }) => {
  const scene = readFileSync('test/format/fixtures/sample.excalidraw', 'utf8')
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.items.add(new File([text], 'flow.excalidraw', { type: 'application/json' }))
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, clientX: 400, clientY: 400, bubbles: true, cancelable: true }))
  }, scene)
  await expect(page.locator('.ui-board-title-text')).toHaveText('flow')
  await expect(page.locator('.ui-board-info')).toContainText('Not saved')
  expect(Object.keys(await app.elements()).length).toBeGreaterThan(3)
})

async function drop(page: import('@playwright/test').Page, text: string, name: string) {
  await page.evaluate(
    ([t, n]) => {
      const data = new DataTransfer()
      data.items.add(new File([t], n, { type: 'application/xml' }))
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, clientX: 400, clientY: 400, bubbles: true, cancelable: true }))
    },
    [text, name],
  )
}

test('imports a BPMN diagram dropped on the page, as a new board drawn the way the file draws it', async ({ app, page }) => {
  await drop(page, readFileSync('test/format/fixtures/loan.bpmn20.xml', 'utf8'), 'loan.bpmn20.xml')
  await expect(page.locator('.ui-board-title-text')).toHaveText('loan')
  await expect(page.locator('.ui-toast-text')).toHaveText('Imported from BPMN, as a new unsaved board')
  await expect(page.locator('.ui-board-info')).toContainText('Not saved')
  await expect(page.locator('.ui-page-current-text')).toHaveText('Duyệt khoản vay')
  const els = await app.elements()
  expect(els['lane-teller']).toMatchObject({ type: 'container', parent: 'pool-loan' })
  expect(els.flow3).toMatchObject({ from: 'score', to: 'decision' })
  await expect(page.locator('.board-world [data-id="receive"]')).toContainText('Kiểm tra hồ sơ')
  await expect(page.locator('.board-world [data-id="receive-marker"]')).toHaveText('👤')
  // "1. Duyệt & ký" is a name, not a numbered list.
  await expect(page.locator('.board-world [data-id="review"] li')).toHaveCount(0)
  await expect(page.locator('.board-world [data-id="review"]')).toContainText('1.\u00a0Duyệt & ký')
})

test('other XML is not taken for a board', async ({ app, page }) => {
  await app.board([shape('a', 100, 100)], 'Kept')
  await drop(page, '<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'picture.svg')
  await expect(page.locator('dialog[open]')).toContainText("Couldn't open picture.svg")
  await expect(page.locator('dialog[open]')).toContainText('not a Board file')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ui-board-title-text')).toHaveText('Kept')
})

test('pastes the XML of a BPMN diagram as its shapes', async ({ app, page }) => {
  await app.board([], 'Notes')
  const xml = readFileSync('test/format/fixtures/order.bpmn', 'utf8')
  await page.mouse.move(600, 400)
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, xml)
  await expect.poll(async () => Object.values(await app.elements()).filter((e) => e.type === 'arrow').length).toBeGreaterThan(5)
  const els = Object.values(await app.elements())
  expect(els.some((e) => e.type === 'container' && e.title === 'Shop')).toBe(true)
  expect(els.some((e) => e.type === 'text' && !!e.text?.includes('<bpmn'))).toBe(false)
  // Only the first diagram: the collapsed subprocess's inside, on its own page in the file, would land on top of it.
  expect(els.some((e) => e.text === 'Fry')).toBe(false)
  expect(els.some((e) => e.text === 'Send order')).toBe(true)
})

test('brings an unsaved board back after a reload', async ({ app, page }) => {
  await app.newBoard()
  await page.dblclick('[data-command=toolNote]')
  await page.mouse.click(400, 300)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // The draft is written shortly after the last change.
  await page.waitForTimeout(1500)
  page.on('dialog', (d) => d.accept())
  await page.reload()
  await page.waitForFunction(() => 'boardDev' in window)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Untitled board')
  expect(Object.values(await app.elements()).filter((e) => e.kind === 'note')).toHaveLength(1)
})

test('closes the board: at once when nothing needs saving, asking otherwise', async ({ app, page }) => {
  await app.newBoard()
  await app.menu('file', 'closeBoard')
  await expect(page.locator('.ui-empty')).toBeVisible()
  await app.openExample()
  await app.select('s-rect')
  await page.keyboard.press('ArrowRight')
  await app.menu('file', 'closeBoard')
  const dialog = page.locator('dialog[open]')
  await expect(dialog).toContainText('Save changes to Board showcase?')
  await dialog.locator('button', { hasText: 'Cancel' }).click()
  await expect(page.locator('.ui-empty')).toBeHidden()
  await app.menu('file', 'closeBoard')
  await page.locator('dialog[open] button', { hasText: "Don't save" }).click()
  await expect(page.locator('.ui-empty')).toBeVisible()
})

test('an unexpected error keeps the board and says so', async ({ app, page }) => {
  await app.board([{ id: 'a', type: 'shape', kind: 'note', x: 200, y: 200, w: 160, h: 160, text: 'Keep me' }])
  await page.evaluate(() => setTimeout(() => {
    throw new Error('Something broke')
  }))
  await expect(app.toast()).toHaveText("Something went wrong. Your board is kept in this tab's draft.")
  await expect(page.locator('.ui-toast-action')).toHaveText('Reload')
  // The draft was written at once: a reload brings the note back.
  page.on('dialog', (d) => d.accept())
  await page.locator('.ui-toast-action').click()
  await page.waitForFunction(() => 'boardDev' in window)
  await expect.poll(async () => (await app.el('a'))?.text).toBe('Keep me')
})
