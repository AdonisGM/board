import type { CDPSession, Page } from '@playwright/test'
import { expect, shape, test, type App } from './app'

// Fingers on the board, as on an iPad. Taps run in both engines; everything else
// needs Chromium's DevTools protocol, which sends real multi-touch (a held finger,
// a pinch, a second finger landing mid-drag). WebKit only offers taps.
test.use({ hasTouch: true })

const multiTouch = () => test.skip(({ browserName }) => browserName !== 'chromium', 'multi-touch input comes from the Chromium DevTools protocol')

type P = { x: number; y: number }

class Fingers {
  constructor(
    private readonly cdp: CDPSession,
    private readonly page: Page,
  ) {}

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page), page)
  }

  // Every finger now on the glass, by id; one missing since the last call has lifted.
  private send(type: 'touchStart' | 'touchMove' | 'touchEnd', points: P[]) {
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : points.map((p, id) => ({ ...p, id })) })
  }

  down(...points: P[]) {
    return this.send('touchStart', points)
  }

  async move(from: P[], to: P[], steps = 8) {
    for (let i = 1; i <= steps; i++) {
      await this.send(
        'touchMove',
        from.map((a, k) => ({ x: a.x + ((to[k].x - a.x) * i) / steps, y: a.y + ((to[k].y - a.y) * i) / steps })),
      )
    }
  }

  up() {
    return this.send('touchEnd', [])
  }

  async tap(p: P) {
    await this.down(p)
    await this.up()
  }

  async drag(from: P, by: P) {
    await this.down(from)
    await this.move([from], [{ x: from.x + by.x, y: from.y + by.y }])
    await this.up()
  }

  async hold(p: P, ms = 700) {
    await this.down(p)
    await this.page.waitForTimeout(ms)
  }

  // A stylus, which Chromium sends as a mouse with a pen's pointer type.
  async pen(from: P, by: P) {
    const at = (k: number) => ({ x: from.x + by.x * k, y: from.y + by.y * k })
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', clickCount: 1, pointerType: 'pen', force: 0.5 })
    for (let i = 1; i <= 8; i++) await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at(i / 8), button: 'left', buttons: 1, pointerType: 'pen', force: 0.5 })
    await this.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at(1), button: 'left', clickCount: 1, pointerType: 'pen' })
  }
}

const camera = (app: App) => app.page.evaluate(() => (window as never as { boardDev: { camera: { get(): { x: number; y: number; z: number } } } }).boardDev.camera.get())

const twoShapes = (app: App) => app.board([shape('a', 100, 100), shape('b', 400, 100)])

test('a tap selects, a tap on nothing clears, and a double tap edits words', async ({ app }) => {
  await app.board([shape('a', 100, 100), shape('n', 400, 100, { kind: 'note', w: 168, h: 168, text: 'Hello' })])
  const a = await app.centre('a')
  await app.page.touchscreen.tap(a.x, a.y)
  expect(await app.selection()).toEqual(['a'])
  await app.page.touchscreen.tap(700, 520)
  expect(await app.selection()).toEqual([])

  const n = await app.centre('n')
  await app.page.touchscreen.tap(n.x, n.y)
  await app.page.touchscreen.tap(n.x, n.y)
  const editor = app.page.locator('.board-text-editor')
  await expect(editor).toBeFocused()
  // The words open selected, as with a double-click, so typing replaces them.
  await app.page.keyboard.type('Bye')
  await app.page.keyboard.press('Escape')
  expect((await app.el('n')).text).toBe('Bye')
})

test.describe('with several fingers', () => {
  multiTouch()

  test('a finger taps to select, drags a selected element to move it, and pans over one not selected', async ({ app }) => {
    await twoShapes(app)
    const touch = await Fingers.on(app.page)
    await touch.tap(await app.centre('a'))
    expect(await app.selection()).toEqual(['a'])
    await touch.tap({ x: 700, y: 520 })
    expect(await app.selection()).toEqual([])

    // Not selected: the board moves, the element stays.
    const b = await app.centre('b')
    await touch.drag(b, { x: -60, y: -40 })
    await expect.poll(async () => (await camera(app)).x).toBe(-60)
    expect(await camera(app)).toMatchObject({ x: -60, y: -40, z: 1 })
    expect(await app.selection()).toEqual([])
    expect(await app.el('b')).toMatchObject({ x: 400, y: 100 })

    await app.camera(0, 0, 1)
    await touch.tap(b)
    expect(await app.selection()).toEqual(['b'])
    await touch.drag(b, { x: 60, y: 40 })
    await expect.poll(async () => (await app.el('b')).x).toBe(460)
    expect(await app.el('b')).toMatchObject({ x: 460, y: 140 })
    expect(await camera(app)).toMatchObject({ x: 0, y: 0, z: 1 })
  })

  test('a finger on empty space pans, and two fingers pinch', async ({ app }) => {
    await twoShapes(app)
    const touch = await Fingers.on(app.page)
    await touch.drag({ x: 640, y: 420 }, { x: -100, y: -50 })
    await expect.poll(async () => (await camera(app)).x).toBe(-100)
    expect(await camera(app)).toMatchObject({ x: -100, y: -50, z: 1 })
    expect(await app.selection()).toEqual([])
    expect(await app.el('a')).toMatchObject({ x: 100, y: 100 })

    await app.camera(0, 0, 1)
    await touch.down({ x: 500, y: 400 }, { x: 600, y: 400 })
    await touch.move(
      [
        { x: 500, y: 400 },
        { x: 600, y: 400 },
      ],
      [
        { x: 450, y: 400 },
        { x: 650, y: 400 },
      ],
    )
    await touch.up()
    expect((await camera(app)).z).toBeCloseTo(2, 1)
  })

  test('a finger whose lifting never arrived is let go, so the next one pans instead of zooming', async ({ app }) => {
    await twoShapes(app)
    // A finger held down on the board whose pointerup is lost, as Safari on an iPad sometimes does.
    await app.page.evaluate(() => {
      const board = document.querySelector('.board')!
      const at = { clientX: 300, clientY: 400, bubbles: true, cancelable: true, button: 0, buttons: 1 }
      board.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerId: 1, pointerType: 'touch', isPrimary: true }))
    })
    const touch = await Fingers.on(app.page)
    await touch.drag({ x: 640, y: 420 }, { x: -100, y: -50 })
    await expect.poll(async () => (await camera(app)).x).toBe(-100)
    expect(await camera(app)).toMatchObject({ x: -100, y: -50, z: 1 })

    // Two fingers together still pinch.
    await touch.down({ x: 500, y: 400 }, { x: 600, y: 400 })
    await touch.move(
      [
        { x: 500, y: 400 },
        { x: 600, y: 400 },
      ],
      [
        { x: 450, y: 400 },
        { x: 650, y: 400 },
      ],
    )
    await touch.up()
    expect((await camera(app)).z).toBeCloseTo(2, 1)
  })

  test('a second finger cancels the move the first one began, and pinches instead', async ({ app }) => {
    await twoShapes(app)
    const touch = await Fingers.on(app.page)
    const a = await app.centre('a')
    await touch.tap(a)
    await touch.down(a)
    await touch.move([a], [{ x: a.x + 30, y: a.y }])
    // Chromium hands finger moves to the page once a frame.
    await expect.poll(async () => (await app.el('a')).x).toBe(130)

    const other = { x: a.x + 200, y: a.y }
    await touch.down({ x: a.x + 30, y: a.y }, other)
    await expect.poll(async () => (await app.el('a')).x).toBe(100)
    await touch.move(
      [{ x: a.x + 30, y: a.y }, other],
      [
        { x: a.x - 20, y: a.y },
        { x: other.x + 50, y: other.y },
      ],
    )
    await touch.up()
    expect(await app.el('a')).toMatchObject({ x: 100, y: 100 })
    expect((await camera(app)).z).toBeGreaterThan(1.3)
  })

  test('holding a finger opens the board menu, which can follow a link', async ({ app }) => {
    await app.board([shape('a', 100, 100, { href: '#b' }), shape('b', 1400, 900)])
    const touch = await Fingers.on(app.page)
    await touch.hold(await app.centre('a'))
    const menu = app.page.locator('.ui-board-menu')
    await expect(menu).toBeVisible()
    expect(await app.selection()).toEqual(['a'])
    await touch.up()
    // Lifting the finger leaves the menu open.
    await expect(menu).toBeVisible()
    await menu.locator('[data-command=openLink]').click()
    await expect.poll(async () => (await camera(app)).x).toBeLessThan(-500)

    await app.camera(0, 0, 1)
    await touch.hold({ x: 700, y: 520 })
    await expect(menu.locator('[data-command=selectAll]')).toBeVisible()
    await touch.up()
    expect(await app.selection()).toEqual([])
  })

  test('drawing tools take a finger; after a pen has drawn, a finger with the Pen tool pans', async ({ app }) => {
    await twoShapes(app)
    const touch = await Fingers.on(app.page)
    const count = async (type: string) => Object.values(await app.elements()).filter((el) => el.type === type).length

    await app.page.keyboard.press('n')
    await touch.tap({ x: 400, y: 450 })
    await expect(app.page.locator('.board-text-editor')).toBeFocused()
    await app.page.keyboard.press('Escape')
    expect(await count('shape')).toBe(3)

    await app.page.keyboard.press('p')
    await touch.drag({ x: 300, y: 300 }, { x: 120, y: 40 })
    expect(await count('stroke')).toBe(1)

    await touch.pen({ x: 300, y: 400 }, { x: 120, y: 40 })
    expect(await count('stroke')).toBe(2)
    await touch.drag({ x: 600, y: 300 }, { x: -80, y: 0 })
    expect(await count('stroke')).toBe(2)
    expect((await camera(app)).x).toBe(-80)
  })

  test('in the list of pages, a finger moves a page by its grip and scrolls elsewhere', async ({ app }) => {
    const now = '2026-11-29T00:00:00.000Z'
    const titles = ['One', 'Two', 'Three']
    await app.open({
      format: 'board',
      version: 1,
      meta: { title: 'Pages', created: now, updated: now },
      pages: titles.map((title, i) => ({ id: `p${i}`, title, order: [] })),
      elements: {},
    })
    const touch = await Fingers.on(app.page)
    const centre = async (selector: string) => {
      const box = (await app.page.locator(selector).boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const pages = () => app.page.evaluate(() => (window as never as { boardDev: { document: { get(): { doc: { board: { pages: { title: string }[] } } } } } }).boardDev.document.get().doc.board.pages.map((p) => p.title))
    await touch.tap(await centre('.ui-page-current'))
    await expect(app.page.locator('.ui-page-menu')).toBeVisible()

    // Dragged by its words, the row stays where it is.
    const two = await centre('.ui-page-row:has-text("Two") .ui-menu-label')
    await touch.drag(two, { x: 0, y: -60 })
    expect(await pages()).toEqual(titles)

    const grip = await centre('.ui-page-row:has-text("Three") .ui-page-grip')
    const one = (await app.page.locator('.ui-page-row:has-text("One")').boundingBox())!
    await touch.drag(grip, { x: 0, y: one.y + 6 - grip.y })
    await expect.poll(pages).toEqual(['Three', 'One', 'Two'])
    await expect(app.page.locator('.ui-page-current-text')).toHaveText('One')
  })

  test('a finger reaches a handle by the larger area around it', async ({ app }) => {
    await twoShapes(app)
    const touch = await Fingers.on(app.page)
    await touch.tap(await app.centre('a'))
    await expect(app.page.locator('.ov-grip[data-handle=se]')).toBeAttached()
    // The bottom-right corner is at (220, 180); press beside it, not on it.
    await touch.drag({ x: 232, y: 192 }, { x: 40, y: 20 })
    await expect.poll(async () => (await app.el('a')).w).toBeGreaterThan(150)
    const a = await app.el('a')
    expect(a.h).toBeGreaterThan(90)
    expect(a).toMatchObject({ x: 100, y: 100 })
  })
})
