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
  const dialog = createDialog(t.skill.title, { className: 'ui-skill', header: true, footer: true })
  const s = t.skill

  dialog.header!.append(el('h2', 'ui-dialog-title', s.title))

  const download = el('a', 'ui-skill-download')
  download.href = `./${__SKILL_FILE__}`
  download.download = __SKILL_FILE__
  download.append(createElement(Download, { 'aria-hidden': 'true' }), document.createTextNode(s.download))

  const examples = steps(s.askTitle, s.examples, false)
  examples.classList.add('ui-skill-examples')

  dialog.body.append(el('p', 'ui-skill-intro', s.intro), steps(s.appTitle, s.appSteps), steps(s.codeTitle, s.codeSteps), examples)
  // The download stays in reach in the footer however far the steps scroll.
  dialog.footer!.append(download, el('p', 'ui-skill-open', s.open))
  registerCommand('claudeSkill', dialog.open)
}
