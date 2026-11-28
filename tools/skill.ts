import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { zipSync } from 'fflate'

export const SKILL_NAME = 'adonisgm-board'
export const SKILL_DIR = `skill/${SKILL_NAME}`

// The skill's reference files are copies of the repo's own; tests keep them identical.
export const SKILL_COPIES: Record<string, string> = {
  'references/format.md': 'FORMAT.md',
  'references/board.schema.json': 'schema/board.schema.json',
  'references/example.board': 'examples/showcase.board',
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === '__pycache__' || name.endsWith('.pyc') || name === '.DS_Store') return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

// The zip holds the skill folder itself, as claude.ai expects. A fixed date keeps it byte-for-byte stable.
export function skillZip(root: string): Uint8Array {
  const dir = join(root, SKILL_DIR)
  const entries: Record<string, [Uint8Array, { mtime: Date }]> = {}
  for (const path of files(dir).sort()) {
    entries[`${SKILL_NAME}/${relative(dir, path)}`] = [readFileSync(path), { mtime: new Date('2026-01-01T00:00:00Z') }]
  }
  return zipSync(entries, { level: 9 })
}
