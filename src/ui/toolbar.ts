import {
  CodeXml,
  Frame,
  Hand,
  Image,
  Link,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Redo2,
  Shapes,
  SmilePlus,
  StickyNote,
  Table,
  Type,
  Undo2,
  type IconNode,
} from 'lucide'
import { documentStore } from '../model/document'
import { editor } from '../model/editor'
import { tools, type ToolId } from '../model/tools'
import { t } from './i18n'
import { createDivider, createIconButton } from './widgets'
import { own } from './scope'

type ToolDef = { command: ToolId; icon: IconNode }

const TOOLS: (ToolDef | 'divider')[] = [
  { command: 'toolSelect', icon: MousePointer2 },
  { command: 'toolHand', icon: Hand },
  'divider',
  { command: 'toolNote', icon: StickyNote },
  { command: 'toolShape', icon: Shapes },
  { command: 'toolText', icon: Type },
  { command: 'toolSection', icon: Frame },
  'divider',
  { command: 'toolArrow', icon: MoveUpRight },
  { command: 'toolPen', icon: Pencil },
  'divider',
  { command: 'toolImage', icon: Image },
  { command: 'toolTable', icon: Table },
  { command: 'toolEmbed', icon: CodeXml },
  { command: 'toolLink', icon: Link },
  { command: 'toolSticker', icon: SmilePlus },
]

const HOLDABLE = new Set<ToolId>(['toolNote', 'toolShape', 'toolText', 'toolSection', 'toolArrow', 'toolTable', 'toolEmbed', 'toolLink'])

export function createToolbar(): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-toolbar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t.tools)

  const buttons = new Map<ToolId, HTMLButtonElement>()
  const sync = (active: ToolId) => {
    for (const [id, button] of buttons) {
      button.setAttribute('aria-pressed', String(id === active))
      button.classList.toggle('is-held', id === active && tools.held())
    }
  }

  for (const entry of TOOLS) {
    if (entry === 'divider') {
      bar.append(createDivider())
      continue
    }
    const button = createIconButton(entry.icon, entry.command)
    // Double-clicking a drawing tool keeps it for several uses, as in other drawing apps.
    if (HOLDABLE.has(entry.command)) {
      button.dataset.tip = `${button.dataset.tip} · ${t.toolHold}`
      const command = entry.command
      button.addEventListener('dblclick', () => tools.hold(command))
    }
    buttons.set(entry.command, button)
    bar.append(button)
  }
  sync(tools.get())
  own(tools.subscribe(sync))
  return bar
}

// Undo and Redo, beside the tools: always there, and greyed out while there is
// nothing to take back or bring back (or the board cannot be edited).
export function createHistory(): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-history'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t.history)
  const undo = createIconButton(Undo2, 'undo')
  const redo = createIconButton(Redo2, 'redo')
  bar.append(undo, redo)
  const sync = () => {
    const doc = documentStore.get().doc
    const editable = !!doc && !doc.readOnly
    undo.setAttribute('aria-disabled', String(!(editable && editor.canUndo)))
    redo.setAttribute('aria-disabled', String(!(editable && editor.canRedo)))
  }
  sync()
  own(editor.subscribe(sync))
  own(documentStore.subscribe(sync))
  return bar
}
