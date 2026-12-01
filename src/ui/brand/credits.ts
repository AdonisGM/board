import { APP } from '../../app-info'
import { FORMAT_VERSION } from '../../format/version'
import { DEFAULT_LOCALE, t } from '../i18n'
import { IS_MAC } from '../shortcut'
import { createBrandLockup, createBrandMark } from './brand'

// Movie-style end credits, rolled by ⌘/Ctrl-clicking the logo.

const SPEED = 60 // px per second
const TOOLS = ['TypeScript', 'Vite', 'TypeBox', 'marked', 'fflate', 'bpmn-js', 'KaTeX', 'Lucide', 'Inter', 'JetBrains Mono']

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function block(role: string, ...names: string[]): HTMLElement {
  const section = el('section', 'ui-credits-block')
  section.append(el('h3', 'ui-credits-role', role))
  for (const name of names) section.append(el('p', 'ui-credits-name', name))
  return section
}

export function openCredits(): void {
  if (document.querySelector('.ui-credits[open]')) return
  const c = t.credits
  const dialog = el('dialog', 'ui-credits')
  dialog.setAttribute('aria-label', c.title)
  const roll = el('div', 'ui-credits-roll')

  const head = el('div', 'ui-credits-head')
  head.append(createBrandLockup(APP.name), el('p', 'ui-credits-tagline', c.tagline))

  const built = new Intl.DateTimeFormat(DEFAULT_LOCALE, { dateStyle: 'long' }).format(new Date(APP.builtAt))
  const timeline = el('section', 'ui-credits-block')
  timeline.append(el('h3', 'ui-credits-role', c.dayOne))
  for (const [time, what] of c.milestones) {
    const row = el('p', 'ui-credits-row')
    row.append(el('span', 'ui-credits-time', time), el('span', 'ui-credits-what', what))
    timeline.append(row)
  }

  const end = el('div', 'ui-credits-end')
  const mark = createBrandMark()
  mark.setAttribute('aria-hidden', 'true')
  end.append(mark, el('p', 'ui-credits-tagline', c.end))

  roll.append(
    head,
    block(c.madeBy, 'AdonisGM'),
    block(c.format, `.board v${FORMAT_VERSION}`),
    block(c.version, `${APP.version} · ${APP.commit}`),
    block(c.built, built),
    timeline,
    block(c.builtWith, ...TOOLS),
    block(c.thanks, ...c.thanksTo.map((line) => (IS_MAC ? line : line.replace('⌘', 'Ctrl')))),
    end,
  )
  // The stage fades the roll in at the bottom and out at the top.
  const stage = el('div', 'ui-credits-stage')
  stage.append(roll)
  dialog.append(stage, el('p', 'ui-credits-hint', c.hint))
  document.body.append(dialog)

  const close = () => {
    if (dialog.open) dialog.close()
  }
  dialog.addEventListener('click', close)
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  dialog.showModal()

  // The roll starts below the screen and ends once the last line has gone by the middle.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    dialog.classList.add('is-still')
    return
  }
  const distance = innerHeight / 2 + roll.offsetHeight
  roll.animate([{ transform: `translateY(${innerHeight}px)` }, { transform: `translateY(${innerHeight / 2 - roll.offsetHeight}px)` }], {
    duration: (distance / SPEED) * 1000 + (innerHeight / 2 / SPEED) * 1000,
    easing: 'linear',
    fill: 'forwards',
  }).onfinish = () => setTimeout(close, 2600)
}
