import { FORMAT_NAME, FORMAT_VERSION } from './version'

export type RawDoc = Record<string, unknown>
// Upgrades a document from version N (the key) to N + 1.
export type Migration = (doc: RawDoc) => RawDoc

// v1 is the first released version, so nothing to upgrade yet. When v2 lands,
// add `1: (doc) => …` here and keep every older step forever.
export const MIGRATIONS: Record<number, Migration> = {}

export type MigrateResult =
  | { ok: true; doc: RawDoc; from: number; newer: boolean }
  | { ok: false; reason: 'not-board' | 'bad-version' | 'no-migration'; version?: number }

export function migrate(doc: RawDoc, table: Record<number, Migration> = MIGRATIONS, target = FORMAT_VERSION): MigrateResult {
  if (doc.format !== FORMAT_NAME) return { ok: false, reason: 'not-board' }
  const from = doc.version
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 1) return { ok: false, reason: 'bad-version' }
  // A newer file is opened as is; the caller must not overwrite it.
  if (from >= target) return { ok: true, doc, from, newer: from > target }

  let current = doc
  for (let v = from; v < target; v++) {
    const step = table[v]
    if (!step) return { ok: false, reason: 'no-migration', version: v }
    current = { ...step(current), version: v + 1 }
  }
  return { ok: true, doc: current, from, newer: false }
}
