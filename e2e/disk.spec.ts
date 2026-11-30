import type { Page } from '@playwright/test'
import { expect, shape, test, type App } from './app'

// A board opened from a file (File System Access, as in Chrome) notices when
// something else changes that file: read again when nothing here is unsaved,
// otherwise a notice and a choice, and Save asks before writing over it.

const now = '2026-11-29T00:00:00.000Z'
const boardText = (title: string, elements: Record<string, unknown>[]) =>
  JSON.stringify({
    format: 'board',
    version: 1,
    meta: { title, created: now, updated: now },
    pages: [{ id: 'p', title: 'Page 1', order: elements.map((e) => e.id) }],
    elements: Object.fromEntries(elements.map((e) => [e.id, e])),
  })

type Disk = { text(): string; set(text: string): void }

// A stand-in for a file on disk and its handle; writing it, here or "elsewhere", moves its time on.
async function openFromDisk(app: App, text: string) {
  await app.page.evaluate(async (initial) => {
    let content = initial
    let modified = 1_000_000
    const handle = {
      kind: 'file',
      name: 'plan.board',
      getFile: async () => new File([content], 'plan.board', { lastModified: modified }),
      createWritable: async () => {
        const parts: BlobPart[] = []
        return {
          write: async (part: BlobPart) => void parts.push(part),
          close: async () => {
            content = await new Blob(parts).text()
            modified += 1000
          },
        }
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    }
    const w = window as never as { disk: Disk; boardDev: { openHandle(h: unknown): Promise<boolean> } }
    w.disk = {
      text: () => content,
      set: (next) => {
        content = next
        modified += 1000
      },
    }
    await w.boardDev.openHandle(handle)
  }, text)
  await app.dismissToasts()
  await app.camera(0, 0, 1)
}

const changeOnDisk = (page: Page, text: string) => page.evaluate((t) => (window as never as { disk: Disk }).disk.set(t), text)
const onDisk = (page: Page) => page.evaluate(() => JSON.parse((window as never as { disk: Disk }).disk.text()))
// The tab comes back to the front.
const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

const first = boardText('Plan', [shape('a', 100, 100)])
const changed = boardText('Plan, edited elsewhere', [shape('a', 100, 100), shape('b', 400, 300)])

test('a file changed on disk is read again when the tab comes back, if nothing here is unsaved', async ({ app, page }) => {
  await openFromDisk(app, first)
  await app.camera(-50, -20, 1.5)
  await changeOnDisk(page, changed)
  await comeBack(page)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Plan, edited elsewhere')
  await expect(page.locator('.ui-toast-text')).toHaveText('Reloaded plan.board, which changed on disk')
  expect(await app.el('b')).toBeDefined()
  // The view stays where it was.
  expect(await page.evaluate(() => (window as never as { boardDev: { camera: { get(): unknown } } }).boardDev.camera.get())).toEqual({ x: -50, y: -20, z: 1.5 })
  // Nothing more to say when nothing changed again.
  await app.dismissToasts()
  await comeBack(page)
  await page.waitForTimeout(200)
  await expect(page.locator('.ui-toast')).toHaveCount(0)
})

test('with unsaved changes, a notice offers to reload, and nothing is lost until that is chosen', async ({ app, page }) => {
  await openFromDisk(app, first)
  await app.drag(await app.centre('a'), { x: 80, y: 0 })
  expect((await app.el('a')).x).toBe(180)
  await changeOnDisk(page, changed)
  await comeBack(page)
  await expect(page.locator('.ui-toast-text')).toHaveText('plan.board changed on disk')
  expect((await app.el('a')).x).toBe(180)
  expect(await app.el('b')).toBeUndefined()
  // Told once.
  await app.dismissToasts()
  await comeBack(page)
  await page.waitForTimeout(200)
  await expect(page.locator('.ui-toast')).toHaveCount(0)

  await changeOnDisk(page, changed)
  await comeBack(page)
  await page.click('.ui-toast-action')
  await expect(page.locator('.ui-confirm .ui-button--primary')).toHaveText('Open the file on disk')
  await page.click('.ui-confirm .ui-button--primary')
  await expect(page.locator('.ui-board-title-text')).toHaveText('Plan, edited elsewhere')
  expect((await app.el('a')).x).toBe(100)
  expect(await app.el('b')).toBeDefined()
})

test('Save asks before writing over a file changed on disk, and writes straight over one that was not', async ({ app, page }) => {
  await openFromDisk(app, first)
  await app.drag(await app.centre('a'), { x: 80, y: 0 })
  await changeOnDisk(page, changed)

  await page.keyboard.press('ControlOrMeta+s')
  await expect(page.locator('.ui-confirm .ui-dialog-title')).toHaveText('plan.board changed on disk')
  await expect(page.locator('.ui-confirm .ui-button--primary')).toHaveText('Save a copy')
  await page.click('.ui-confirm .ui-button:has-text("Cancel")')
  expect((await onDisk(page)).meta.title).toBe('Plan, edited elsewhere')

  await page.keyboard.press('ControlOrMeta+s')
  await page.click('.ui-confirm .ui-button:has-text("Save over it")')
  await expect.poll(async () => (await onDisk(page)).elements.a.x).toBe(180)
  expect((await onDisk(page)).elements.b).toBeUndefined()
  await expect(page.locator('.ui-board-badge')).toHaveText('')

  // Board's own write is not taken for a change from elsewhere.
  await app.dismissToasts()
  await comeBack(page)
  await page.waitForTimeout(200)
  await expect(page.locator('.ui-toast')).toHaveCount(0)
  await app.drag(await app.centre('a'), { x: 40, y: 0 })
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(async () => (await onDisk(page)).elements.a.x).toBe(220)
  await expect(page.locator('.ui-confirm')).toHaveCount(0)
})
