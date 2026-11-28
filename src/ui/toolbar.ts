import {
  CodeXml,
  Frame,
  Hand,
  Image,
  Link,
  MessageCircle,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Shapes,
  SmilePlus,
  StickyNote,
  Table,
  Type,
  type IconNode,
} from 'lucide'
import { tools, type ToolId } from '../model/tools'
import { t } from './i18n'
import { createDivider, createIconButton } from './widgets'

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
  'divider',
  { command: 'toolComment', icon: MessageCircle },
]

export function createToolbar(): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-toolbar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t.tools)

  const buttons = new Map<ToolId, HTMLButtonElement>()
  const sync = (active: ToolId) => {
    for (const [id, button] of buttons) button.setAttribute('aria-pressed', String(id === active))
  }

  for (const entry of TOOLS) {
    if (entry === 'divider') {
      bar.append(createDivider())
      continue
    }
    const button = createIconButton(entry.icon, entry.command)
    buttons.set(entry.command, button)
    bar.append(button)
  }
  sync(tools.get())
  tools.subscribe(sync)
  return bar
}
