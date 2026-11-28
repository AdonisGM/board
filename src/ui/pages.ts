import { createElement, Plus, X } from 'lucide'
import { addPage, deletePage, movePage, renamePage } from '../edit/pages'
import { documentStore, showPage } from '../model/document'
import { editor } from '../model/editor'
import { ask } from './confirm'
import { t } from './i18n'
import { own } from './scope'

// One tab per page, in file order. On an editable board, + adds a page, a
// double-click renames one, × deletes it and dragging a tab moves it. Every one
// of these is an undo step. The dock hides itself while no board is open.

const DRAG_START = 4

export function createPageTabs(onVisibility: (visible: boolean) => void): HTMLElement {
  const root = document.createElement('div')
  root.className = 'ui-pages-wrap'
  const bar = document.createElement('div')
  bar.className = 'ui-pages'
  bar.setAttribute('role', 'tablist')
  bar.setAttribute('aria-label', t.viewer.pages)
  const add = document.createElement('button')
  add.type = 'button'
  add.className = 'ui-icon-btn ui-page-add'
  add.setAttribute('aria-label', t.viewer.addPage)
  add.dataset.tip = t.viewer.addPage
  add.append(createElement(Plus, { 'aria-hidden': 'true' }))
  root.append(bar, add)

  let renaming: string | null = null

  const editable = () => {
    const doc = documentStore.get().doc
    return !!doc && !doc.readOnly
  }

  add.addEventListener('click', () => {
    const doc = documentStore.get().doc
    if (!doc || !editable()) return
    const taken = new Set(doc.board.pages.map((p) => p.title))
    let n = doc.board.pages.length + 1
    while (taken.has(t.viewer.newPage(n))) n++
    let id = ''
    editor.transact('Add page', (tx) => (id = addPage(tx, t.viewer.newPage(n))))
    showPage(id)
    startRename(id)
  })

  const remove = async (pageId: string) => {
    const doc = documentStore.get().doc
    const page = doc?.board.pages.find((p) => p.id === pageId)
    if (!doc || !page || doc.board.pages.length <= 1) return
    if (page.order.length) {
      const choice = await ask(t.viewer.deletePageTitle(page.title), t.viewer.deletePageBody(page.order.length), [
        { id: 'cancel', label: t.save.cancel },
        { id: 'delete', label: t.viewer.delete, primary: true },
      ])
      if (choice !== 'delete' || documentStore.get().doc !== doc) return
    }
    // The step belongs to the deleted page, so undo shows it again; the view moves to a neighbour first.
    const index = doc.board.pages.findIndex((p) => p.id === pageId)
    const tx = editor.begin('Delete page')
    if (documentStore.get().pageId === pageId) showPage(doc.board.pages[index + 1]?.id ?? doc.board.pages[index - 1].id)
    deletePage(tx, pageId)
    tx.commit()
  }

  const startRename = (pageId: string) => {
    if (!editable()) return
    renaming = pageId
    render()
  }

  const renameField = (pageId: string, title: string) => {
    const input = document.createElement('input')
    input.className = 'ui-page-input'
    input.value = title
    input.spellcheck = false
    input.size = Math.max(4, title.length)
    let done = false
    const finish = (keep: boolean) => {
      if (done) return
      done = true
      renaming = null
      const next = input.value.trim()
      if (keep && next && next !== title) editor.transact('Rename page', (tx) => renamePage(tx, pageId, next))
      render()
    }
    input.addEventListener('input', () => (input.size = Math.max(4, input.value.length)))
    input.addEventListener('keydown', (e) => {
      // Enter and Escape belong to the input method while a word is being composed.
      if (e.isComposing) return
      e.stopPropagation()
      if (e.key === 'Enter') finish(true)
      else if (e.key === 'Escape') finish(false)
    })
    input.addEventListener('blur', () => finish(true))
    requestAnimationFrame(() => {
      input.focus()
      input.select()
    })
    return input
  }

  // Dragging a tab moves the page; a marker shows where it will land.
  let drag: { pageId: string; tab: HTMLElement; startX: number; moved: boolean; index: number } | null = null
  const marker = document.createElement('span')
  marker.className = 'ui-page-marker'

  const landing = (x: number, pageId: string) => {
    const others = [...bar.querySelectorAll<HTMLElement>('.ui-page-tab')].filter((tab) => tab.dataset.page !== pageId)
    let index = 0
    for (const tab of others) {
      const r = tab.getBoundingClientRect()
      if (x > r.left + r.width / 2) index++
    }
    return { index, before: others[index] ?? null }
  }

  bar.addEventListener('pointermove', (e) => {
    if (!drag) return
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < DRAG_START) return
    // Capture only once a drag starts, so clicks and double-clicks reach the tab itself.
    if (!drag.moved) bar.setPointerCapture(e.pointerId)
    drag.moved = true
    drag.tab.classList.add('is-dragging')
    const { index, before } = landing(e.clientX, drag.pageId)
    drag.index = index
    bar.insertBefore(marker, before)
  })
  const endDrag = () => {
    if (!drag) return
    const current = drag
    drag = null
    marker.remove()
    current.tab.classList.remove('is-dragging')
    if (!current.moved) return
    const from = documentStore.get().doc?.board.pages.findIndex((p) => p.id === current.pageId) ?? -1
    if (from !== current.index) editor.transact('Move page', (tx) => movePage(tx, current.pageId, current.index))
    // The click that may end a drag does not switch pages. It comes straight after the
    // pointer is released, if at all, so the guard is gone by the next task.
    const swallow = (e: Event) => e.stopPropagation()
    bar.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => bar.removeEventListener('click', swallow, { capture: true }), 0)
  }
  bar.addEventListener('pointerup', endDrag)
  bar.addEventListener('pointercancel', endDrag)

  let shape = ''
  let shownDoc: unknown = null
  const render = () => {
    const { doc, pageId } = documentStore.get()
    onVisibility(!!doc)
    add.hidden = !editable()
    if (!doc) {
      shape = ''
      bar.replaceChildren()
      return
    }
    // Switching pages only moves the highlight; the tabs stay, so a double-click lands on the same one.
    const next = JSON.stringify([doc.board.pages.map((p) => [p.id, p.title]), editable(), renaming])
    if (next === shape && doc === shownDoc) {
      for (const tab of bar.querySelectorAll<HTMLElement>('.ui-page-tab')) tab.setAttribute('aria-selected', String(tab.dataset.page === pageId))
      bar.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return
    }
    shape = next
    shownDoc = doc
    const canEdit = editable()
    const many = doc.board.pages.length > 1
    bar.replaceChildren(
      ...doc.board.pages.map((page) => {
        const tab = document.createElement('div')
        tab.className = 'ui-page-tab'
        tab.dataset.page = page.id
        tab.setAttribute('role', 'tab')
        tab.tabIndex = 0
        tab.setAttribute('aria-selected', String(page.id === pageId))
        if (page.id === renaming) {
          tab.classList.add('is-renaming')
          tab.append(renameField(page.id, page.title))
          return tab
        }
        const label = document.createElement('span')
        label.className = 'ui-page-label'
        label.textContent = page.title
        tab.append(label)
        if (canEdit) tab.title = t.viewer.pageTip
        tab.addEventListener('click', () => showPage(page.id))
        tab.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            showPage(page.id)
          } else if (e.key === 'F2') startRename(page.id)
        })
        if (!canEdit) return tab
        tab.addEventListener('dblclick', () => startRename(page.id))
        tab.addEventListener('pointerdown', (e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest('.ui-page-close')) return
          drag = { pageId: page.id, tab, startX: e.clientX, moved: false, index: 0 }
        })
        if (many) {
          const close = document.createElement('button')
          close.type = 'button'
          close.className = 'ui-page-close'
          close.setAttribute('aria-label', `${t.viewer.deletePage}: ${page.title}`)
          close.append(createElement(X, { 'aria-hidden': 'true' }))
          close.addEventListener('click', (e) => {
            e.stopPropagation()
            void remove(page.id)
          })
          tab.append(close)
        }
        return tab
      }),
    )
    bar.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  own(documentStore.subscribe(render))
  render()
  return root
}
