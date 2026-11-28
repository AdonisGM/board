import { describe, expect, it } from 'vitest'
import { migrate } from '../../src/format/migrate'
import { loadBoard } from '../../src/format/validate'
import { FORMAT_VERSION } from '../../src/format/version'
import { showcase } from './helpers'

describe('migrate', () => {
  it('leaves a current file alone', () => {
    const doc = showcase()
    const result = migrate(doc)
    expect(result).toMatchObject({ ok: true, from: FORMAT_VERSION, newer: false })
  })

  it('runs every step in order up to the target', () => {
    const table = {
      1: (d: Record<string, unknown>) => ({ ...d, stepOne: true }),
      2: (d: Record<string, unknown>) => ({ ...d, stepTwo: d.stepOne === true }),
    }
    const result = migrate({ format: 'board', version: 1 }, table, 3)
    expect(result).toEqual({ ok: true, from: 1, newer: false, doc: { format: 'board', version: 3, stepOne: true, stepTwo: true } })
  })

  it('reports a gap in the chain', () => {
    expect(migrate({ format: 'board', version: 1 }, {}, 2)).toEqual({ ok: false, reason: 'no-migration', version: 1 })
  })

  it('rejects other formats and bad versions', () => {
    expect(migrate({ format: 'excalidraw', version: 1 })).toMatchObject({ ok: false, reason: 'not-board' })
    expect(migrate({ format: 'board', version: '1' })).toMatchObject({ ok: false, reason: 'bad-version' })
    expect(migrate({ format: 'board', version: 0 })).toMatchObject({ ok: false, reason: 'bad-version' })
  })

  it('opens a newer file read-only instead of refusing it', () => {
    const doc = { ...showcase(), version: FORMAT_VERSION + 1 }
    const result = loadBoard(doc)
    expect(result.ok && result.readOnly).toBe(true)
    expect(result.ok && result.issues.map((i) => i.code)).toContain('newer-version')
  })
})
