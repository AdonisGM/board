import { importCanvas, isJsonCanvas } from '../canvas'
import { importBpmn, isBpmn } from './bpmn'
import { clipboardElements, importClaude, isClaudeBoard, isClaudeClipboard } from './claude'
import { importExcalidraw, isExcalidraw } from './excalidraw'
import type { RawBoard } from './shared'
import { parseXml } from './xml'

// Files from other apps, recognised by their content rather than their name.

export type ImportSource = 'excalidraw' | 'canvas' | 'claude' | 'bpmn'

export function importForeign(value: unknown, title: string): { board: RawBoard; source: ImportSource } | null {
  if (isExcalidraw(value)) return { board: importExcalidraw(value, title), source: 'excalidraw' }
  if (isJsonCanvas(value)) return { board: importCanvas(value, title), source: 'canvas' }
  if (isClaudeBoard(value)) return { board: importClaude(value as Record<string, unknown>, title), source: 'claude' }
  if (isClaudeClipboard(value)) return { board: importClaude(clipboardElements(value), title), source: 'claude' }
  return null
}

// The XML formats: BPMN process diagrams.
export function importForeignXml(text: string, title: string): { board: RawBoard; source: ImportSource } | null {
  const root = parseXml(text)
  if (isBpmn(root)) return { board: importBpmn(root, title), source: 'bpmn' }
  return null
}
