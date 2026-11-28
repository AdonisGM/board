import { Check, Copy, createElement, type IconNode } from 'lucide'
import { APP } from '../app-info'
import { FORMAT_VERSION } from '../format/version'
import { createBrandLockup } from './brand/brand'
import { registerCommand } from './commands'
import { createDialog } from './dialog'
import { DEFAULT_LOCALE, t } from './i18n'

const COPIED_MS = 1500

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function icon(node: IconNode): SVGElement {
  return createElement(node, { 'aria-hidden': 'true' })
}

export function registerAbout(): void {
  const dialog = createDialog(t.commands.about, 'ui-about')
  const built = new Date(APP.builtAt)
  const builtAt = new Intl.DateTimeFormat(DEFAULT_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(built)

  const head = el('header', 'ui-about-head')
  head.append(createBrandLockup(APP.name))

  const intro = el('div', 'ui-about-intro')
  for (const paragraph of t.about.intro) intro.append(el('p', '', paragraph))

  const rows: [string, string][] = [
    [t.about.version, APP.mode === 'production' ? APP.version : `${APP.version} (${APP.mode})`],
    [t.about.commit, APP.commit],
    [t.about.builtAt, builtAt],
    [t.about.format, `v${FORMAT_VERSION} (${t.about.draft})`],
  ]
  const build = el('section', 'ui-about-build')
  const table = el('dl', 'ui-about-table')
  for (const [key, value] of rows) table.append(el('dt', '', key), el('dd', '', value))

  const copy = el('button', 'ui-about-copy')
  copy.type = 'button'
  const copyLabel = el('span', '', t.about.copy)
  copy.append(icon(Copy), copyLabel)
  let timer = 0
  copy.addEventListener('click', async () => {
    // The user agent goes into the copied text only, for bug reports.
    const text = [APP.name, ...rows.map(([k, v]) => `${k}: ${v}`), `Browser: ${navigator.userAgent}`].join('\n')
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      return
    }
    copy.replaceChildren(icon(Check), copyLabel)
    copyLabel.textContent = t.about.copied
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      copy.replaceChildren(icon(Copy), copyLabel)
      copyLabel.textContent = t.about.copy
    }, COPIED_MS)
  })
  build.append(el('h3', 'ui-about-label', t.about.build), table, copy)

  const main = el('div', 'ui-about-main')
  main.append(intro, build)

  const foot = el('footer', 'ui-about-foot', `© ${built.getFullYear()} AdonisGM`)

  dialog.body.append(head, main, foot)
  registerCommand('about', dialog.open)
}
