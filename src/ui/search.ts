import {
  createElement,
  Frame,
  Image,
  Link,
  MoveUpRight,
  Search,
  Shapes,
  StickyNote,
  Table,
  Type,
  X,
  type IconNode,
} from 'lucide'
import { documentStore } from '../model/document'
import { search, type SearchResult } from '../model/search'
import { registerCommand } from './commands'
import { t } from './i18n'
import { followHref } from './links'
import { createIconButton } from './widgets'
import { own } from './scope'

const ICONS: Partial<Record<SearchResult['type'], IconNode>> = {
  shape: Shapes,
  text: Type,
  container: Frame,
  arrow: MoveUpRight,
  table: Table,
  link: Link,
  image: Image,
}

// A single cell that grows into a text field when opened and shrinks back once
// it is empty and left. Results open in a list above it; matches on the current
// page are outlined on the board.
export function createSearch(onMatches: (ids: Set<string>) => void): HTMLElement {
  const root = document.createElement('div')
  root.className = 'ui-search'
  root.setAttribute('role', 'search')

  const input = document.createElement('input')
  input.type = 'search'
  input.id = 'ui-search-input'
  input.className = 'ui-search-input'
  input.placeholder = t.searchPlaceholder
  input.autocomplete = 'off'
  input.spellcheck = false
  input.setAttribute('aria-label', t.searchPlaceholder)
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-controls', 'ui-search-results')
  input.setAttribute('aria-expanded', 'false')

  const toggle = createIconButton(Search, 'find')
  toggle.classList.add('ui-search-toggle')
  toggle.setAttribute('aria-controls', input.id)
  toggle.setAttribute('aria-expanded', 'false')

  const clear = document.createElement('button')
  clear.type = 'button'
  clear.className = 'ui-search-clear'
  clear.setAttribute('aria-label', t.clearSearch)
  clear.append(createElement(X, { 'aria-hidden': 'true' }))

  const panel = document.createElement('div')
  panel.className = 'ui-search-results ui-panel'
  panel.hidden = true
  const status = document.createElement('div')
  status.className = 'ui-search-status'
  const list = document.createElement('ul')
  list.id = 'ui-search-results'
  list.setAttribute('role', 'listbox')
  panel.append(status, list)

  let results: SearchResult[] = []
  let active = 0

  const setOpen = (open: boolean) => {
    root.classList.toggle('is-open', open)
    toggle.setAttribute('aria-expanded', String(open))
  }

  const go = (result: SearchResult | undefined) => {
    if (result) followHref(`#${result.id}`)
  }

  const highlight = () => {
    for (const [i, item] of [...list.children].entries()) {
      item.setAttribute('aria-selected', String(i === active))
      if (i === active) item.scrollIntoView({ block: 'nearest' })
    }
    input.setAttribute('aria-activedescendant', results[active] ? `ui-search-${results[active].id}` : '')
  }

  const update = () => {
    const { doc, pageId } = documentStore.get()
    const query = input.value
    const previous = results[active]?.id
    results = doc && pageId && query.trim() ? search(doc.board, query, pageId) : []
    active = Math.max(0, results.findIndex((r) => r.id === previous))
    onMatches(new Set(results.filter((r) => r.pageId === pageId).map((r) => r.id)))
    panel.hidden = !query.trim()
    input.setAttribute('aria-expanded', String(!panel.hidden))
    status.textContent = results.length ? t.viewer.results(results.length) : t.viewer.noResults
    const pageTitle = (id: string) => doc?.board.pages.find((p) => p.id === id)?.title ?? ''
    list.replaceChildren(
      ...results.map((r, i) => {
        const item = document.createElement('li')
        item.id = `ui-search-${r.id}`
        item.className = 'ui-search-item'
        item.setAttribute('role', 'option')
        const icon = document.createElement('span')
        icon.className = 'ui-search-icon'
        icon.append(createElement(ICONS[r.type] ?? StickyNote, { 'aria-hidden': 'true' }))
        // Show a window of text around the match, with the match marked.
        const from = Math.max(0, r.start - 24)
        const snippet = document.createElement('span')
        snippet.className = 'ui-search-snippet'
        const mark = document.createElement('mark')
        mark.textContent = r.text.slice(r.start, r.end)
        snippet.append(`${from > 0 ? '…' : ''}${r.text.slice(from, r.start)}`, mark, r.text.slice(r.end, r.end + 60))
        item.append(icon, snippet)
        if (r.pageId !== pageId) {
          const page = document.createElement('span')
          page.className = 'ui-search-page'
          page.textContent = pageTitle(r.pageId)
          item.append(page)
        }
        item.addEventListener('pointerdown', (e) => e.preventDefault())
        item.addEventListener('click', () => {
          active = i
          highlight()
          go(r)
        })
        return item
      }),
    )
    highlight()
  }

  registerCommand('find', () => {
    setOpen(true)
    input.focus()
    input.select()
  })

  clear.addEventListener('click', () => {
    input.value = ''
    update()
    input.focus()
  })

  input.addEventListener('input', update)
  input.addEventListener('keydown', (e) => {
    // Keys pressed while an input method is composing a word are its own.
    if (e.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!results.length) return
      e.preventDefault()
      active = (active + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length
      highlight()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(results[active])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      input.value = ''
      update()
      setOpen(false)
      toggle.focus()
    }
  })

  root.addEventListener('focusout', (e) => {
    if (root.contains(e.relatedTarget as Node | null)) return
    panel.hidden = true
    input.setAttribute('aria-expanded', 'false')
    if (!input.value) setOpen(false)
  })
  input.addEventListener('focus', () => {
    if (input.value.trim()) update()
  })
  own(
    documentStore.subscribe(() => {
      if (input.value.trim() && !panel.hidden) update()
      else onMatches(new Set())
    }),
  )

  root.append(toggle, input, clear, panel)
  return root
}
