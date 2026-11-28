import { ArrowUpRight, Check, Copy, createElement, type IconNode } from 'lucide'
import { APP, AUTHOR } from '../app-info'
import { FORMAT_VERSION } from '../format/version'
import { createBrandMark } from './brand/brand'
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
  const builtAt = new Intl.DateTimeFormat(DEFAULT_LOCALE, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(APP.builtAt),
  )

  const head = el('header', 'ui-about-head')
  const mark = createBrandMark()
  mark.classList.add('ui-about-mark')
  head.append(mark, el('h2', 'ui-about-title', APP.name), el('p', 'ui-about-tagline', t.about.tagline))

  const author = el('section', 'ui-about-section')
  author.append(
    el('h3', 'ui-about-label', t.about.madeBy),
    el('p', 'ui-about-name', AUTHOR.name),
    el('p', 'ui-about-role', t.about.role),
  )
  const links = el('ul', 'ui-about-links')
  for (const link of AUTHOR.links) {
    const a = el('a', 'ui-about-link')
    a.href = link.url
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.append(el('span', 'ui-about-link-kind', t.about.links[link.kind]), el('span', 'ui-about-link-url', link.label), icon(ArrowUpRight))
    const li = document.createElement('li')
    li.append(a)
    links.append(li)
  }
  author.append(links)

  const rows: [string, string][] = [
    [t.about.version, APP.mode === 'production' ? APP.version : `${APP.version} (${APP.mode})`],
    [t.about.commit, APP.commit],
    [t.about.builtAt, builtAt],
    [t.about.format, `v${FORMAT_VERSION} (${t.about.draft})`],
  ]
  const build = el('section', 'ui-about-section')
  const table = el('dl', 'ui-about-build')
  for (const [key, value] of rows) table.append(el('dt', '', key), el('dd', '', value))

  const copy = el('button', 'ui-about-copy')
  copy.type = 'button'
  const copyLabel = el('span', '', t.about.copy)
  copy.append(icon(Copy), copyLabel)
  let timer = 0
  copy.addEventListener('click', async () => {
    // The user agent goes into the copied text only, for bug reports.
    const text = [...rows.map(([k, v]) => `${k}: ${v}`), `Browser: ${navigator.userAgent}`].join('\n')
    try {
      await navigator.clipboard.writeText(`${APP.name}\n${text}`)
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
  dialog.body.append(head, author, build)

  registerCommand('about', dialog.open)
}
