import { importCanvas, isJsonCanvas } from '../canvas'
import { clipboardElements, importClaude, isClaudeBoard, isClaudeClipboard } from './claude'
import { importExcalidraw, isExcalidraw } from './excalidraw'
import type { RawBoard } from './shared'

// Files from other apps, recognised by their content rather than their name.

export type ImportSource = 'excalidraw' | 'canvas' | 'claude'

export function importForeign(value: unknown, title: string): { board: RawBoard; source: ImportSource } | null {
  if (isExcalidraw(value)) return { board: importExcalidraw(value, title), source: 'excalidraw' }
  if (isJsonCanvas(value)) return { board: importCanvas(value, title), source: 'canvas' }
  if (isClaudeBoard(value)) return { board: importClaude(value as Record<string, unknown>, title), source: 'claude' }
  if (isClaudeClipboard(value)) return { board: importClaude(clipboardElements(value), title), source: 'claude' }
  return null
}
