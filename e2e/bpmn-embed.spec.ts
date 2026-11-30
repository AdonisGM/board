import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { expect, test, type App } from './app'

// A BPMN diagram drawn in a frame on the board by the viewer the app carries:
// made with the Embed tool, by pasting its XML, or by dropping its file on a board.

const loan = readFileSync('test/format/fixtures/loan.bpmn20.xml', 'utf8')
const order = readFileSync('test/format/fixtures/order.bpmn', 'utf8')

const embeds = async (app: App) => Object.values(await app.elements()).filter((e) => e.type === 'html')
const frame = (page: Page) => page.frameLocator('.board-world .el--html')

async function embedWithTool(app: App, xml: string) {
  await app.page.click('[data-command=toolEmbed]')
  await app.page.mouse.click(640, 400)
  await app.page.click('.ui-form-kinds [data-kind=bpmn]')
  await app.page.fill('.ui-form .ui-field--code', xml)
  await app.page.click('.ui-form .ui-button--primary')
}

test('the Embed tool draws a BPMN diagram in a frame, with the viewer’s mark in view', async ({ app, page }) => {
  await app.board([], 'Process')
  await embedWithTool(app, loan)
  await expect(frame(page).locator('svg').first()).toBeVisible()
  await expect(frame(page).getByText('Kiểm tra hồ sơ')).toBeVisible()
  // A subprocess drawn open in the file is open here too, though Flowable does not say so.
  await expect(frame(page).getByText('Chuyển tiền')).toBeVisible()
  await expect(frame(page).locator('.bjs-powered-by')).toBeVisible()
  const [el] = await embeds(app)
  expect(el.html).toContain('<meta name="board-embed" content="bpmn">')
  expect((el.state as { bpmn: string }).bpmn).toBe(loan)
  // The frame takes the diagram's shape.
  expect(el.w / el.h).toBeGreaterThan(2)
})

test('XML that is not a BPMN diagram is turned down in the dialog', async ({ app, page }) => {
  await app.board([], 'Process')
  await embedWithTool(app, '<svg xmlns="http://www.w3.org/2000/svg"/>')
  await expect(page.locator('.ui-form-error')).toHaveText("That isn't a BPMN 2.0 diagram.")
  await expect(page.locator('.ui-form')).toBeVisible()
  expect(await embeds(app)).toHaveLength(0)
})

test('Edit BPMN swaps the diagram, and undo brings the old one back', async ({ app, page }) => {
  await app.board([], 'Process')
  await embedWithTool(app, loan)
  await expect(frame(page).getByText('Kiểm tra hồ sơ')).toBeVisible()
  const [el] = await embeds(app)
  await app.select(el.id)
  await page.click('.ui-icon-btn[aria-label="Edit BPMN"]')
  await expect(page.locator('.ui-form .ui-dialog-title')).toHaveText('Edit BPMN diagram')
  // An embed being edited stays what it is.
  await expect(page.locator('.ui-form-kinds')).toHaveCount(0)
  await expect(page.locator('.ui-form .ui-field--code')).toHaveValue(loan)
  await page.fill('.ui-form .ui-field--code', order)
  await page.click('.ui-form .ui-button--primary')
  await expect(frame(page).getByText('Send order')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(frame(page).getByText('Kiểm tra hồ sơ')).toBeVisible()
})

test('moving a diagram keeps its frame, so it is not drawn again', async ({ app, page }) => {
  await app.board([], 'Process')
  await embedWithTool(app, loan)
  await expect(frame(page).getByText('Kiểm tra hồ sơ')).toBeVisible()
  const [el] = await embeds(app)
  await page.evaluate(() => document.querySelector<HTMLElement>('.board-world .el--html')!.setAttribute('data-test-mark', 'first'))
  await app.drag(await app.centre(el.id), { x: 60, y: 40 })
  expect((await app.el(el.id)).x).not.toBe(el.x)
  await expect(page.locator('.board-world .el--html')).toHaveAttribute('data-test-mark', 'first')
})

test('pasted BPMN XML becomes a diagram in a frame', async ({ app, page }) => {
  await app.board([], 'Notes')
  await page.mouse.move(600, 400)
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, order)
  await expect(frame(page).getByText('Send order')).toBeVisible()
  const all = Object.values(await app.elements())
  expect(all).toHaveLength(1)
  expect(all[0].type).toBe('html')
})

test('a BPMN file dropped on an open board is drawn there in a frame, without leaving the board', async ({ app, page }) => {
  await app.board([], 'Kept')
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.items.add(new File([text], 'order.bpmn', { type: 'application/xml' }))
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, clientX: 500, clientY: 400, bubbles: true, cancelable: true }))
  }, order)
  await expect(frame(page).getByText('Send order')).toBeVisible()
  await expect(page.locator('.ui-board-title-text')).toHaveText('Kept')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
})

// A process with no drawing of it, as code often writes them.
const undrawn = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="p">
<startEvent id="s"/><task id="a" name="A"/><sequenceFlow id="f" sourceRef="s" targetRef="a"/></process></definitions>`

test('a process with no drawing says so: in the frame when pasted, and in the dialog', async ({ app, page }) => {
  await app.board([], 'Notes')
  await page.mouse.move(600, 400)
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, undrawn)
  await expect(frame(page).getByText('This BPMN file has no drawing of its diagram')).toBeVisible()

  await embedWithTool(app, undrawn)
  await expect(page.locator('.ui-form-error')).toContainText('File › Import can lay it out as shapes')
  expect(await embeds(app)).toHaveLength(1)
})
