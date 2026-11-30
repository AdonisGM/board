import { camera } from '../model/camera'
import { tools } from '../model/tools'
import { documentStore, elementBounds } from '../model/document'
import { editor } from '../model/editor'
import { registerCommand } from '../ui/commands'
import { union, type Point } from '../geometry/bounds'
import {
  copyFragment,
  deleteElements,
  fragmentBounds,
  group,
  isFragment,
  pageOrder,
  pasteFragment,
  reorder,
  reparent,
  setLocked,
  snap,
  ungroup,
  type Fragment,
  type OrderMove,
} from './ops'
import { canEdit, nudge, toWorld } from './select-tool'
import { selection } from './selection'
import { insertImages, insertText, isImage } from './insert'
import type { TextEditor } from './text-editor'
import { boardFragmentIn, clipboardContent, writeClipboard } from './clipboard'

const PASTE_OFFSET = 24
let clipboard: Fragment | null = null
// Pasting the same content again steps a little further each time, so copies never stack.
let lastPaste: { key: string; count: number } | null = null

// A paste goes where the pointer is on the board, centred on it. Right after a
// copy with the pointer not moved, though, the copy lands just beside its
// original, the way ⌘C ⌘V has always worked; and with the pointer elsewhere
// (over a panel, out of the window) it falls back to that as well.
let pointer: { x: number; y: number; onBoard: boolean } | null = null
let copiedAt: { x: number; y: number } | null = null
const STILL = 4

function pointerTarget(): Point | null {
  if (!pointer?.onBoard) return null
  if (copiedAt && Math.hypot(pointer.x - copiedAt.x, pointer.y - copiedAt.y) < STILL) return null
  return toWorld(pointer.x, pointer.y)
}

const current = () => {
  const { doc, pageId } = documentStore.get()
  return doc && pageId ? { board: doc.board, pageId } : null
}

const editable = () => {
  const ids = selection.ids()
  const c = current()
  if (!c || !canEdit() || !ids.length) return null
  return { ...c, ids }
}

// Typing means a focused field. Safari sends clipboard events to a field that still
// holds a text selection after losing focus, and those belong to the board.
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || !(target.isContentEditable || target.closest('input, textarea, select'))) return false
  const focused = document.activeElement
  if (!focused || focused === document.body || focused === document.documentElement) return false
  return target === focused || target.contains(focused) || focused.contains(target)
}

// Pastes a fragment centred on `at`; without it, just below and right of where it
// was copied when that spot is in view, otherwise in the middle of the screen.
function paste(fragment: Fragment, at: Point | null = null): void {
  const c = current()
  if (!c || !canEdit()) return
  const key = JSON.stringify(fragment.elements)
  const count = lastPaste?.key === key ? lastPaste.count + 1 : 1
  lastPaste = { key, count }
  const box = fragmentBounds(c.board, fragment)
  let dx = PASTE_OFFSET * count
  let dy = PASTE_OFFSET * count
  if (at && box) {
    dx = Math.round(at.x - (box.x + box.w / 2))
    dy = Math.round(at.y - (box.y + box.h / 2))
  } else if (box) {
    const cam = camera.get()
    const { w, h } = camera.viewport()
    const view = { x: -cam.x / cam.z, y: -cam.y / cam.z, w: w / cam.z, h: h / cam.z }
    const visible = box.x < view.x + view.w && box.y < view.y + view.h && box.x + box.w > view.x && box.y + box.h > view.y
    if (!visible) {
      dx = snap(view.x + view.w / 2 - box.w / 2) - box.x + PASTE_OFFSET * (count - 1)
      dy = snap(view.y + view.h / 2 - box.h / 2) - box.y + PASTE_OFFSET * (count - 1)
    }
  }
  // Never land exactly on an earlier copy, even after copying the same thing again.
  const first = fragment.elements.find((el) => el.type !== 'arrow')
  const order = pageOrder(c.board, c.pageId)
  const taken = (x: number, y: number) => order.some((id) => c.board.elements[id]?.type !== 'arrow' && c.board.elements[id]?.x === x && c.board.elements[id]?.y === y)
  for (let i = 0; first && 'x' in first && first.x !== undefined && i < 50 && taken(first.x + dx, first.y + dy); i++) {
    dx += PASTE_OFFSET
    dy += PASTE_OFFSET
  }
  let added: string[] = []
  editor.transact('Paste', (tx) => {
    added = pasteFragment(tx, fragment, c.pageId, dx, dy)
    // Pasted elements join whatever section they land in.
    reparent(tx, added.filter((id) => { const el = tx.element(id); return el && el.type !== 'sticker' && !(el.parent && added.includes(el.parent)) }), c.pageId)
  })
  // Select the pasted top-level elements; their contents and stickers come along when moved.
  selection.set(
    added.filter((id) => {
      const el = c.board.elements[id]
      if (!el) return false
      if (el.type === 'sticker' && el.on && added.includes(el.on)) return false
      return !el.parent || !added.includes(el.parent)
    }),
  )
}

// A copy goes out as the words and as HTML carrying the elements (clipboard.ts).
function put(data: DataTransfer | null, fragment: Fragment): void {
  const { text, html } = clipboardContent(fragment)
  data?.setData('text/plain', text)
  data?.setData('text/html', html)
}

// Worth handing to the BPMN importer, which makes sure.
const looksLikeBpmn = (text: string) => text.trimStart().startsWith('<') && text.includes('http://www.omg.org/spec/BPMN/20100524/MODEL')

// Elements copied in the Claude whiteboard travel inside the clipboard's HTML.
async function whiteboardFragment(html: string): Promise<Fragment | null> {
  if (!html.includes('data-appifact-object')) return null
  const { claudeClipboard } = await import('../format/import/claude')
  const clip = claudeClipboard(html)
  return clip ? foreignFragment(clip) : null
}

// Reads the system clipboard (Edit › Paste and right-click › Paste, which have no
// paste event) and pastes it centred on `at`, or as a paste with the pointer away.
async function pasteFromClipboard(at: Point | null): Promise<void> {
  let fragment = clipboard
  let text = ''
  try {
    // Images first: a copied screenshot has no text.
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'))
      if (type) {
        const blob = await item.getType(type)
        await insertImages([new File([blob], '', { type })], at ?? undefined)
        return
      }
      // Then elements copied in a board or in the Claude whiteboard, which leave only their words as plain text.
      if (item.types.includes('text/html')) {
        const html = await (await item.getType('text/html')).text()
        const copied = boardFragmentIn(html) ?? (await whiteboardFragment(html))
        if (copied) return paste(copied, at)
      }
    }
    text = await navigator.clipboard.readText()
    const diagram = looksLikeBpmn(text) ? await foreignFragment(text) : null
    if (diagram) return paste(diagram, at)
    const parsed = JSON.parse(text || 'null')
    if (isFragment(parsed)) fragment = parsed
    else fragment = null
  } catch {
    // Reading the clipboard can be refused; the copy made in this tab still works.
  }
  if (fragment) paste(structuredClone(fragment), at)
  else if (text) insertText(text, at ?? undefined)
}

// Right-click › Paste: right where the menu was opened.
export function pasteAt(at: Point): void {
  void pasteFromClipboard(at)
}

// Another app's clipboard content as a fragment, through the same importer and loader as a file.
// Text is XML (a BPMN diagram); anything else is parsed JSON.
async function foreignFragment(value: unknown): Promise<Fragment | null> {
  const [{ importForeign, importForeignXml }, { loadBoard }] = await Promise.all([import('../format/import'), import('../format/validate')])
  const imported = typeof value === 'string' ? importForeignXml(value, 'Pasted') : importForeign(value, 'Pasted')
  if (!imported) return null
  const result = loadBoard(imported.board)
  if (!result.ok) return null
  const board = result.board
  // A BPMN file's other pages are other diagrams (a subprocess's inside), drawn on the same ground: only the first comes.
  const pages = imported.source === 'bpmn' ? board.pages.slice(0, 1) : board.pages
  const elements = pages.flatMap((p) => p.order.map((id) => board.elements[id]))
  return elements.length ? { format: 'board-fragment', version: 1, elements, assets: board.assets } : null
}

function copy(): Fragment | null {
  const c = current()
  if (!c || !selection.get().size) return null
  clipboard = copyFragment(c.board, selection.ids(), documentStore.get().doc?.files)
  lastPaste = null
  copiedAt = pointer ? { x: pointer.x, y: pointer.y } : null
  return clipboard
}

export function registerEditCommands(text: TextEditor): void {
  registerCommand('undo', () => {
    if (canEdit()) editor.undo()
  })
  registerCommand('redo', () => {
    if (canEdit()) editor.redo()
  })
  registerCommand('delete', () => {
    const e = editable()
    if (!e) return
    const ids = e.ids.filter((id) => !e.board.elements[id]?.locked)
    if (ids.length) editor.transact('Delete', (tx) => deleteElements(tx, ids, e.pageId))
  })
  registerCommand('selectAll', () => {
    const c = current()
    // Select All also reaches locked elements, which is the way back to unlocking them.
    if (c) selection.set(pageOrder(c.board, c.pageId))
  })
  // Duplicate leaves the clipboard alone.
  registerCommand('duplicate', () => {
    const c = current()
    const fragment = c && selection.get().size ? copyFragment(c.board, selection.ids(), documentStore.get().doc?.files) : null
    if (fragment) paste(fragment)
  })
  registerCommand('copy', () => {
    const fragment = copy()
    if (fragment) void writeClipboard(fragment).catch(() => {})
  })
  registerCommand('cut', () => {
    const e = editable()
    const fragment = copy()
    if (!e || !fragment) return
    void writeClipboard(fragment).catch(() => {})
    editor.transact('Cut', (tx) => deleteElements(tx, e.ids, e.pageId))
  })
  // Edit › Paste: the pointer is on the menu, so this lands like a paste with the pointer away.
  registerCommand('paste', () => void pasteFromClipboard(pointerTarget()))
  window.addEventListener(
    'pointermove',
    (e) => {
      const target = e.target as Element | null
      pointer = { x: e.clientX, y: e.clientY, onBoard: !!target?.closest?.('.board') && !target.closest('.ui, dialog') }
    },
    { capture: true, passive: true },
  )
  // Back from another window, the pointer has not pointed anywhere here yet.
  window.addEventListener('blur', () => {
    if (pointer) pointer.onBoard = false
  })
  registerCommand('group', () => {
    const e = editable()
    if (e && e.ids.length > 1) editor.transact('Group', (tx) => group(tx, e.ids))
  })
  registerCommand('ungroup', () => {
    const e = editable()
    if (e) editor.transact('Ungroup', (tx) => ungroup(tx, e.ids))
  })
  registerCommand('lock', () => {
    const e = editable()
    if (!e) return
    const lock = !e.ids.every((id) => e.board.elements[id]?.locked)
    editor.transact(lock ? 'Lock' : 'Unlock', (tx) => setLocked(tx, e.ids, lock))
  })
  const order = (move: OrderMove) => () => {
    const e = editable()
    if (e) editor.transact('Reorder', (tx) => reorder(tx, e.ids, e.pageId, move))
  }
  registerCommand('bringToFront', order('front'))
  registerCommand('bringForward', order('forward'))
  registerCommand('sendBackward', order('backward'))
  registerCommand('sendToBack', order('back'))
  registerCommand('zoomSelection', () => {
    const c = current()
    if (!c || !selection.get().size) return
    const box = union(selection.ids().flatMap((id) => (c.board.elements[id] ? (elementBounds(c.board, c.board.elements[id]) ?? []) : [])))
    if (box) camera.fit(box, 120)
  })

  // The system clipboard carries fragments between tabs; ⌘C, ⌘X and ⌘V use the native events.
  document.addEventListener('copy', (e) => {
    if (isTyping(e.target) || !selection.get().size) return
    const fragment = copy()
    if (!fragment) return
    e.preventDefault()
    put(e.clipboardData, fragment)
  })
  document.addEventListener('cut', (e) => {
    const ed = editable()
    if (isTyping(e.target) || !ed) return
    const fragment = copy()
    if (!fragment) return
    e.preventDefault()
    put(e.clipboardData, fragment)
    editor.transact('Cut', (tx) => deleteElements(tx, ed.ids, ed.pageId))
  })
  document.addEventListener('paste', (e) => {
    if (isTyping(e.target) || !canEdit()) return
    const at = pointerTarget()
    const files = [...(e.clipboardData?.files ?? [])].filter(isImage)
    if (files.length) {
      e.preventDefault()
      void insertImages(files, at ?? undefined)
      return
    }
    // Elements copied in a board (in this tab or another), whole.
    const html = e.clipboardData?.getData('text/html') ?? ''
    const own = boardFragmentIn(html)
    if (own) {
      e.preventDefault()
      paste(own, at)
      return
    }
    // Elements from the Claude whiteboard; their words are on the clipboard too, as plain text.
    if (html.includes('data-appifact-object')) {
      e.preventDefault()
      const textOnly = e.clipboardData?.getData('text/plain') ?? ''
      void whiteboardFragment(html).then((fragment) => (fragment ? paste(fragment, at) : textOnly.trim() && insertText(textOnly, at ?? undefined)))
      return
    }
    const textData = e.clipboardData?.getData('text/plain') ?? ''
    try {
      const parsed = JSON.parse(textData)
      if (isFragment(parsed)) {
        e.preventDefault()
        paste(parsed, at)
        return
      }
      // Shapes copied in Excalidraw arrive as its own JSON.
      if (parsed && typeof parsed === 'object' && String((parsed as { type?: unknown }).type).startsWith('excalidraw')) {
        e.preventDefault()
        void foreignFragment(parsed).then((fragment) => fragment && paste(fragment, at))
        return
      }
    } catch {
      // Not a fragment: plain text below.
    }
    // A BPMN diagram's XML, copied from a file.
    if (looksLikeBpmn(textData)) {
      e.preventDefault()
      void foreignFragment(textData).then((fragment) => (fragment ? paste(fragment, at) : insertText(textData, at ?? undefined)))
      return
    }
    if (textData.trim()) {
      e.preventDefault()
      insertText(textData, at ?? undefined)
    } else if (clipboard) {
      e.preventDefault()
      paste(structuredClone(clipboard), at)
    }
  })

  window.addEventListener('keydown', (e) => {
    if (isTyping(e.target) || e.isComposing || document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey) return
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    if (arrows[e.key] && selection.get().size) {
      e.preventDefault()
      nudge(arrows[e.key][0], arrows[e.key][1], e.shiftKey)
    } else if (e.key === 'Escape' && tools.get() !== 'toolSelect' && tools.get() !== 'toolHand') {
      // Escape puts a drawing tool down, as in other drawing apps.
      tools.set('toolSelect')
    } else if (e.key === 'Escape' && selection.get().size && !text.active()) {
      selection.clear()
    } else if (e.key === 'Enter' && selection.get().size === 1) {
      if (text.start(selection.ids()[0])) e.preventDefault()
    }
  })
}
