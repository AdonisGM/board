import { describe, expect, it } from 'vitest'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { ELEMENT_SCHEMAS } from '../../src/format/schema'
import { readText } from './helpers'

// Outside tools (editors, LLM tooling) will read schema/board.schema.json with a
// plain draft-07 validator, so check the committed file that way, in strict mode.
describe('schema/board.schema.json under Ajv', () => {
  const schema = JSON.parse(readText('schema/board.schema.json'))
  const ajv = new Ajv({ strict: true, allErrors: true })
  addFormats(ajv)
  const validate = ajv.compile(schema)
  const doc = readText('FORMAT.md')

  it('accepts the showcase', () => {
    expect(validate(JSON.parse(readText('examples/showcase.board'))), JSON.stringify(validate.errors)).toBe(true)
  })

  it('accepts the top-level example in FORMAT.md', () => {
    const block = doc.match(/## 2\. Top level\s*```json\n([\s\S]*?)```/)
    expect(block).not.toBeNull()
    expect(validate(JSON.parse(block![1])), JSON.stringify(validate.errors)).toBe(true)
  })

  it('accepts every element example through its definition', () => {
    const examples = [...doc.matchAll(/<!-- example: element -->\s*```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]))
    for (const example of examples) {
      const name = (ELEMENT_SCHEMAS[example.type as keyof typeof ELEMENT_SCHEMAS] as { title?: string }).title
      const check = ajv.getSchema(`${schema.$id}#/definitions/${name}`)
      expect(check?.(example), `${example.id}: ${JSON.stringify(check?.errors)}`).toBe(true)
    }
  })

  it('rejects unknown fields, unlike the lenient loader', () => {
    const board = JSON.parse(readText('examples/showcase.board'))
    board.elements['t-title'].glow = true
    expect(validate(board)).toBe(false)
  })
})
