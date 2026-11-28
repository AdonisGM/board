import { createElement, Download } from 'lucide'
import { registerCommand } from './commands'
import { createDialog } from './dialog'
import { t } from './i18n'

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function steps(title: string, items: readonly string[], ordered = true): HTMLElement {
  const section = el('section', 'ui-skill-section')
  const list = el(ordered ? 'ol' : 'ul', 'ui-skill-list')
  for (const item of items) list.append(el('li', '', item))
  section.append(el('h3', 'ui-skill-label', title), list)
  return section
}

export function registerClaudeSkill(): void {
  const dialog = createDialog(t.skill.title, 'ui-skill')
  const s = t.skill

  const head = el('header', 'ui-skill-head')
  head.append(el('h2', 'ui-dialog-title', s.title), el('p', 'ui-skill-intro', s.intro))

  const download = el('a', 'ui-skill-download')
  download.href = `./${__SKILL_FILE__}`
  download.download = __SKILL_FILE__
  download.append(createElement(Download, { 'aria-hidden': 'true' }), document.createTextNode(s.download))

  const examples = steps(s.askTitle, s.examples, false)
  examples.classList.add('ui-skill-examples')

  dialog.body.append(
    head,
    download,
    steps(s.appTitle, s.appSteps),
    steps(s.codeTitle, s.codeSteps),
    examples,
    el('p', 'ui-skill-open', s.open),
  )
  registerCommand('claudeSkill', dialog.open)
}
