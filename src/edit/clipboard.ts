import { base64ToBytes, bytesToBase64 } from '../format/codec'
import { elementWords, toClaudeElements } from '../format/export-claude'
import { isFragment, type Fragment } from './ops'

// What a copy puts on the clipboard, the way the Claude whiteboard does it: the
// words as plain text, and HTML whose span carries the elements in base64. The
// span holds them twice: for the whiteboard (data-appifact-object) and, with
// nothing lost, for boards in other tabs (data-board-fragment).

const encode = (value: unknown) => bytesToBase64(new TextEncoder().encode(JSON.stringify(value)))
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function clipboardContent(fragment: Fragment): { text: string; html: string } {
  const text = elementWords(fragment.elements)
  const whiteboard = { appifact: 1, kind: 'whiteboard-elements', data: toClaudeElements(fragment.elements, fragment.assets) }
  const html = `<meta charset="utf-8"><span data-appifact-object="${encode(whiteboard)}" data-board-fragment="${encode(fragment)}">${escape(text).replace(/\n/g, '<br>')}</span>`
  return { text, html }
}

// The board's own copy, when the HTML came from a board.
export function boardFragmentIn(html: string): Fragment | null {
  const match = /data-board-fragment="([A-Za-z0-9+/=\s]+)"/.exec(html)
  if (!match) return null
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(base64ToBytes(match[1].replace(/\s+/g, ''))))
    return isFragment(value) ? value : null
  } catch {
    return null
  }
}

// Puts a copy on the system clipboard outside a copy event (Edit › Copy and Cut in the menu).
export async function writeClipboard(fragment: Fragment): Promise<void> {
  const { text, html } = clipboardContent(fragment)
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })])
  } else await navigator.clipboard?.writeText(JSON.stringify(fragment))
}
