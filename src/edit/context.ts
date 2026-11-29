import { hrefKind } from '../format/links'
import { camera } from '../model/camera'
import { documentStore } from '../model/document'
import { tools } from '../model/tools'
import { FINGER_REACH } from '../render/touch'
import type { BoardContext } from '../render/viewport'
import { openBoardMenu, type BoardMenuEntry } from '../ui/board-menu'
import { t } from '../ui/i18n'
import { followHref } from '../ui/links'
import { pasteAt } from './commands'
import { hitTest } from './hit'
import { groupMates, pageOrder } from './ops'
import { canEdit, toWorld } from './select-tool'
import { selection } from './selection'

// Right-click on the board (or a long press of a finger), as in other drawing apps:
// with a drawing tool it puts the tool down and goes back to Select; with Select it
// opens a menu for what is under the pointer, selecting it first.

export function installBoardContext(board: HTMLElement): void {
  board.addEventListener('board-context', (e) => {
    const { x, y, finger } = (e as CustomEvent<BoardContext>).detail
    const tool = tools.get()
    if (tool !== 'toolSelect' && tool !== 'toolHand') {
      tools.set('toolSelect')
      return
    }
    const { doc, pageId } = documentStore.get()
    if (!doc || !pageId) return
    // Locked elements answer too, so the menu can unlock them.
    const hit = hitTest(doc.board, pageOrder(doc.board, pageId), toWorld(x, y), (finger ? FINGER_REACH : 4) / camera.get().z, true)
    if (hit && !selection.has(hit)) selection.set(groupMates(doc.board, hit))
    if (!hit) selection.clear()
    const editable = canEdit()
    // Paste lands where the menu was opened.
    const paste: BoardMenuEntry = { command: 'paste', run: () => pasteAt(toWorld(x, y)) }
    let entries: BoardMenuEntry[]
    if (hit) {
      const ids = selection.ids()
      const els = ids.map((id) => doc.board.elements[id]).filter(Boolean)
      const locked = els.every((el) => el.locked)
      // Where ⌘-click is out of reach (a finger on a tablet), the menu follows the element's link.
      const href = doc.board.elements[hit].href
      const link: BoardMenuEntry[] = href && hrefKind(href) !== 'unsafe' ? [{ command: 'openLink', run: () => followHref(href) }, 'separator'] : []
      entries = editable
        ? [
            ...link,
            'cut',
            'copy',
            paste,
            'duplicate',
            'separator',
            'bringToFront',
            'bringForward',
            'sendBackward',
            'sendToBack',
            'separator',
            ...(ids.length > 1 ? (['group'] as const) : []),
            ...(els.some((el) => el.groups?.length) ? (['ungroup'] as const) : []),
            { command: 'lock', label: locked ? t.props.unlock : t.props.lock },
            'separator',
            'delete',
          ]
        : [...link, 'copy', 'separator', 'zoomSelection']
    } else {
      entries = editable ? [paste, 'selectAll', 'separator', 'zoomFit'] : ['selectAll', 'separator', 'zoomFit']
    }
    openBoardMenu(x, y, entries)
  })
}
