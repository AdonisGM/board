// Tables and text grow with their content, so the height a file stores for them
// can lag behind what is drawn (an older file, a font that loaded late). The scene
// records the drawn height of each one it shows; hit testing and selection use it.

const heights = new Map<string, number>()

export const drawnHeights = {
  set: (id: string, h: number) => heights.set(id, h),
  clear: () => heights.clear(),
}

export function drawnHeight(el: { id: string; type: string; h?: number }): number {
  if (el.type !== 'table' && el.type !== 'text') return el.h ?? 0
  return heights.get(el.id) ?? el.h ?? 0
}
