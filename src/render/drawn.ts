// Text and tables size to their content, so the box a file stores for them can
// differ from what is drawn: an older or hand-written file, a font that loaded
// late. The scene records the drawn size of each one it shows; clicking, marquee
// selection and selection frames use it, so they match what is on screen.

const sizes = new Map<string, { w: number; h: number }>()

export const drawnSizes = {
  set: (id: string, w: number, h: number) => sizes.set(id, { w, h }),
  clear: () => sizes.clear(),
}

type Sized = { id: string; type: string; w?: number; h?: number }

const grows = (el: Sized) => el.type === 'table' || el.type === 'text'

export function drawnSize(el: Sized): { w: number; h: number } {
  const stored = { w: el.w ?? 0, h: el.h ?? 0 }
  return grows(el) ? (sizes.get(el.id) ?? stored) : stored
}

export const drawnHeight = (el: Sized) => drawnSize(el).h
