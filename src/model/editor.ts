import type { Asset, Board, Comment, Element, Meta, Page } from '../format/types'
import { boardChanged } from './arrow-slots'

// Every change to a board goes through a transaction. A transaction remembers
// the state of everything it touches before the first change and after the
// last, so undo and redo simply put those snapshots back. Unknown fields on
// elements survive because snapshots are deep copies of whole objects.

type Snapshot = {
  elements: Map<string, Element | null>
  orders: Map<string, string[]>
  comments: Map<string, Comment | null>
  assets: Map<string, Asset | null>
  meta: Meta | null
  // The whole page list, kept when pages are added, removed, renamed or reordered.
  pages: Page[] | null
}

export type Change = {
  // Elements whose data changed, appeared or disappeared.
  ids: Set<string>
  // Pages whose order changed.
  pages: Set<string>
  // True when the change came from undo or redo.
  replay: boolean
  // True when the board itself changed, as opposed to only the undo history.
  content: boolean
  // True when pages were added, removed, renamed or reordered.
  pageList?: boolean
}

// `id` names the state the board is in after this step, so a save can tell whether undo or redo came back to it.
type Entry = { id: number; label: string; pageId: string | null; before: Snapshot; after: Snapshot; merge?: string; at: number }

const clone = <T>(v: T): T => structuredClone(v)
const emptySnapshot = (): Snapshot => ({ elements: new Map(), orders: new Map(), comments: new Map(), assets: new Map(), meta: null, pages: null })
let nextState = 1

export class Transaction {
  private readonly before = emptySnapshot()
  readonly ids = new Set<string>()
  readonly pages = new Set<string>()
  private done = false

  // A live transaction (a drag) tells listeners about every step; a batched one only once, at commit.
  constructor(
    private readonly editor: Editor,
    readonly board: Board,
    readonly label: string,
    readonly pageId: string | null,
    readonly merge?: string,
    readonly live = true,
  ) {}

  private touchElement(id: string) {
    if (!this.before.elements.has(id)) this.before.elements.set(id, this.board.elements[id] ? clone(this.board.elements[id]) : null)
    this.ids.add(id)
  }

  private touchPage(pageId: string) {
    const page = this.board.pages.find((p) => p.id === pageId)
    if (!page) throw new Error(`unknown page ${pageId}`)
    if (!this.before.orders.has(pageId)) this.before.orders.set(pageId, [...page.order])
    this.pages.add(pageId)
    return page
  }

  element(id: string): Element | undefined {
    return this.board.elements[id]
  }

  // Patches fields in place; a value of undefined removes the field.
  set(id: string, patch: Record<string, unknown>): void {
    const el = this.board.elements[id] as Record<string, unknown> | undefined
    if (!el) return
    this.touchElement(id)
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete el[key]
      else el[key] = value
    }
    this.editor.emitLive(this)
  }

  add(pageId: string, el: Element, index?: number): void {
    if (this.board.elements[el.id]) throw new Error(`id ${el.id} already exists`)
    this.touchElement(el.id)
    const page = this.touchPage(pageId)
    this.board.elements[el.id] = el
    page.order.splice(index ?? page.order.length, 0, el.id)
    this.editor.emitLive(this)
  }

  remove(id: string): void {
    if (!this.board.elements[id]) return
    this.touchElement(id)
    for (const page of this.board.pages) {
      if (!page.order.includes(id)) continue
      this.touchPage(page.id)
      page.order.splice(page.order.indexOf(id), 1)
    }
    delete this.board.elements[id]
    this.editor.emitLive(this)
  }

  setOrder(pageId: string, order: string[]): void {
    const page = this.touchPage(pageId)
    page.order.splice(0, page.order.length, ...order)
    this.editor.emitLive(this)
  }

  // Changes the page list in place: add, remove, rename or reorder pages.
  editPages(fn: (pages: Page[]) => void): void {
    if (!this.before.pages) this.before.pages = clone(this.board.pages)
    fn(this.board.pages)
    this.editor.emitLive(this)
  }

  setMeta(patch: Partial<Meta>): void {
    if (!this.before.meta) this.before.meta = clone(this.board.meta)
    Object.assign(this.board.meta, patch)
    this.editor.emitLive(this)
  }

  setComment(id: string, comment: Comment | null): void {
    if (!this.before.comments.has(id)) this.before.comments.set(id, this.board.comments[id] ? clone(this.board.comments[id]) : null)
    if (comment) this.board.comments[id] = comment
    else delete this.board.comments[id]
  }

  setAsset(id: string, asset: Asset | null): void {
    if (!this.before.assets.has(id)) this.before.assets.set(id, this.board.assets[id] ? clone(this.board.assets[id]) : null)
    if (asset) this.board.assets[id] = asset
    else delete this.board.assets[id]
  }

  get changesPages(): boolean {
    return this.before.pages !== null
  }

  get touched(): boolean {
    return (
      this.ids.size > 0 ||
      this.pages.size > 0 ||
      this.before.meta !== null ||
      this.before.pages !== null ||
      this.before.comments.size > 0 ||
      this.before.assets.size > 0
    )
  }

  // Finishes the transaction and records it for undo. Nothing is recorded if nothing changed.
  commit(): void {
    if (this.done) return
    this.done = true
    if (!this.touched) return
    if (!this.live) this.editor.emitLive(this, true)
    const after = emptySnapshot()
    for (const id of this.before.elements.keys()) after.elements.set(id, this.board.elements[id] ? clone(this.board.elements[id]) : null)
    // A page removed in this step has no order afterwards; the page list snapshot covers it.
    for (const pageId of this.before.orders.keys()) {
      const page = this.board.pages.find((p) => p.id === pageId)
      if (page) after.orders.set(pageId, [...page.order])
    }
    for (const id of this.before.comments.keys()) after.comments.set(id, this.board.comments[id] ? clone(this.board.comments[id]) : null)
    for (const id of this.before.assets.keys()) after.assets.set(id, this.board.assets[id] ? clone(this.board.assets[id]) : null)
    if (this.before.meta) after.meta = clone(this.board.meta)
    if (this.before.pages) after.pages = clone(this.board.pages)
    this.editor.record({ id: 0, label: this.label, pageId: this.pageId, before: this.before, after, merge: this.merge, at: Date.now() })
  }

  // Puts everything back as it was before the transaction started.
  cancel(): void {
    if (this.done) return
    this.done = true
    if (!this.touched) return
    this.editor.restore(this.before, { ids: new Set(this.ids), pages: new Set(this.pages), replay: true, content: true, pageList: !!this.before.pages })
  }
}

const MERGE_MS = 1000

export class Editor {
  private undoStack: Entry[] = []
  private redoStack: Entry[] = []
  private listeners = new Set<(change: Change) => void>()
  private board: Board | null = null
  onPage: (pageId: string) => void = () => {}
  pageOf: () => string | null = () => null

  setBoard(board: Board | null): void {
    this.board = board
    this.undoStack = []
    this.redoStack = []
  }

  // The state the board is in: the latest step's id, or 0 for how it was opened.
  stateId(): number {
    return this.undoStack[this.undoStack.length - 1]?.id ?? 0
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0
  }

  subscribe(fn: (change: Change) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  // Opens a transaction for a gesture that changes things over time (a drag); call commit() or cancel().
  begin(label: string, merge?: string): Transaction {
    if (!this.board) throw new Error('no board open')
    return new Transaction(this, this.board, label, this.pageOf(), merge)
  }

  // Runs a change as one undo step.
  transact(label: string, fn: (tx: Transaction) => void, merge?: string): void {
    if (!this.board) throw new Error('no board open')
    const tx = new Transaction(this, this.board, label, this.pageOf(), merge, false)
    try {
      fn(tx)
    } catch (e) {
      tx.cancel()
      throw e
    }
    tx.commit()
  }

  undo(): void {
    const entry = this.undoStack.pop()
    if (!entry) return
    this.redoStack.push(entry)
    this.replay(entry, entry.before)
  }

  redo(): void {
    const entry = this.redoStack.pop()
    if (!entry) return
    this.undoStack.push(entry)
    this.replay(entry, entry.after)
  }

  emitLive(tx: Transaction, force = false): void {
    if (!tx.live && !force) return
    this.emit({ ids: new Set(tx.ids), pages: new Set(tx.pages), replay: false, content: tx.touched, pageList: tx.changesPages })
  }

  record(entry: Entry): void {
    this.redoStack = []
    const last = this.undoStack[this.undoStack.length - 1]
    // Repeated small steps of the same kind (nudging, typing) become one undo step.
    if (entry.merge && last?.merge === entry.merge && entry.at - last.at < MERGE_MS) {
      for (const [k, v] of entry.before.elements) if (!last.before.elements.has(k)) last.before.elements.set(k, v)
      for (const [k, v] of entry.before.orders) if (!last.before.orders.has(k)) last.before.orders.set(k, v)
      for (const [k, v] of entry.before.comments) if (!last.before.comments.has(k)) last.before.comments.set(k, v)
      for (const [k, v] of entry.before.assets) if (!last.before.assets.has(k)) last.before.assets.set(k, v)
      last.before.meta ??= entry.before.meta
      last.before.pages ??= entry.before.pages
      for (const [k, v] of entry.after.elements) last.after.elements.set(k, v)
      for (const [k, v] of entry.after.orders) last.after.orders.set(k, v)
      for (const [k, v] of entry.after.comments) last.after.comments.set(k, v)
      for (const [k, v] of entry.after.assets) last.after.assets.set(k, v)
      if (entry.after.meta) last.after.meta = entry.after.meta
      if (entry.after.pages) last.after.pages = entry.after.pages
      last.at = entry.at
      last.id = nextState++
      this.emit({ ids: new Set(), pages: new Set(), replay: false, content: false })
      return
    }
    entry.id = nextState++
    this.undoStack.push(entry)
    if (this.undoStack.length > 200) this.undoStack.shift()
    this.emit({ ids: new Set(), pages: new Set(), replay: false, content: false })
  }

  private replay(entry: Entry, snapshot: Snapshot): void {
    const ids = new Set([...entry.before.elements.keys(), ...entry.after.elements.keys()])
    const pages = new Set([...entry.before.orders.keys(), ...entry.after.orders.keys()])
    this.restore(snapshot, { ids, pages, replay: true, content: true, pageList: !!(entry.before.pages || entry.after.pages) })
    // Undo and redo show the page they belong to; it may only exist again now that the step is back.
    if (entry.pageId && entry.pageId !== this.pageOf()) this.onPage(entry.pageId)
  }

  restore(snapshot: Snapshot, change: Change): void {
    const board = this.board
    if (!board) return
    for (const [id, el] of snapshot.elements) {
      if (el) board.elements[id] = clone(el)
      else delete board.elements[id]
    }
    // The page list first, so the orders below land on the right pages. Page objects
    // are replaced, so nothing should hold on to one across a change.
    if (snapshot.pages) board.pages.splice(0, board.pages.length, ...clone(snapshot.pages))
    for (const [pageId, order] of snapshot.orders) {
      const page = board.pages.find((p) => p.id === pageId)
      if (page) page.order.splice(0, page.order.length, ...order)
    }
    for (const [id, c] of snapshot.comments) {
      if (c) board.comments[id] = clone(c)
      else delete board.comments[id]
    }
    for (const [id, a] of snapshot.assets) {
      if (a) board.assets[id] = clone(a)
      else delete board.assets[id]
    }
    if (snapshot.meta) board.meta = clone(snapshot.meta)
    this.emit(change)
  }

  private emit(change: Change): void {
    // Before anyone redraws: arrows may have come, gone or moved their ends.
    boardChanged()
    for (const fn of this.listeners) fn(change)
  }
}

export const editor = new Editor()

const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

// Short random ids with a readable prefix by type, unique within the board.
export function newId(board: Board, prefix: string): string {
  for (;;) {
    let id = `${prefix}-`
    for (let i = 0; i < 6; i++) id += ALPHABET[Math.floor(Math.random() * ALPHABET.length)]
    if (!board.elements[id] && !board.pages.some((p) => p.id === id)) return id
  }
}
