import { readFileSync } from 'node:fs'
import { expect, test, type App } from './app'

async function exportAs(app: App, command: string, choose: string[] = []): Promise<Buffer> {
  await app.menu('file', command, 'export')
  for (const label of choose) await app.page.locator('.ui-export [role=radio]', { hasText: label }).click()
  const download = app.page.waitForEvent('download')
  await app.page.click('.ui-export .ui-button--primary')
  return readFileSync(await (await download).path())
}

test('exports PNG, SVG and JSON Canvas', async ({ app }) => {
  await app.openExample()
  const png = await exportAs(app, 'exportPng', ['1×'])
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  const svg = (await exportAs(app, 'exportSvg')).toString()
  expect(svg.startsWith('<svg')).toBe(true)
  expect(svg).toContain('Board showcase')
  const canvas = JSON.parse((await exportAs(app, 'exportJsonCanvas')).toString())
  expect(canvas.nodes.length).toBeGreaterThan(10)
})

test('exports every page as a PDF with a sound index', async ({ app }) => {
  await app.openExample()
  const pdf = (await exportAs(app, 'exportPdf', ['All pages', 'A4', '1×'])).toString('latin1')
  expect(pdf.startsWith('%PDF-1.4')).toBe(true)
  expect(pdf).toContain('/Count 2')
  const offsets = [...pdf.matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]))
  offsets.forEach((offset, i) => expect(pdf.slice(offset, offset + 12)).toContain(`${i + 1} 0 obj`))
})

test('shows its progress on a big board and can be cancelled', async ({ app, page }) => {
  await page.evaluate(() => (window as never as { boardDev: { stress(n: number, a: boolean): Promise<void> } }).boardDev.stress(3000, true))
  await app.dismissToasts()
  let downloaded = false
  page.on('download', () => (downloaded = true))
  await app.menu('file', 'exportPdf', 'export')
  await page.click('.ui-export .ui-button--primary')
  const card = page.locator('.ui-progress')
  await expect(card).toBeVisible()
  await expect(card.locator('.ui-progress-percent')).not.toHaveText('0%')
  await card.locator('button', { hasText: 'Cancel' }).click()
  await expect(app.toast()).toHaveText('Export cancelled')
  await page.waitForTimeout(1000)
  expect(downloaded).toBe(false)
})
