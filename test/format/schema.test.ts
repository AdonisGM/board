import { existsSync, writeFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import Value from 'typebox/value'
import { ELEMENT_SCHEMAS, publishedSchema, type ElementType } from '../../src/format/schema'
import { readText, root } from './helpers'

const SCHEMA_PATH = 'schema/board.schema.json'

describe('published JSON Schema', () => {
  const text = `${JSON.stringify(publishedSchema(), null, 2)}\n`

  it('is up to date (run `pnpm schema` after changing src/format/schema.ts)', () => {
    if (process.env.UPDATE_SCHEMA) writeFileSync(root(SCHEMA_PATH), text)
    expect(existsSync(root(SCHEMA_PATH))).toBe(true)
    expect(readText(SCHEMA_PATH)).toBe(text)
  })
})

// Every element example in FORMAT.md is marked with <!-- example: element --> and must validate.
describe('FORMAT.md examples', () => {
  const doc = readText('FORMAT.md')
  const examples = [...doc.matchAll(/<!-- example: element -->\s*```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]))

  it('has an example for every element type', () => {
    expect(new Set(examples.map((e) => e.type))).toEqual(new Set(Object.keys(ELEMENT_SCHEMAS)))
  })

  for (const example of examples) {
    it(`${example.type} ${example.id} is valid`, () => {
      const errors = [...Value.Errors(ELEMENT_SCHEMAS[example.type as ElementType], example)].map((e) => `${e.instancePath} ${e.message}`)
      expect(errors).toEqual([])
    })
  }
})
