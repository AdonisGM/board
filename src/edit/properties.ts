import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  ArrowRight,
  BetweenHorizontalEnd,
  BetweenVerticalEnd,
  ChevronDown,
  CodeXml,
  Sigma,
  Workflow,
  CornerDownRight,
  createElement,
  Ellipsis,
  Link,
  Lock,
  LockOpen,
  Minus,
  Spline,
  TableColumnsSplit,
  TableRowsSplit,
  type IconNode,
} from 'lucide'
import { FILL_COLORS, INK_COLORS } from '../format/colors'
import { SHAPE_KINDS } from '../format/schema'
import type { Element } from '../format/types'
import { documentStore } from '../model/document'
import { editor } from '../model/editor'
import { tools, type ToolId } from '../model/tools'
import { runCommand } from '../ui/commands'
import { t } from '../ui/i18n'
import { createDivider } from '../ui/widgets'
import { STICKERS, linkTitle, stickerChoice } from './create-tool'
import { askEmbed, askLink } from './dialogs'
import { editFormula } from './formula'
import { bpmnOf, embedKind } from '../format/embed-kinds'
import { selection } from './selection'
import { colIds, deleteCol, deleteRow, insertCol, insertRow, rowIds, type Table } from './table'
import { tableCell } from './table-cell'
import { sampleFor, STYLED_TOOLS, toolStyles } from './tool-styles'
import { listen, own } from '../ui/scope'

// The properties bar: the style controls for what is selected or, while a
// drawing tool is picked, for what that tool will draw next (and the emoji
// choice for the Sticker tool). It sits above the toolbar.

type Measure = (id: string) => { w: number; h: number } | null

const SIZES = ['small', 'body', 'large', 'title'] as const
const SIZE_LABELS: Record<(typeof SIZES)[number], string> = { small: 'S', body: 'M', large: 'L', title: 'XL' }
// Stored width, and how thick its button draws the line.
const WIDTHS = [
  ['thin', 2, 1.5],
  ['medium', 3, 3],
  ['thick', 6, 5],
] as const

const hasFill = (el: Element) => el.type === 'shape' || el.type === 'container'
const hasInk = (el: Element) => el.type === 'text' || el.type === 'arrow' || el.type === 'stroke'
const hasText = (el: Element) => el.type === 'shape' || el.type === 'text' || el.type === 'table'
const hasKind = (el: Element) => el.type === 'shape' && el.kind !== 'note'
const hasWidth = (el: Element) => el.type === 'arrow' || el.type === 'stroke'

const now = () => new Date().toISOString()

function button(label: string, content: IconNode | string, pressed?: boolean): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = typeof content === 'string' ? 'ui-icon-btn ui-props-text' : 'ui-icon-btn'
  b.setAttribute('aria-label', label)
  b.dataset.tip = label
  if (typeof content === 'string') b.textContent = content
  else b.append(createElement(content, { 'aria-hidden': 'true' }))
  if (pressed !== undefined) b.setAttribute('aria-pressed', String(pressed))
  return b
}

function swatch(label: string, cssVar: string, pressed: boolean): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'ui-swatch'
  b.style.setProperty('--swatch', `var(${cssVar})`)
  b.setAttribute('aria-label', label)
  b.dataset.tip = label
  b.setAttribute('aria-pressed', String(pressed))
  return b
}

// The one value all the given elements share, or undefined when they differ.
function shared<T>(els: Element[], read: (el: Element) => T): T | undefined {
  const values = new Set(els.map(read))
  return values.size === 1 ? [...values][0] : undefined
}

export function createPropertiesBar(measure: Measure, onVisible: (visible: boolean) => void): HTMLElement {
  const root = document.createElement('div')
  root.className = 'ui-props'
  let signature = ''
  let frame = 0
  let menu: HTMLElement | null = null
  // The drawing tool being styled, or null when the bar styles the selection.
  let styling: ToolId | null = null

  const closeMenu = () => {
    menu?.previousElementSibling?.setAttribute('aria-expanded', 'false')
    menu?.remove()
    menu = null
  }

  const selected = (): Element[] => {
    const board = documentStore.get().doc?.board
    return board ? selection.ids().flatMap((id) => board.elements[id] ?? []) : []
  }

  // Applies a change to every selected element it fits; text that changes size is measured again.
  // While a drawing tool is picked, the change goes to that tool's style instead.
  const apply = (label: string, patch: (el: Element) => Record<string, unknown> | null) => {
    if (styling) {
      const sample = sampleFor(styling)
      const p = sample && patch(sample)
      if (p) {
        delete p.bends
        toolStyles.set(styling, p)
      }
      return
    }
    const els = selected().filter((el) => !el.locked)
    if (!els.length) return
    const tx = editor.begin(label)
    for (const el of els) {
      const p = patch(el)
      if (p) tx.set(el.id, { ...p, updatedAt: now() })
    }
    for (const el of els) {
      if (el.type !== 'text' && el.type !== 'table') continue
      const size = measure(el.id)
      if (size) tx.set(el.id, el.type === 'text' && !el.wrap ? size : { h: size.h })
    }
    tx.commit()
  }

  const group = (...children: HTMLElement[]) => {
    const g = document.createElement('div')
    g.className = 'ui-props-group'
    g.append(...children)
    return g
  }

  const render = () => {
    frame = 0
    const doc = documentStore.get().doc
    const els = selected()
    const tool = tools.get()
    const stickerTool = tool === 'toolSticker'
    const editable = !!doc && !doc.readOnly
    const sample = editable && STYLED_TOOLS.includes(tool) ? sampleFor(tool) : null
    // Only what the bar shows: positions change on every frame of a drag and must not rebuild it.
    const sig = JSON.stringify([editable, tool, stickerChoice.get(), sample, sample ? null : els.map(styleOf)])
    if (sig === signature) return
    signature = sig
    closeMenu()
    root.replaceChildren()
    styling = null
    const parts: HTMLElement[] = []

    if (editable && stickerTool) {
      parts.push(
        group(
          ...STICKERS.map((emoji) => {
            const b = button(t.props.sticker, emoji, emoji === stickerChoice.get())
            b.classList.add('ui-props-emoji')
            b.addEventListener('click', () => stickerChoice.set(emoji))
            return b
          }),
        ),
      )
    } else if (sample) {
      styling = tool
      parts.push(...controls([sample]))
    } else if (editable && els.length) {
      const locked = els.every((el) => el.locked)
      if (!locked) parts.push(...controls(els))
      const lock = button(locked ? t.props.unlock : t.props.lock, locked ? Lock : LockOpen, locked)
      lock.addEventListener('click', () => runCommand('lock'))
      parts.push(group(lock))
    }

    parts.forEach((part, i) => {
      if (i) root.append(createDivider())
      root.append(part)
    })
    onVisible(parts.length > 0)
  }

  const controls = (els: Element[]): HTMLElement[] => {
    const parts: HTMLElement[] = []

    const fills = els.filter(hasFill)
    if (fills.length) {
      // The renderer's own defaults: notes are yellow, other shapes white, sections grey.
      const fallback = (el: Element) => (el.type === 'shape' ? (el.kind === 'note' ? 'yellow' : 'white') : 'grey')
      const current = shared(fills, (el) => ('color' in el ? el.color : undefined) ?? fallback(el))
      parts.push(
        group(
          ...FILL_COLORS.map((name) => {
            const b = swatch(t.props.colors[name] ?? name, `--fill-${name}`, current === name)
            b.addEventListener('click', () => apply('Colour', (el) => (hasFill(el) ? { color: name } : null)))
            return b
          }),
        ),
      )
    }

    const inks = els.filter(hasInk)
    if (inks.length) {
      const current = shared(inks, (el) => ('color' in el ? el.color : undefined) ?? 'ink')
      parts.push(
        group(
          ...INK_COLORS.map((name) => {
            const b = swatch(t.props.colors[name] ?? name, `--ink-${name}`, current === name)
            b.classList.add('ui-swatch--ink')
            b.addEventListener('click', () => apply('Colour', (el) => (hasInk(el) ? { color: name === 'ink' ? undefined : name } : null)))
            return b
          }),
        ),
      )
    }

    const shapes = els.filter(hasKind)
    if (shapes.length) {
      const current = shared(shapes, (el) => (el.type === 'shape' ? el.kind : undefined))
      const b = button(t.props.kind, ChevronDown)
      b.classList.add('ui-props-menu-btn')
      b.setAttribute('aria-haspopup', 'menu')
      b.setAttribute('aria-expanded', 'false')
      b.prepend(document.createTextNode(current ? (t.props.kinds[current] ?? current) : '—'))
      b.addEventListener('click', (e) => {
        e.stopPropagation()
        if (menu) return closeMenu()
        menu = document.createElement('div')
        menu.className = 'ui-panel ui-props-popover'
        for (const kind of SHAPE_KINDS) {
          if (kind === 'note') continue
          const item = document.createElement('button')
          item.type = 'button'
          item.className = 'ui-props-item'
          item.textContent = t.props.kinds[kind] ?? kind
          item.setAttribute('aria-pressed', String(kind === current))
          item.addEventListener('click', () => {
            closeMenu()
            apply('Shape', (el) => (hasKind(el) ? { kind } : null))
          })
          menu.append(item)
        }
        b.parentElement!.append(menu)
        b.setAttribute('aria-expanded', 'true')
      })
      parts.push(group(b))
    }

    const texts = els.filter(hasText)
    if (texts.length) {
      const size = shared(texts, (el) => ('size' in el ? el.size : undefined) ?? 'body')
      const align = shared(texts, (el) => ('textAlign' in el ? el.textAlign : undefined) ?? (el.type === 'shape' && el.kind !== 'note' ? 'center' : 'left'))
      parts.push(
        group(
          ...SIZES.map((s) => {
            const b = button(t.props.sizes[s], SIZE_LABELS[s], size === s)
            b.addEventListener('click', () => apply('Text size', (el) => (hasText(el) ? { size: s === 'body' ? undefined : s } : null)))
            return b
          }),
        ),
        group(
          ...(
            [
              ['left', AlignLeft],
              ['center', AlignCenter],
              ['right', AlignRight],
            ] as const
          ).map(([a, icon]) => {
            const b = button(t.props.align[a], icon, align === a)
            b.addEventListener('click', () => apply('Align', (el) => (hasText(el) ? { textAlign: a } : null)))
            return b
          }),
        ),
      )
    }

    const arrows = els.filter((el) => el.type === 'arrow')
    if (arrows.length) {
      const route = shared(arrows, (el) => (el.type === 'arrow' ? (el.route ?? 'elbow') : undefined))
      const heads = (el: Element) => (el.type === 'arrow' ? (el.heads ?? ['none', 'arrow']) : (['none', 'arrow'] as const))
      const start = shared(arrows, (el) => heads(el)[0] !== 'none')
      const end = shared(arrows, (el) => heads(el)[1] !== 'none')
      const dash = shared(arrows, (el) => (el.type === 'arrow' ? !!el.dash : false))
      const routes = (
        [
          ['straight', Minus],
          ['elbow', CornerDownRight],
          ['curve', Spline],
        ] as const
      ).map(([r, icon]) => {
        const b = button(t.props.route[r], icon, route === r)
        // A new route starts clean; bends drawn for the old one would not fit.
        // A tool keeps Elbow as an explicit choice; on an arrow it is the default and need not be written.
        b.addEventListener('click', () => apply('Arrow', (el) => (el.type === 'arrow' ? { route: r === 'elbow' && !styling ? undefined : r, bends: undefined } : null)))
        return b
      })
      const toggleHead = (index: 0 | 1, on: boolean | undefined) => () =>
        apply('Arrow', (el) => {
          if (el.type !== 'arrow') return null
          const next = [...heads(el)] as ['none' | 'arrow' | 'circle', 'none' | 'arrow' | 'circle']
          next[index] = on ? 'none' : 'arrow'
          return { heads: next[0] === 'none' && next[1] === 'arrow' ? undefined : next }
        })
      const startBtn = button(t.props.startHead, ArrowLeft, !!start)
      startBtn.addEventListener('click', toggleHead(0, start))
      const endBtn = button(t.props.endHead, ArrowRight, !!end)
      endBtn.addEventListener('click', toggleHead(1, end))
      const dashBtn = button(t.props.dash, Ellipsis, !!dash)
      dashBtn.addEventListener('click', () => apply('Arrow', (el) => (el.type === 'arrow' ? { dash: dash ? undefined : true } : null)))
      parts.push(group(...routes), group(startBtn, endBtn, dashBtn))
    }

    const lines = els.filter(hasWidth)
    if (lines.length) {
      const width = shared(lines, (el) => ('width' in el ? el.width : undefined) ?? (el.type === 'arrow' ? 2 : 3))
      parts.push(
        group(
          ...WIDTHS.map(([name, value, drawn]) => {
            const b = button(t.props.widths[name], '', width === value)
            b.classList.add('ui-props-width')
            b.style.setProperty('--line', `${drawn}px`)
            b.addEventListener('click', () => apply('Line width', (el) => (hasWidth(el) ? { width: value } : null)))
            return b
          }),
        ),
      )
    }

    // Actions on one element (rows, HTML, the link) have no meaning for a tool's style.
    const single = !styling && els.length === 1 ? els[0] : null
    if (single?.type === 'table') {
      // Row and column edits act on the picked cell, or on the last row and column.
      // Each falls back on its own, so deleting the picked column still leaves its row picked.
      const picked = tableCell.get()?.id === single.id ? tableCell.get() : null
      const row = picked && single.rows[picked.row] ? picked.row : rowIds(single).at(-1)!
      const col = picked && single.cols[picked.col] ? picked.col : colIds(single).at(-1)!
      const action = (label: string, icon: IconNode, run: (t: Table) => Record<string, unknown> | null, enabled = true) => {
        const b = button(label, icon)
        if (!enabled) b.setAttribute('aria-disabled', 'true')
        b.addEventListener('click', () => {
          if (enabled) apply(label, (el) => (el.id === single.id && el.type === 'table' ? run(el) : null))
        })
        return b
      }
      parts.push(
        group(
          action(t.props.addRow, BetweenHorizontalEnd, (el) => insertRow(el, row).patch),
          action(t.props.addColumn, BetweenVerticalEnd, (el) => insertCol(el, col).patch),
          action(t.props.deleteRow, TableRowsSplit, (el) => deleteRow(el, row), Object.keys(single.rows).length > 1),
          action(t.props.deleteColumn, TableColumnsSplit, (el) => deleteCol(el, col), Object.keys(single.cols).length > 1),
        ),
      )
    }
    if (single?.type === 'html' && embedKind(single) === 'latex') {
      const b = button(t.props.editFormula, Sigma)
      b.addEventListener('click', () => void editFormula(single.id))
      parts.push(group(b))
    } else if (single?.type === 'html' && embedKind(single) === 'bpmn') {
      const b = button(t.props.editBpmn, Workflow)
      b.addEventListener('click', async () => {
        const input = await askEmbed({ kind: 'bpmn', text: bpmnOf(single) })
        if (input?.kind === 'bpmn' && input.diagram.xml !== bpmnOf(single)) {
          apply('Edit BPMN', (el) => (el.id === single.id ? { state: { bpmn: input.diagram.xml } } : null))
        }
      })
      parts.push(group(b))
    } else if (single?.type === 'html') {
      const b = button(t.props.editHtml, CodeXml)
      b.addEventListener('click', async () => {
        const input = await askEmbed({ kind: 'html', text: single.html })
        if (input?.kind === 'html' && input.html !== single.html) apply('Edit HTML', (el) => (el.id === single.id ? { html: input.html } : null))
      })
      parts.push(group(b))
    }
    if (single?.type === 'link') {
      const b = button(t.props.editLink, Link)
      b.addEventListener('click', async () => {
        const input = await askLink({ href: single.href, title: single.title })
        if (input) apply('Edit link', (el) => (el.id === single.id ? { href: input.href, title: input.title || linkTitle(input.href) } : null))
      })
      parts.push(group(b))
    }
    return parts
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(render)
  }
  // Taken down with the panels when they are built again (a change of language).
  for (const store of [selection, editor, documentStore, tools, stickerChoice, toolStyles]) own(store.subscribe(schedule))
  own(
    tableCell.subscribe(() => {
      signature = ''
      schedule()
    }),
  )
  // A press outside the menu closes it. Its own button counts as inside, so a second
  // click on the button closes the menu instead of closing and reopening it.
  listen<PointerEvent>(document, 'pointerdown', (e) => {
    if (menu && !menu.parentElement?.contains(e.target as Node)) closeMenu()
  })
  listen<KeyboardEvent>(
    document,
    'keydown',
    (e) => {
      if (e.key === 'Escape' && menu) {
        e.stopPropagation()
        closeMenu()
      }
    },
    true,
  )
  render()
  return root
}

const GEOMETRY = new Set(['x', 'y', 'w', 'h', 'rotation', 'points', 'pressure', 'from', 'to', 'bends', 'text', 'label', 'title', 'state', 'updatedAt', 'createdAt', 'parent', 'groups', 'cells'])

// An element without the fields that change while it is dragged or typed into.
function styleOf(el: Element): unknown {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(el)) if (!GEOMETRY.has(key)) out[key] = value
  // A table's rows and columns matter only by count.
  if (el.type === 'table') Object.assign(out, { rows: Object.keys(el.rows).length, cols: Object.keys(el.cols).length })
  return out
}
