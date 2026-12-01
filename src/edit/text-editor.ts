import { TEXT_SIZES } from '../format/colors'
import type { Element } from '../format/types'
import { SECTION_TITLE_BAND } from '../geometry/bounds'
import { labelInsets } from '../geometry/shapes'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { editor, type Transaction } from '../model/editor'
import { arrowRoute } from '../render/elements'
import type { Scene } from '../render/scene'
import { runCommand } from '../ui/commands'
import { embedKind } from '../format/embed-kinds'
import { editFormula } from './formula'
import { deleteElements } from './ops'
import { editedMarkdown, guardRichInput, renderEditable } from './rich-text'
import { selection } from './selection'
import { tableCell } from './table-cell'

// Edits text in place: a box laid over the element. The text of notes, shapes,
// text boxes and table cells is edited as it is drawn, bold and lists and all
// (rich-text.ts), and stored as Markdown; titles and arrow labels are plain text.
// Enter adds a line in notes, shapes and text; elsewhere it commits. Escape, a
// click outside or ⌘/Ctrl+Enter commit as well.

type Field = 'text' | 'title' | 'label' | 'cell'
export type Cell = { row: string; col: string }

const fieldOf = (el: Element): Field | null => {
  switch (el.type) {
    case 'shape':
    case 'text':
      return 'text'
    case 'container':
    case 'link':
      return 'title'
    case 'arrow':
      return 'label'
    default:
      return null
  }
}

const fontSize = (size: unknown) => (typeof size === 'number' ? size : (TEXT_SIZES[size as keyof typeof TEXT_SIZES] ?? 16))

// `created` is the still-open transaction that made the element: the element and
// its first text become one undo step, and an empty new text box leaves no trace.
// `cell` picks a table cell; without it a table opens at its first cell.
export type TextEditor = { start(id: string, created?: Transaction, cell?: Cell): boolean; active(): string | null }

type Table = Extract<Element, { type: 'table' }>
const sortedIds = (map: Record<string, { at: number }>) =>
  Object.entries(map)
    .sort((a, b) => a[1].at - b[1].at)
    .map(([id]) => id)

// The cell after (or before) this one, row by row.
function stepCell(el: Table, cell: Cell, by: 1 | -1): Cell | null {
  const rows = sortedIds(el.rows)
  const cols = sortedIds(el.cols)
  const index = rows.indexOf(cell.row) * cols.length + cols.indexOf(cell.col) + by
  if (index < 0 || index >= rows.length * cols.length) return null
  return { row: rows[Math.floor(index / cols.length)], col: cols[index % cols.length] }
}

export function mountTextEditor(board: HTMLElement, scene: Scene): TextEditor {
  // `rich`: for text edited as it looks, the Markdown it opened with and what the box read back as then.
  let current: {
    id: string
    box: HTMLDivElement
    field: Field
    cell?: Cell
    created?: Transaction
    rich?: { source: string; opened: string }
    dispose: () => void
  } | null = null
  // Enter starts a new paragraph as <p> where the browser lets it choose.
  document.execCommand('defaultParagraphSeparator', false, 'p')

  const place = (el: Element, box: HTMLDivElement, cell?: Cell) => {
    const c = camera.get()
    if (el.type === 'table' && cell) {
      // A cell sits wherever the table's grid put it, so its drawn box is the guide.
      const node = scene.node(el.id)?.querySelector<HTMLElement>(`[data-row="${cell.row}"][data-col="${cell.col}"]`)
      const r = node?.getBoundingClientRect()
      const b = board.getBoundingClientRect()
      if (!r) return
      Object.assign(box.style, {
        left: `${r.left - b.left}px`,
        top: `${r.top - b.top}px`,
        width: `${r.width}px`,
        minHeight: `${r.height}px`,
        padding: `${7 * c.z}px ${10 * c.z}px`,
        fontSize: `${fontSize(el.size) * c.z}px`,
        textAlign: el.textAlign ?? 'left',
        fontWeight: node!.classList.contains('el-cell--head') ? '600' : '',
        background: 'var(--el-surface)',
        transform: '',
      })
      return
    }
    const z = c.z
    const doc = documentStore.get().doc!
    let x = 0
    let y = 0
    let w = 0
    let h = 0
    let size = 16
    const style: Partial<CSSStyleDeclaration> = {}
    if (el.type === 'arrow') {
      const route = arrowRoute(doc.board, el)
      const p = route?.label ?? { x: 0, y: 0 }
      size = 13
      w = Math.max(120, (el.label?.length ?? 0) * 8 + 24)
      h = 22
      x = p.x - w / 2
      y = p.y - h / 2
      style.textAlign = 'center'
    } else if (el.type === 'container') {
      size = 14
      x = el.x
      y = el.y - SECTION_TITLE_BAND
      w = el.w
      h = SECTION_TITLE_BAND - 4
      style.fontWeight = '600'
    } else if (el.type === 'link') {
      size = 14
      x = el.x + 62
      y = el.y + el.h / 2 - 12
      w = el.w - 76
      h = 24
      style.fontWeight = '600'
    } else if (el.type === 'shape') {
      const inset = labelInsets(el.kind, el.w, el.h)
      size = fontSize(el.size)
      x = el.x + inset.left
      y = el.y + inset.top
      w = el.w - inset.left - inset.right
      h = el.h - inset.top - inset.bottom
      style.textAlign = el.textAlign ?? (el.kind === 'note' ? 'left' : 'center')
      style.justifyContent = el.kind === 'note' ? 'flex-start' : 'center'
      if (el.kind === 'note') style.padding = `${4 * z}px ${2 * z}px`
      style.color = 'var(--on-fill)'
    } else if (el.type === 'text') {
      size = fontSize(el.size)
      x = el.x
      y = el.y
      w = el.wrap ?? Math.max(el.w, 160)
      h = Math.max(el.h, size * 1.4)
      style.textAlign = el.textAlign ?? 'left'
      style.justifyContent = 'flex-start'
      if (size >= 40) Object.assign(style, { fontWeight: '700', letterSpacing: '-0.02em', lineHeight: '1.15' })
    }
    Object.assign(box.style, {
      left: `${x * z + c.x}px`,
      top: `${y * z + c.y}px`,
      width: `${w * z}px`,
      minHeight: `${h * z}px`,
      fontSize: `${size * z}px`,
      transform: el.type !== 'arrow' && el.rotation ? `rotate(${el.rotation}deg)` : '',
      transformOrigin: el.type !== 'arrow' ? `${((el.x + el.w / 2 - x) / w) * 100}% ${((el.y + el.h / 2 - y) / h) * 100}%` : '',
      ...style,
    })
  }

  const commit = () => {
    if (!current) return
    const { id, box, field, cell, created, rich, dispose } = current
    current = null
    dispose()
    box.remove()
    scene.setEditing(null)
    const doc = documentStore.get().doc
    const el = doc?.board.elements[id]
    const pageId = documentStore.get().pageId
    if (!doc || !el || !pageId) {
      created?.cancel()
      return
    }
    // Read back exactly as it opened, the text keeps its own Markdown, however the box would write it.
    const read = rich ? editedMarkdown(box) : (box.innerText ?? '').replace(/\n$/, '')
    const text = rich && read === rich.opened ? rich.source : read
    if (field === 'cell' && el.type === 'table' && cell) {
      const before = el.rows[cell.row]?.cells[cell.col] ?? ''
      if (text === before && !created) return
      const tx = created ?? editor.begin('Edit cell')
      const rows = structuredClone(el.rows)
      if (rows[cell.row]) {
        if (text) rows[cell.row].cells[cell.col] = text
        else delete rows[cell.row].cells[cell.col]
      }
      tx.set(id, { rows, updatedAt: new Date().toISOString() })
      const size = scene.measure(id)
      if (size) tx.set(id, { h: size.h })
      tx.commit()
      return
    }
    const before = ((el as Record<string, unknown>)[field] as string | undefined) ?? ''
    if (el.type === 'text' && !text.trim()) {
      // An empty text box disappears, like in any drawing app.
      if (created) created.cancel()
      else editor.transact('Delete', (tx) => deleteElements(tx, [id], pageId))
      return
    }
    // A blank title keeps the old one; unchanged text is not an undo step.
    if ((field === 'title' && !text.trim()) || text === before) {
      created?.commit()
      return
    }
    const tx = created ?? editor.begin('Edit text')
    tx.set(id, { [field]: text || undefined, updatedAt: new Date().toISOString() })
    if (el.type === 'text') {
      // Keep the stored size in step with what is drawn, for search, culling and fit.
      const size = scene.measure(id)
      if (size) tx.set(id, size)
    }
    tx.commit()
  }

  const start = (id: string, created?: Transaction, cell?: Cell): boolean => {
    commit()
    const doc = documentStore.get().doc
    const el = doc?.board.elements[id]
    if (!doc || !el) return false
    if (el.type === 'html' && !created && embedKind(el) === 'latex') {
      // A formula has nothing to click inside: it opens for typing instead.
      selection.set([id])
      if (!doc.readOnly && !el.locked) void editFormula(id)
      return true
    }
    if (el.type === 'html' && !created) {
      // An embed becomes interactive until it is deselected, locked or not.
      selection.set([id])
      scene.node(id)?.classList.add('is-live')
      return true
    }
    if (doc.readOnly || el.locked) return false
    if (el.type === 'table') {
      cell ??= { row: sortedIds(el.rows)[0], col: sortedIds(el.cols)[0] }
      if (!el.rows[cell.row] || !el.cols[cell.col]) return false
      queueMicrotask(() => tableCell.set({ id, ...cell! }))
    }
    const field: Field | null = el.type === 'table' ? 'cell' : fieldOf(el)
    if (!field) {
      created?.commit()
      return false
    }
    selection.set([id])
    const box = document.createElement('div')
    box.className = `board-text-editor board-text-editor--${el.type}`
    box.spellcheck = false
    const source = el.type === 'table' && cell ? (el.rows[cell.row].cells[cell.col] ?? '') : (((el as Record<string, unknown>)[field] as string) ?? '')
    let rich: { source: string; opened: string } | undefined
    let unguard = () => {}
    if (field === 'text' || field === 'cell') {
      box.contentEditable = 'true'
      renderEditable(source, box)
      rich = { source, opened: editedMarkdown(box) }
      unguard = guardRichInput(box)
    } else {
      box.contentEditable = 'plaintext-only'
      if (box.contentEditable !== 'plaintext-only') box.contentEditable = 'true'
      box.innerText = source
    }
    place(el, box, cell)
    board.append(box)
    scene.setEditing(id)
    const multiline = field === 'text'
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return
      e.stopPropagation()
      // Tab walks through a table's cells.
      if (e.key === 'Tab' && el.type === 'table' && cell) {
        e.preventDefault()
        const next = stepCell(el, cell, e.shiftKey ? -1 : 1)
        commit()
        if (next) start(id, undefined, next)
        return
      }
      // ⌘B and ⌘I (Ctrl elsewhere) in text edited as it looks; underline has no Markdown, so ⌘U does nothing.
      const mod = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey
      if (rich && mod && (e.code === 'KeyB' || e.code === 'KeyI' || e.code === 'KeyU')) {
        e.preventDefault()
        if (e.code !== 'KeyU') document.execCommand(e.code === 'KeyB' ? 'bold' : 'italic')
        return
      }
      // Saving from inside the editor keeps what was typed.
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        commit()
        runCommand(e.shiftKey ? 'saveAs' : 'save')
        return
      }
      if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !multiline))) {
        e.preventDefault()
        commit()
      }
    }
    const reposition = () => {
      const live = documentStore.get().doc?.board.elements[id]
      if (live) place(live, box, cell)
    }
    const offCamera = camera.subscribe(reposition)
    box.addEventListener('keydown', onKey)
    box.addEventListener('blur', commit)
    box.addEventListener('pointerdown', (e) => e.stopPropagation())
    current = {
      id,
      box,
      field,
      cell,
      created,
      rich,
      dispose: () => {
        offCamera()
        unguard()
        box.removeEventListener('blur', commit)
      },
    }
    // Right here, in the press that asked for it: Safari on an iPad opens the keyboard
    // only then. Without scrolling, as the keyboard would push the fixed layout up.
    box.focus({ preventScroll: true })
    const range = document.createRange()
    range.selectNodeContents(box)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    return true
  }

  // The board calls preventDefault on pointerdown, so focus never leaves the editor by itself: commit on any press outside it.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (current && !current.box.contains(e.target as Node)) commit()
    },
    true,
  )

  // Leaving an embed's selection makes it inert again, so the board gets its clicks back.
  selection.subscribe(() => {
    for (const node of board.querySelectorAll('.el--html.is-live')) {
      const id = (node as HTMLElement).dataset.id
      if (id && !selection.has(id)) node.classList.remove('is-live')
    }
  })
  documentStore.subscribe(() => {
    if (current && !documentStore.get().doc?.board.elements[current.id]) commit()
  })

  return { start, active: () => current?.id ?? null }
}
