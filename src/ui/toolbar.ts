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
import { t, type CommandId } from './i18n'
import { createDivider, createIconButton } from './widgets'

type ToolDef = { command: CommandId; icon: IconNode }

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

// Only the pressed state works for now; tools do nothing on the board yet.
export function createToolbar(): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-toolbar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t.tools)

  const buttons: HTMLButtonElement[] = []
  const select = (button: HTMLButtonElement) => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b === button))
  }

  for (const entry of TOOLS) {
    if (entry === 'divider') {
      bar.append(createDivider())
      continue
    }
    const button = createIconButton(entry.icon, entry.command)
    button.setAttribute('aria-pressed', String(entry.command === 'toolSelect'))
    button.addEventListener('click', () => select(button))
    buttons.push(button)
    bar.append(button)
  }
  return bar
}
