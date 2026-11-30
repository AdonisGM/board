import { Check, ChevronDown, createElement, Files, GripVertical, Pencil, Plus, X, type IconNode } from 'lucide'
import { addPage, deletePage, movePage, renamePage } from '../edit/pages'
import type { Page } from '../format/types'
import { documentStore, showPage } from '../model/document'
import { editor } from '../model/editor'
import { ask } from './confirm'
import { t } from './i18n'
import { own } from './scope'

// The page on screen, in its own panel beside the board's title. Its button opens
// the list of the board's pages, in file order: pick one to go there. On an
// editable board the list also adds a page, renames one (the pencil or F2),
// deletes one (× or Delete) and moves one (drag it, by its grip with a finger, or
// Alt+↑/↓). Every edit is one undo step. The label follows the page on screen
// however it was reached: a link, a search result, undo, a restored draft.

const DRAG_START = 4

type Drag = { pageId: string; row: HTMLElement; startY: number; moved: boolean; index: number }

export function createPageSwitcher(onVisibility: (visible: boolean) => void, onOpen: (open: boolean) => void): HTMLElement {
  const root = document.createElement('div')
  root.className = 'ui-page-switcher'

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'ui-page-current'
  button.setAttribute('aria-haspopup', 'menu')
  button.setAttribute('aria-expanded', 'false')
  const text = document.createElement('span')
  text.className = 'ui-page-current-text'
  button.append(createElement(Files, { 'aria-hidden': 'true' }), text, createElement(ChevronDown, { 'aria-hidden': 'true', class: 'ui-page-chevron' }))
  root.append(button)

  let menu: HTMLElement | null = null
  let renaming: string | null = null
  let finishRename: ((keep: boolean) => void) | null = null
  let drag: Drag | null = null
  const marker = document.createElement('div')
  marker.className = 'ui-page-drop'

  const editable = () => {
    const doc = documentStore.get().doc
    return !!doc && !doc.readOnly
  }
  const rowOf = (pageId: string | null | undefined) => (pageId ? menu?.querySelector<HTMLElement>(`.ui-page-row[data-page="${CSS.escape(pageId)}"]`) : null)
  const focusRow = (pageId: string | null | undefined) => {
    const row = rowOf(pageId)
    row?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
  }

  // --- Opening and closing -------------------------------------------------------

  const onOutside = (e: Event) => {
    if (!root.contains(e.target as Node)) close()
  }
  const onBlur = () => close()

  const open = (byKeyboard: boolean) => {
    if (menu || !documentStore.get().doc) return
    menu = document.createElement('div')
    menu.className = 'ui-menu ui-menu--checks ui-page-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-label', t.viewer.pages)
    menu.tabIndex = -1
    menu.addEventListener('keydown', onMenuKey)
    menu.addEventListener('pointermove', onDragMove)
    menu.addEventListener('pointerup', endDrag)
    menu.addEventListener('pointercancel', endDrag)
    root.append(menu)
    button.setAttribute('aria-expanded', 'true')
    onOpen(true)
    fill()
    const current = rowOf(documentStore.get().pageId)
    current?.scrollIntoView({ block: 'nearest' })
    if (byKeyboard) current?.focus({ preventScroll: true })
    else menu.focus({ preventScroll: true })
    document.addEventListener('pointerdown', onOutside, true)
    document.addEventListener('wheel', onOutside, true)
    window.addEventListener('blur', onBlur)
  }

  function close(focusButton = false) {
    if (!menu) return
    // A name being typed is kept, as it is when the field loses focus.
    finishRename?.(true)
    const el = menu
    menu = null
    drag = null
    el.remove()
    button.setAttribute('aria-expanded', 'false')
    onOpen(false)
    document.removeEventListener('pointerdown', onOutside, true)
    document.removeEventListener('wheel', onOutside, true)
    window.removeEventListener('blur', onBlur)
    if (focusButton) button.focus()
  }
  own(() => close())

  // A click from the keyboard (Enter or Space) has no detail; the list then opens with the current page focused.
  button.addEventListener('click', (e) => (menu ? close() : open(e.detail === 0)))
  button.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (menu) focusRow(documentStore.get().pageId)
    else open(true)
  })

  const pick = (pageId: string, byKeyboard: boolean) => {
    close(byKeyboard)
    showPage(pageId)
  }

  // --- Page edits ----------------------------------------------------------------

  const addNew = () => {
    const doc = documentStore.get().doc
    if (!doc || !editable()) return
    const taken = new Set(doc.board.pages.map((p) => p.title))
    let n = doc.board.pages.length + 1
    while (taken.has(t.viewer.newPage(n))) n++
    let id = ''
    editor.transact('Add page', (tx) => (id = addPage(tx, t.viewer.newPage(n))))
    showPage(id)
    startRename(id)
  }

  const startRename = (pageId: string) => {
    if (!editable() || !menu) return
    finishRename?.(true)
    renaming = pageId
    fill()
  }

  const remove = async (pageId: string) => {
    const doc = documentStore.get().doc
    const page = doc?.board.pages.find((p) => p.id === pageId)
    if (!doc || !page || !editable() || doc.board.pages.length <= 1) return
    if (page.order.length) {
      close()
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
    fill()
    focusRow(documentStore.get().pageId)
  }

  const move = (pageId: string, by: number) => {
    const pages = documentStore.get().doc?.board.pages ?? []
    const from = pages.findIndex((p) => p.id === pageId)
    const to = from + by
    if (from < 0 || to < 0 || to >= pages.length) return
    editor.transact('Move page', (tx) => movePage(tx, pageId, to))
    fill()
    focusRow(pageId)
  }

  // --- Keys ----------------------------------------------------------------------

  function onMenuKey(e: KeyboardEvent) {
    // The name field keeps its own keys.
    if (!menu || renaming) return
    const items = [...menu.querySelectorAll<HTMLElement>('.ui-page-row, .ui-page-add-item')]
    const active = document.activeElement as HTMLElement | null
    const i = active ? items.indexOf(active) : -1
    const pageId = active?.classList.contains('ui-page-row') ? active.dataset.page : undefined
    const canEdit = editable()
    if (e.altKey && pageId && canEdit && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) move(pageId, e.key === 'ArrowUp' ? -1 : 1)
    else if (e.key === 'ArrowDown') items[(i + 1) % items.length]?.focus()
    else if (e.key === 'ArrowUp') items[i <= 0 ? items.length - 1 : i - 1]?.focus()
    else if (e.key === 'Home') items[0]?.focus()
    else if (e.key === 'End') items[items.length - 1]?.focus()
    else if (e.key === 'Enter' || e.key === ' ') {
      if (pageId) pick(pageId, true)
      else if (active?.classList.contains('ui-page-add-item')) addNew()
    } else if (e.key === 'Escape' || e.key === 'Tab') close(true)
    else if (e.key === 'F2' && pageId && canEdit) startRename(pageId)
    else if ((e.key === 'Delete' || e.key === 'Backspace') && pageId && canEdit) void remove(pageId)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  // --- Dragging a page to a new place ----------------------------------------------

  // Where a page dragged to `y` lands among the others, and the row the marker goes before.
  const landing = (y: number, pageId: string) => {
    const others = [...menu!.querySelectorAll<HTMLElement>('.ui-page-row')].filter((row) => row.dataset.page !== pageId)
    let index = 0
    for (const row of others) {
      const r = row.getBoundingClientRect()
      if (y > r.top + r.height / 2) index++
    }
    return { index, before: others[index] ?? menu!.querySelector('.ui-page-sep') }
  }

  function onDragMove(e: PointerEvent) {
    if (!drag || !menu) return
    if (!drag.moved && Math.abs(e.clientY - drag.startY) < DRAG_START) return
    // Captured only once a drag starts, so a click still reaches the row. A finger
    // is held by the grip it went down on already.
    if (!drag.moved && e.pointerType !== 'touch') menu.setPointerCapture(e.pointerId)
    drag.moved = true
    drag.row.classList.add('is-dragging')
    const { index, before } = landing(e.clientY, drag.pageId)
    drag.index = index
    menu.insertBefore(marker, before)
  }

  function endDrag() {
    if (!drag || !menu) return
    const current = drag
    drag = null
    marker.remove()
    current.row.classList.remove('is-dragging')
    if (!current.moved) return
    const from = documentStore.get().doc?.board.pages.findIndex((p) => p.id === current.pageId) ?? -1
    if (from !== current.index) editor.transact('Move page', (tx) => movePage(tx, current.pageId, current.index))
    fill()
    // The click that may end a drag does not pick the page. It comes straight after
    // the pointer is released, if at all, so the guard is gone by the next task.
    const el = menu
    const swallow = (e: Event) => e.stopPropagation()
    el.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => el.removeEventListener('click', swallow, { capture: true }), 0)
  }

  // --- The list ------------------------------------------------------------------

  const action = (icon: IconNode, kind: string, label: string, run: () => void) => {
    const el = document.createElement('button')
    el.type = 'button'
    el.className = 'ui-page-action'
    el.dataset.action = kind
    el.tabIndex = -1
    el.setAttribute('aria-label', label)
    el.append(createElement(icon, { 'aria-hidden': 'true' }))
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      run()
    })
    return el
  }

  const renameField = (pageId: string, title: string) => {
    const input = document.createElement('input')
    input.className = 'ui-page-input'
    input.value = title
    input.maxLength = 200
    input.spellcheck = false
    input.setAttribute('aria-label', t.viewer.renamePage)
    let done = false
    const finish = (keep: boolean, refocus: boolean) => {
      if (done) return
      done = true
      renaming = null
      finishRename = null
      const next = input.value.trim()
      if (keep && next && next !== title) editor.transact('Rename page', (tx) => renamePage(tx, pageId, next))
      fill()
      if (refocus) focusRow(pageId)
    }
    finishRename = (keep) => finish(keep, false)
    input.addEventListener('keydown', (e) => {
      // Enter and Escape belong to the input method while a word is being composed.
      if (e.isComposing) return
      e.stopPropagation()
      if (e.key === 'Enter') {
        e.preventDefault()
        finish(true, true)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        finish(false, true)
      }
    })
    input.addEventListener('blur', () => finish(true, false))
    // A click in the field places the caret; it does not pick the page.
    input.addEventListener('click', (e) => e.stopPropagation())
    requestAnimationFrame(() => {
      input.focus()
      input.select()
    })
    return input
  }

  const row = (page: Page, current: boolean, canEdit: boolean, many: boolean) => {
    const el = document.createElement('div')
    el.className = 'ui-menu-item ui-page-row'
    el.dataset.page = page.id
    el.tabIndex = -1
    el.setAttribute('role', 'menuitemradio')
    el.setAttribute('aria-checked', String(current))
    const check = document.createElement('span')
    check.className = 'ui-menu-check'
    if (current) check.append(createElement(Check, { 'aria-hidden': 'true' }))
    el.append(check)
    if (page.id === renaming) {
      el.classList.add('is-renaming')
      el.append(renameField(page.id, page.title))
      return el
    }
    const label = document.createElement('span')
    label.className = 'ui-menu-label'
    label.textContent = page.title
    el.append(label)
    el.addEventListener('pointermove', (e) => {
      if (!drag?.moved && e.pointerType !== 'touch' && document.activeElement !== el) el.focus({ preventScroll: true })
    })
    el.addEventListener('click', () => pick(page.id, false))
    if (!canEdit) return el

    const actions = document.createElement('span')
    actions.className = 'ui-page-actions'
    actions.append(action(Pencil, 'rename', `${t.viewer.renamePage}: ${page.title}`, () => startRename(page.id)))
    if (many) actions.append(action(X, 'delete', `${t.viewer.deletePage}: ${page.title}`, () => void remove(page.id)))
    const grip = document.createElement('span')
    grip.className = 'ui-page-grip'
    grip.title = t.viewer.pageTip
    grip.setAttribute('aria-hidden', 'true')
    grip.append(createElement(GripVertical, { 'aria-hidden': 'true' }))
    actions.append(grip)
    el.append(actions)

    // A mouse or pen drags the whole row; a finger, which also scrolls the list, only by the grip.
    el.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement
      if (e.button !== 0 || target.closest('.ui-page-action')) return
      if (e.pointerType === 'touch' && !target.closest('.ui-page-grip')) return
      drag = { pageId: page.id, row: el, startY: e.clientY, moved: false, index: 0 }
    })
    return el
  }

  function fill() {
    if (!menu || drag?.moved) return
    const { doc, pageId } = documentStore.get()
    if (!doc) return
    const canEdit = editable()
    const many = doc.board.pages.length > 1
    const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.ui-page-row')?.dataset.page
    const children: HTMLElement[] = doc.board.pages.map((page) => row(page, page.id === pageId, canEdit, many))
    if (canEdit) {
      const sep = document.createElement('div')
      sep.className = 'ui-menu-sep ui-page-sep'
      sep.setAttribute('role', 'separator')
      const add = document.createElement('button')
      add.type = 'button'
      add.className = 'ui-menu-item ui-page-add-item'
      add.tabIndex = -1
      add.setAttribute('role', 'menuitem')
      const icon = document.createElement('span')
      icon.className = 'ui-menu-check'
      icon.append(createElement(Plus, { 'aria-hidden': 'true' }))
      const label = document.createElement('span')
      label.className = 'ui-menu-label'
      label.textContent = t.viewer.addPage
      add.append(icon, label)
      add.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'touch' && document.activeElement !== add) add.focus({ preventScroll: true })
      })
      add.addEventListener('click', addNew)
      children.push(sep, add)
    }
    menu.replaceChildren(...children)
    if (focused && !renaming) rowOf(focused)?.focus({ preventScroll: true })
  }

  // --- The label -----------------------------------------------------------------

  let shownDoc: unknown = null
  const render = () => {
    const { doc, pageId } = documentStore.get()
    onVisibility(!!doc)
    if (doc !== shownDoc) close()
    shownDoc = doc
    if (!doc) return
    const page = doc.board.pages.find((p) => p.id === pageId) ?? doc.board.pages[0]
    text.textContent = page.title
    button.setAttribute('aria-label', `${t.viewer.pages}: ${page.title}`)
    if (menu && !renaming) fill()
  }
  own(documentStore.subscribe(render))
  render()
  return root
}
