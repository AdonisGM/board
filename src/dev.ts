import { playAct, setBuddyGap } from './ui/brand/buddy'
import { camera } from './model/camera'
import { documentStore } from './model/document'
import { selection } from './edit/selection'
import { editor } from './model/editor'
import { setSeasonDate } from './ui/brand/seasons'
import type { Scene } from './render/scene'
import { openBytes, openFile } from './storage/open'
import { editedMarkdown, renderEditable } from './edit/rich-text'

// Development-only helpers, reachable from the console and from CDP tests.

// `arrows` joins most items to the next one in their row, like a big flow diagram.
function stressBoard(count: number, arrows = false): string {
  const kinds = ['rect', 'rounded', 'ellipse', 'diamond', 'pill', 'note']
  const colors = ['yellow', 'peach', 'pink', 'green', 'blue', 'purple']
  const elements: Record<string, unknown> = {}
  const order: string[] = []
  const columns = Math.ceil(Math.sqrt(count))
  for (let i = 0; i < count; i++) {
    const id = `e${i}`
    const x = (i % columns) * 192
    const y = Math.floor(i / columns) * 144
    elements[id] =
      i % 7 === 0
        ? { id, type: 'text', x, y, w: 160, h: 24, text: `Text **${i}**`, size: 'body' }
        : { id, type: 'shape', kind: kinds[i % kinds.length], x, y, w: 160, h: 96, color: colors[i % colors.length], text: `Item ${i}` }
    order.push(id)
  }
  if (arrows)
    for (let i = 0; i < count - 1; i++) {
      if (i % columns === columns - 1 || i % 3 === 2) continue
      const id = `a${i}`
      elements[id] = { id, type: 'arrow', from: `e${i}`, to: `e${i + 1}`, ...(i % 2 ? { label: `step ${i}` } : {}) }
      order.push(id)
    }
  const now = new Date().toISOString()
  return JSON.stringify({
    format: 'board',
    version: 1,
    meta: { title: `Stress ${count}`, created: now, updated: now },
    pages: [{ id: 'p', title: 'Stress', order }],
    elements,
  })
}

export function install(scene: Scene): void {
  Object.assign(window, {
    boardDev: {
      openText: (text: string, name = 'dev.board') => openBytes(new TextEncoder().encode(text), name),
      // Opens a file through a handle, as File › Open does in Chrome; tests pass a stand-in for one.
      openHandle: async (handle: FileSystemFileHandle) => openFile(await handle.getFile(), handle),
      stress: (count = 5000, arrows = false) => openBytes(new TextEncoder().encode(stressBoard(count, arrows)), `stress-${count}.board`),
      mounted: () => scene.mountedCount(),
      // The far view: boardDev.far('always' | 'never' | 'auto').
      far: (mode: 'auto' | 'always' | 'never') => scene.farMode(mode),
      camera,
      document: documentStore,
      selection,
      editor,
      // Try a festive day: boardDev.seasonDate('2027-02-07'), or null for today.
      seasonDate: (day: string | null) => setSeasonDate(day ? new Date(`${day}T12:00:00`) : null),
      // The logo's idle play: boardDev.buddy.play('wave'), or boardDev.buddy.every(2000, 4000).
      buddy: { play: playAct, every: setBuddyGap },
      // Markdown through the text editor's box and back, unedited: boardDev.richText('**hi**').
      richText: (text: string) => {
        const box = document.createElement('div')
        renderEditable(text, box)
        return editedMarkdown(box)
      },
    },
  })
}
