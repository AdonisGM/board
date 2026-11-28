import { expect, shape, test, type App } from './app'

// Clipboard events are made in the page with their own DataTransfer: the same
// path a real ⌘C/⌘V takes, without the system clipboard, which tests share.
async function copy(app: App): Promise<Record<string, string>> {
  return app.page.evaluate(() => {
    const data = new DataTransfer()
    document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }))
    return Object.fromEntries(data.types.map((t) => [t, data.getData(t)]))
  })
}

async function paste(app: App, content: Record<string, string>): Promise<void> {
  await app.page.evaluate((c) => {
    const data = new DataTransfer()
    for (const [type, value] of Object.entries(c)) data.setData(type, value)
    document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, content)
}

const newest = async (app: App) => {
  const [id] = await app.selection()
  return app.el(id)
}

test('pastes beside the original, then where the pointer is', async ({ app, page }) => {
  await app.board([shape('a', 200, 200)])
  await page.mouse.click(260, 240)
  const copied = await copy(app)
  await paste(app, copied)
  expect(await newest(app)).toMatchObject({ x: 224, y: 224 })
  await page.mouse.move(700, 500)
  await paste(app, copied)
  expect(await newest(app)).toMatchObject({ x: 640, y: 460 })
  // Again on the same spot: it steps aside instead of stacking.
  await paste(app, copied)
  expect(await newest(app)).toMatchObject({ x: 664, y: 484 })
})

test('copies the words, the elements, and the Claude whiteboard shape', async ({ app, page }) => {
  await app.board([shape('a', 200, 200, { text: 'Hello' }), shape('b', 400, 200, { text: 'there' })])
  await app.select('a', 'b')
  const copied = await copy(app)
  expect(copied['text/plain']).toBe('Hello\nthere')
  expect(copied['text/html']).toContain('data-board-fragment="')
  const whiteboard = await page.evaluate(async (html) => {
    const path = '/src/format/import/claude.ts'
    const { claudeClipboard } = await import(path)
    return claudeClipboard(html) as { kind: string; data: { text: string }[] } | null
  }, copied['text/html'])
  expect(whiteboard?.kind).toBe('whiteboard-elements')
  expect(whiteboard?.data.map((e) => e.text)).toEqual(['Hello', 'there'])
})

test('pastes elements copied in the Claude whiteboard', async ({ app, page }) => {
  await app.board([])
  const envelope = {
    appifact: 1,
    kind: 'whiteboard-elements',
    data: [
      { type: 'container', id: 'e1', x: 0, y: 0, w: 600, h: 300, color: 'white', text: 'Flow' },
      { type: 'shape', id: 'e2', kind: 'rounded', x: 24, y: 40, w: 200, h: 100, color: 'blue', text: 'Start' },
      { type: 'shape', id: 'e3', kind: 'rounded', x: 340, y: 40, w: 200, h: 100, color: 'yellow', text: 'End' },
      { type: 'arrow', id: 'e4', from: 'e2', to: 'e3', fromSide: 'right', toSide: 'left', head: 'end', label: 'go' },
    ],
  }
  const base64 = Buffer.from(JSON.stringify(envelope)).toString('base64')
  await page.mouse.move(640, 400)
  await paste(app, { 'text/html': `<span data-appifact-object="${base64}">Flow</span>`, 'text/plain': 'Flow\nStart\nEnd' })
  await expect.poll(async () => Object.keys(await app.elements()).length).toBe(4)
  const els = Object.values(await app.elements())
  const section = els.find((e) => e.type === 'container')!
  expect(section.title).toBe('Flow')
  expect(els.filter((e) => e.type === 'shape').every((e) => e.parent === section.id)).toBe(true)
})

test('right-click › Paste lands where the menu was opened', async ({ app, page, browserName }) => {
  test.skip(browserName === 'webkit', 'Reading the clipboard from a menu needs a permission WebKit does not grant here')
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await app.board([shape('a', 200, 200)])
  await app.select('a')
  await app.menu('edit', 'copy')
  await page.mouse.click(1000, 250, { button: 'right' })
  await page.click('.ui-board-menu [data-command=paste]')
  // The copy, centred where the menu was opened.
  await expect.poll(async () => Object.values(await app.elements()).find((e) => e.id !== 'a')).toMatchObject({ x: 940, y: 210 })
})
