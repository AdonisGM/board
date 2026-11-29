import { test as base, expect, type Locator, type Page } from '@playwright/test'

// What the tests share: a page on a fresh app, and short ways to reach its parts.
// Saving and exporting go through downloads (the save picker is taken away), so
// a test can read what was written.

type Json = Record<string, unknown>
export type El = Json & { id: string; type: string; x: number; y: number; w: number; h: number; text?: string; title?: string }

export class App {
  constructor(readonly page: Page) {}

  async start(): Promise<void> {
    await this.page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>
      w.showSaveFilePicker = undefined
      w.showOpenFilePicker = undefined
    })
    await this.page.goto('/')
    await this.page.waitForFunction(() => 'boardDev' in window)
  }

  // Runs a command from the menu bar, opening a submenu on the way when there is one.
  async menu(menu: string, command: string, submenu?: string): Promise<void> {
    await this.page.click(`#ui-menu-trigger-${menu}`)
    if (submenu) {
      await this.page.hover(`[data-submenu=${submenu}]`)
      await this.page.click(`.ui-submenu [data-command=${command}]`)
    } else await this.page.click(`.ui-menu [data-command=${command}]`)
  }

  async dismissToasts(): Promise<void> {
    await this.page.evaluate(() => document.querySelectorAll<HTMLElement>('.ui-toast-close').forEach((b) => b.click()))
  }

  async openExample(): Promise<void> {
    await this.menu('help', 'openExample')
    await expect(this.page.locator('.ui-board-title-text')).toHaveText('Board showcase')
    await this.dismissToasts()
  }

  // A new board, with its title left as it is (a new board starts by renaming it).
  async newBoard(): Promise<void> {
    await this.page.click('.ui-empty-button >> nth=0')
    await this.page.keyboard.press('Escape')
    await expect(this.page.locator('.ui-empty')).toBeHidden()
  }

  // Opens a board given as JSON, as if from a file.
  async open(board: Json, name = 'test.board'): Promise<void> {
    await this.page.evaluate(([text, n]) => (window as never as { boardDev: { openText(t: string, n: string): Promise<void> } }).boardDev.openText(text, n), [JSON.stringify(board), name] as const)
    await this.dismissToasts()
  }

  // A one-page board of the given elements, at 100% with the world's origin at the screen's.
  async board(elements: Json[], title = 'Test'): Promise<void> {
    const now = '2026-11-29T00:00:00.000Z'
    await this.open({
      format: 'board',
      version: 1,
      meta: { title, created: now, updated: now },
      pages: [{ id: 'p', title: 'Page 1', order: elements.map((e) => e.id) }],
      elements: Object.fromEntries(elements.map((e) => [e.id, e])),
    })
    await this.camera(0, 0, 1)
  }

  // The board is drawn at the new place on the next frame; waits for it, so what is on screen is where the camera says.
  async camera(x: number, y: number, z: number): Promise<void> {
    await this.page.evaluate(([cx, cy, cz]) => (window as never as Dev).boardDev.camera.show({ x: cx, y: cy, z: cz }), [x, y, z] as const)
    await this.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }

  elements(): Promise<Record<string, El>> {
    return this.page.evaluate(() => JSON.parse(JSON.stringify((window as never as Dev).boardDev.document.get().doc?.board.elements ?? {})))
  }

  async el(id: string): Promise<El> {
    return (await this.elements())[id]
  }

  selection(): Promise<string[]> {
    return this.page.evaluate(() => (window as never as Dev).boardDev.selection.ids())
  }

  async select(...ids: string[]): Promise<void> {
    await this.page.evaluate((list) => (window as never as Dev).boardDev.selection.set(list), ids)
  }

  // The middle of an element on screen.
  async centre(id: string): Promise<{ x: number; y: number }> {
    const box = await this.page.locator(`.board-world [data-id="${id}"]`).boundingBox()
    if (!box) throw new Error(`${id} is not on screen`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  async drag(from: { x: number; y: number }, by: { x: number; y: number }, steps = 8): Promise<void> {
    await this.page.mouse.move(from.x, from.y)
    await this.page.mouse.down()
    await this.page.mouse.move(from.x + by.x, from.y + by.y, { steps })
    await this.page.mouse.up()
  }

  toast(): Locator {
    return this.page.locator('.ui-toast:not(.ui-progress) .ui-toast-text')
  }
}

type Dev = {
  boardDev: {
    camera: { show(c: { x: number; y: number; z: number }): void; get(): { x: number; y: number; z: number } }
    document: { get(): { doc: { board: { elements: Record<string, unknown> } } | null; pageId: string | null } }
    selection: { ids(): string[]; set(ids: string[]): void }
  }
}

export const shape = (id: string, x: number, y: number, extra: Json = {}): Json => ({ id, type: 'shape', kind: 'rect', x, y, w: 120, h: 80, ...extra })

export const test = base.extend<{ app: App }>({
  app: async ({ page }, use) => {
    const app = new App(page)
    await app.start()
    await use(app)
  },
})

export { expect }
