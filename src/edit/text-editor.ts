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
import { deleteElements } from './ops'
import { selection } from './selection'

// Edits text in place: a plain-text box laid over the element, showing the raw
// Markdown. Enter adds a line in notes, shapes and text; elsewhere it commits.
// Escape, a click outside or ⌘/Ctrl+Enter commit as well.

type Field = 'text' | 'title' | 'label'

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
export type TextEditor = { start(id: string, created?: Transaction): boolean; active(): string | null }

export function mountTextEditor(board: HTMLElement, scene: Scene): TextEditor {
  let current: { id: string; box: HTMLDivElement; field: Field; created?: Transaction; dispose: () => void } | null = null

  const place = (el: Element, box: HTMLDivElement) => {
    const c = camera.get()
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
    const { id, box, field, created, dispose } = current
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
    const text = (box.innerText ?? '').replace(/\n$/, '')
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

  const start = (id: string, created?: Transaction): boolean => {
    commit()
    const doc = documentStore.get().doc
    const el = doc?.board.elements[id]
    if (!doc || !el) return false
    if (el.type === 'html' && !created) {
      // An embed becomes interactive until it is deselected, locked or not.
      selection.set([id])
      scene.node(id)?.classList.add('is-live')
      return true
    }
    if (doc.readOnly || el.locked) return false
    const field = fieldOf(el)
    if (!field) return false
    selection.set([id])
    const box = document.createElement('div')
    box.className = `board-text-editor board-text-editor--${el.type}`
    box.contentEditable = 'plaintext-only'
    if (box.contentEditable !== 'plaintext-only') box.contentEditable = 'true'
    box.spellcheck = false
    box.innerText = (el as Record<string, unknown>)[field] as string ?? ''
    place(el, box)
    board.append(box)
    scene.setEditing(id)
    const multiline = field === 'text'
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return
      e.stopPropagation()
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
      if (live) place(live, box)
    }
    const offCamera = camera.subscribe(reposition)
    box.addEventListener('keydown', onKey)
    box.addEventListener('blur', commit)
    box.addEventListener('pointerdown', (e) => e.stopPropagation())
    current = {
      id,
      box,
      field,
      created,
      dispose: () => {
        offCamera()
        box.removeEventListener('blur', commit)
      },
    }
    box.focus()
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
