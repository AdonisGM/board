import { plainText } from '../format/markdown'
import type { Board, Element } from '../format/types'

export type SearchResult = {
  id: string
  pageId: string
  type: Element['type']
  text: string
  // Range of the match in `text`, in original characters.
  start: number
  end: number
}

// Diacritics are dropped and đ counts as d, so "da nang" finds "Đà Nẵng".
// Returns the folded string and, for each folded character, its index in the original.
export function fold(text: string): { folded: string; map: number[] } {
  let folded = ''
  const map: number[] = []
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const base = ch
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
    for (const c of base) {
      folded += c
      map.push(i)
    }
  }
  return { folded, map }
}

export function searchableText(el: Element): string {
  switch (el.type) {
    case 'shape':
      return el.text ? plainText(el.text) : ''
    case 'text':
      return plainText(el.text)
    case 'container':
      return el.title
    case 'arrow':
      return el.label ?? ''
    case 'table':
      return Object.values(el.rows)
        .sort((a, b) => a.at - b.at)
        .map((row) => Object.values(row.cells).map(plainText).join(' '))
        .join(' · ')
    case 'link':
      return el.title
    case 'image':
      return el.alt ?? ''
    default:
      return ''
  }
}

// Results on the current page come first, then the other pages in order; within a page, bottom to top.
export function search(board: Board, query: string, currentPage: string, limit = 50): SearchResult[] {
  const needle = fold(query.trim()).folded
  if (!needle) return []
  const pages = [...board.pages].sort((a, b) => Number(b.id === currentPage) - Number(a.id === currentPage))
  const results: SearchResult[] = []
  for (const page of pages) {
    for (const id of page.order) {
      const el = board.elements[id]
      const text = searchableText(el)
      if (!text) continue
      const { folded, map } = fold(text)
      const at = folded.indexOf(needle)
      if (at < 0) continue
      const last = map[at + needle.length - 1]
      results.push({ id, pageId: page.id, type: el.type, text, start: map[at], end: last + 1 })
      if (results.length >= limit) return results
    }
  }
  return results
}
