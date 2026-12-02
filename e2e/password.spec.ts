import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { App, expect, shape, test } from './app'

// A board locked with a password: its file and its draft are encrypted, and
// opening either asks for the password.

const PASSWORD = 'correct horse'
const SECRET = 'Kế hoạch bí mật'
const dialog = (page: Page) => page.locator('.ui-form--password')
const lock = (page: Page) => page.locator('.ui-board-lock')

async function setPassword(app: App, password = PASSWORD) {
  await app.menu('file', 'password')
  await expect(dialog(app.page).locator('.ui-dialog-title')).toHaveText('Protect with a password')
  await dialog(app.page).locator('input >> nth=0').fill(password)
  await dialog(app.page).locator('input >> nth=1').fill(password)
  await dialog(app.page).locator('.ui-button--primary').click()
  await expect(app.toast()).toHaveText('Password set. Save to encrypt the file.')
  await app.dismissToasts()
}

async function saved(page: Page): Promise<Buffer> {
  const download = page.waitForEvent('download')
  await page.keyboard.press('ControlOrMeta+s')
  return readFileSync(await (await download).path())
}

// The file dropped on the page, as if from the desktop.
async function drop(page: Page, bytes: Buffer, name: string) {
  await page.evaluate(
    ([data, n]) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(data)], n))
      document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, clientX: 400, clientY: 400, bubbles: true, cancelable: true }))
    },
    [[...bytes], name] as const,
  )
}

async function unlock(page: Page, password: string) {
  await dialog(page).locator('input').fill(password)
  await dialog(page).locator('input').press('Enter')
}

// The right password: the dialog closes once the key is drawn and the board is open.
async function unlocked(page: Page, password = PASSWORD) {
  await unlock(page, password)
  await expect(dialog(page)).toHaveCount(0)
}

test('a password encrypts the saved file, which opens again only with it', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await expect(lock(page)).toBeHidden()

  // Too short, then typed differently twice.
  await app.menu('file', 'password')
  const [first, second] = [dialog(page).locator('input >> nth=0'), dialog(page).locator('input >> nth=1')]
  await expect(first).toHaveAttribute('type', 'password')
  await first.fill('short')
  await second.fill('short')
  await first.press('Enter')
  await expect(dialog(page).locator('.ui-form-error')).toHaveText('Use at least 8 characters.')
  await first.fill(PASSWORD)
  await second.fill(`${PASSWORD}!`)
  await second.press('Enter')
  await expect(dialog(page).locator('.ui-form-error')).toHaveText("The two passwords don't match.")
  await page.keyboard.press('Escape')
  await expect(lock(page)).toBeHidden()

  await setPassword(app)
  await expect(lock(page)).toBeVisible()
  await expect(page.locator('.ui-board-badge')).toHaveText('Not saved')

  const file = await saved(page)
  expect(file.subarray(0, 8).toString()).toBe('BOARDENC')
  for (const words of ['Secret plan', SECRET, '"format"']) expect(file.includes(Buffer.from(words))).toBe(false)
  // A fresh IV on every save: the same board never writes the same bytes.
  const again = await saved(page)
  expect(again.equals(file)).toBe(false)
  expect(again.subarray(0, 30).equals(file.subarray(0, 30))).toBe(true)

  await app.menu('file', 'closeBoard')
  await drop(page, file, 'Secret plan.board')
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('Secret plan.board is protected')
  await expect(dialog(page).locator('input')).toHaveAttribute('autocomplete', 'current-password')
  await unlock(page, 'wrong password')
  await expect(dialog(page).locator('.ui-form-error')).toHaveText('Wrong password, or the file is damaged.')
  await unlocked(page)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Secret plan')
  expect((await app.el('a')).text).toBe(SECRET)
  await expect(lock(page)).toBeVisible()
  await expect(page.locator('.ui-board-badge')).toHaveText('')
})

test('closing the password dialog leaves the board that was open', async ({ app, page }) => {
  await app.board([shape('a', 100, 100)], 'Secret plan')
  await setPassword(app)
  const file = await saved(page)
  await app.board([shape('b', 100, 100)], 'Other')
  await drop(page, file, 'Secret plan.board')
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Other')
})

test('the password can be changed or removed; removing it saves the file readable again', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await setPassword(app)
  await saved(page)

  await app.menu('file', 'password')
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('Change password')
  await dialog(page).locator('input >> nth=0').fill('another password')
  await dialog(page).locator('input >> nth=1').fill('another password')
  await dialog(page).locator('.ui-button--primary').click()
  await expect(app.toast()).toHaveText('Password changed. Save to use it for the file.')
  await app.dismissToasts()
  const changed = await saved(page)
  await app.menu('file', 'closeBoard')
  await drop(page, changed, 'Secret plan.board')
  await unlock(page, PASSWORD)
  await expect(dialog(page).locator('.ui-form-error')).toHaveText('Wrong password, or the file is damaged.')
  await unlocked(page, 'another password')
  await expect(page.locator('.ui-board-title-text')).toHaveText('Secret plan')
  await app.dismissToasts()

  await app.menu('file', 'password')
  await dialog(page).locator('.ui-button:has-text("Remove password")').click()
  await expect(app.toast()).toHaveText('Password removed. Save to write the file without it.')
  await expect(lock(page)).toBeHidden()
  const plain = JSON.parse((await saved(page)).toString())
  expect(plain.elements.a.text).toBe(SECRET)
})

type DraftEntry = { keys: string[]; text: string }

// What this browser keeps of the open board, as anyone with the profile could read it.
const drafts = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<DraftEntry[]>((resolve, reject) => {
        const open = indexedDB.open('board', 1)
        open.onsuccess = () => {
          const all = open.result.transaction('drafts').objectStore('drafts').getAll()
          all.onsuccess = () => {
            const bytes = (value: unknown): string =>
              value instanceof Uint8Array ? new TextDecoder().decode(value) : typeof value === 'object' && value ? Object.values(value).map(bytes).join(' ') : String(value)
            resolve((all.result as Record<string, unknown>[]).map((d) => ({ keys: Object.keys(d), text: JSON.stringify(d) + bytes(d) })))
          }
          all.onerror = () => reject(all.error)
        }
        open.onerror = () => reject(open.error)
      }),
  )

test('the draft of a locked board is kept encrypted, and coming back to it asks for the password', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await setPassword(app)
  await expect.poll(async () => (await drafts(page)).map((d) => d.keys.includes('locked'))).toEqual([true])
  const [draft] = await drafts(page)
  expect(draft.keys).not.toContain('board')
  expect(draft.text).not.toContain('Secret plan')
  expect(draft.text).not.toContain(SECRET)

  // Closing the dialog leaves the draft for later.
  await page.reload()
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('Unlock test.board')
  await page.keyboard.press('Escape')
  await expect(page.locator('.ui-empty')).toBeVisible()
  await page.reload()
  await unlock(page, 'wrong password')
  await expect(dialog(page).locator('.ui-form-error')).toHaveText('Wrong password, or the file is damaged.')
  await unlocked(page)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Secret plan')
  expect((await app.el('a')).text).toBe(SECRET)
  await expect(lock(page)).toBeVisible()

  // A draft whose password is forgotten can be let go.
  await page.reload()
  await dialog(page).locator('.ui-button:has-text("Discard changes")').click()
  await expect(page.locator('.ui-empty')).toBeVisible()
  await expect.poll(async () => (await drafts(page)).length).toBe(0)
  await page.reload()
  await page.waitForFunction(() => 'boardDev' in window)
  await page.waitForTimeout(300)
  await expect(dialog(page)).toHaveCount(0)
})

// A file on disk and its handle, holding bytes, as File System Access gives them in Chrome.
async function openFromDisk(app: App, text: string) {
  await app.page.evaluate(async (initial) => {
    let content: Uint8Array = new TextEncoder().encode(initial)
    let modified = 1_000_000
    const handle = {
      kind: 'file',
      name: 'plan.board',
      getFile: async () => new File([content as Uint8Array<ArrayBuffer>], 'plan.board', { lastModified: modified }),
      createWritable: async () => {
        const parts: BlobPart[] = []
        return {
          write: async (part: BlobPart) => void parts.push(part),
          close: async () => {
            content = new Uint8Array(await new Blob(parts).arrayBuffer())
            modified += 1000
          },
        }
      },
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    }
    const w = window as never as Record<string, unknown> & { boardDev: { openHandle(h: unknown): Promise<boolean> } }
    w.disk = { get: () => content, set: (next: Uint8Array) => ((content = next), (modified += 1000)) }
    await w.boardDev.openHandle(handle)
  }, text)
  await app.dismissToasts()
}

const now = '2026-11-29T00:00:00.000Z'
const planText = JSON.stringify({
  format: 'board',
  version: 1,
  meta: { title: 'Plan', created: now, updated: now },
  pages: [{ id: 'p', title: 'Page 1', order: ['a'] }],
  elements: { a: shape('a', 100, 100) },
})

// Another tab saves the file with a key of its own: the same one, or a new password's.
const saveElsewhere = (page: Page, sameKey: boolean) =>
  page.evaluate(async (same) => {
    type Seal = { key: CryptoKey; salt: Uint8Array; iterations: number }
    const w = window as never as {
      disk: { get(): Uint8Array; set(b: Uint8Array): void }
      boardDev: { document: { get(): { doc: { seal: Seal } } } }
    }
    const seal = w.boardDev.document.get().doc.seal
    const disk = w.disk.get()
    const header = disk.slice(0, 42)
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: header.slice(30, 42), additionalData: header }, seal.key, disk.slice(42))
    const board = JSON.parse(new TextDecoder().decode(plain))
    board.meta.title = 'Plan, edited elsewhere'
    let key = seal.key
    if (!same) {
      const salt = crypto.getRandomValues(new Uint8Array(16))
      header.set(salt, 14)
      const material = await crypto.subtle.importKey('raw', new TextEncoder().encode('a new password'), 'PBKDF2', false, ['deriveKey'])
      key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: seal.iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt'])
    }
    header.set(crypto.getRandomValues(new Uint8Array(12)), 30)
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: header.slice(30, 42), additionalData: header }, key, new TextEncoder().encode(JSON.stringify(board)))
    const out = new Uint8Array(42 + cipher.byteLength)
    out.set(header)
    out.set(new Uint8Array(cipher), 42)
    w.disk.set(out)
  }, sameKey)

const comeBack = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))

test('a locked file saved elsewhere with the same password is read again without asking; with another, a notice waits', async ({ app, page }) => {
  await openFromDisk(app, planText)
  await setPassword(app)
  await page.keyboard.press('ControlOrMeta+s')
  await expect(app.toast()).toHaveText('Saved plan.board')
  await app.dismissToasts()
  expect(await page.evaluate(() => new TextDecoder().decode((window as never as { disk: { get(): Uint8Array } }).disk.get().slice(0, 8)))).toBe('BOARDENC')

  await saveElsewhere(page, true)
  await comeBack(page)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Plan, edited elsewhere')
  await expect(app.toast()).toHaveText('Reloaded plan.board, which changed on disk')
  await expect(dialog(page)).toHaveCount(0)
  await expect(lock(page)).toBeVisible()
  await app.dismissToasts()

  await saveElsewhere(page, false)
  await comeBack(page)
  await expect(app.toast()).toHaveText('plan.board changed on disk')
  await expect(dialog(page)).toHaveCount(0)
  // Choosing to reload asks for the new password.
  await page.click('.ui-toast-action')
  await page.click('.ui-confirm .ui-button:has-text("Open the file on disk")')
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('plan.board is protected')
  await unlocked(page, 'a new password')
  await expect(page.locator('.ui-board-title-text')).toHaveText('Plan, edited elsewhere')
})

const screen = (page: Page) => page.locator('.ui-form--locked')

test('locking a board takes it off the page until its password is given, unsaved changes and all', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await setPassword(app)
  await app.drag(await app.centre('a'), { x: 80, y: 0 })
  await app.camera(-40, -30, 1.25)

  // The lock beside the title.
  await expect(lock(page)).toHaveAttribute('data-tip', 'Lock now')
  await lock(page).click()
  await expect(screen(page).locator('.ui-dialog-title')).toHaveText('test.board is locked')
  // Nothing of the board is left on the page, nor in the tab's title.
  await expect(page.locator('.board-world [data-id]')).toHaveCount(0)
  expect(await page.evaluate(() => document.body.innerText)).not.toContain(SECRET)
  expect(await page.title()).not.toContain('Secret plan')
  expect(await page.evaluate(() => (window as never as { boardDev: { document: { get(): { doc: unknown } } } }).boardDev.document.get().doc)).toBeNull()
  // There is no getting past it: no cancel, Escape and the backdrop do nothing, and shortcuts are off.
  await expect(screen(page).locator('.ui-button:has-text("Cancel")')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.mouse.click(10, 400)
  await expect(screen(page)).toBeVisible()
  // The draft is kept, encrypted, while it is locked.
  await page.waitForTimeout(1000)
  const [draft] = await drafts(page)
  expect(draft.keys).toContain('locked')
  expect(draft.text).not.toContain(SECRET)

  await unlock(page, 'wrong password')
  await expect(screen(page).locator('.ui-form-error')).toHaveText('Wrong password, or the file is damaged.')
  await unlocked(page)
  await expect(page.locator('.ui-board-title-text')).toHaveText('Secret plan')
  expect((await app.el('a')).x).toBe(180)
  expect(await page.evaluate(() => (window as never as { boardDev: { camera: { get(): unknown } } }).boardDev.camera.get())).toEqual({ x: -40, y: -30, z: 1.25 })
  await expect(page.locator('.ui-board-badge')).toHaveText('Not saved')
  await expect(lock(page)).toBeVisible()
  // Saving still uses the password.
  expect((await saved(page)).subarray(0, 8).toString()).toBe('BOARDENC')
})

test('Lock Board on a board without a password sets one first', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await app.menu('file', 'lockBoard')
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('Protect with a password')
  await dialog(page).locator('input >> nth=0').fill(PASSWORD)
  await dialog(page).locator('input >> nth=1').fill(PASSWORD)
  await dialog(page).locator('.ui-button--primary').click()
  await expect(screen(page)).toBeVisible()
  await expect(page.locator('.board-world [data-id]')).toHaveCount(0)
  await unlocked(page)
  expect((await app.el('a')).text).toBe(SECRET)
})

test('a locked board survives a reload, and closing it keeps unsaved changes for next time', async ({ app, page }) => {
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await setPassword(app)
  await app.menu('file', 'lockBoard')
  await expect(screen(page)).toBeVisible()
  await page.reload()
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('Unlock test.board')
  await unlocked(page)
  expect((await app.el('a')).text).toBe(SECRET)

  await app.menu('file', 'lockBoard')
  await screen(page).locator('.ui-button:has-text("Close board")').click()
  await expect(page.locator('.ui-empty')).toBeVisible()
  await page.reload()
  await expect(dialog(page).locator('.ui-dialog-title')).toHaveText('Unlock test.board')
  await unlocked(page)
  expect((await app.el('a')).text).toBe(SECRET)
})

// A fresh app on a clock the test moves on.
async function onClock(page: Page): Promise<App> {
  await page.clock.install()
  const app = new App(page)
  await app.start()
  return app
}

test('a board with a password locks itself after 30 minutes with nothing done', async ({ page }) => {
  const app = await onClock(page)
  await app.board([shape('a', 100, 100, { text: SECRET })], 'Secret plan')
  await setPassword(app)
  await page.clock.fastForward('29:00')
  await expect(screen(page)).toHaveCount(0)
  // Anything done in the tab starts the wait again.
  await page.mouse.move(300, 300)
  await page.mouse.move(320, 310)
  await page.clock.fastForward('29:00')
  await expect(screen(page)).toHaveCount(0)
  // A dialog left open goes too. Opening it counts as something done.
  await app.menu('file', 'password')
  await page.clock.fastForward('29:00')
  await expect(screen(page)).toHaveCount(0)
  await page.clock.fastForward('02:00')
  await expect(screen(page)).toBeVisible()
  await expect(page.locator('dialog[open]')).toHaveCount(1)
  await expect(page.locator('.board-world [data-id]')).toHaveCount(0)
  // The closed dialog leaves the page once its closing animation has run, on the test's clock.
  await page.clock.runFor(1000)
  await unlocked(page)
  expect((await app.el('a')).text).toBe(SECRET)
})

test('a board without a password is never locked by itself', async ({ page }) => {
  const app = await onClock(page)
  await app.board([shape('a', 100, 100)], 'Open plan')
  await page.clock.fastForward('02:00:00')
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  expect(await app.el('a')).toBeDefined()
})

test('File › Auto-Lock sets how long to wait, or turns it off, and is remembered', async ({ page }) => {
  const app = await onClock(page)
  const choose = async (command: string) => {
    await app.menu('file', command, 'autoLock')
  }
  const checked = async () => {
    await page.click('#ui-menu-trigger-file')
    await page.hover('[data-submenu=autoLock]')
    const label = await page.locator('.ui-submenu [aria-checked=true] .ui-menu-label').textContent()
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    return label
  }
  await app.board([shape('a', 100, 100)], 'Secret plan')
  await setPassword(app)
  expect(await checked()).toBe('After 30 minutes')

  await choose('autoLockOff')
  await page.clock.fastForward('02:00:00')
  await expect(screen(page)).toHaveCount(0)

  await choose('autoLock5')
  await page.clock.fastForward('06:00')
  await expect(screen(page)).toBeVisible()
  await unlocked(page)

  await page.reload()
  await page.waitForFunction(() => 'boardDev' in window)
  await unlocked(page)
  expect(await checked()).toBe('After 5 minutes')
})
