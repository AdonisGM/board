import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { SKILL_COPIES, SKILL_DIR, SKILL_NAME, skillZip } from '../tools/skill.ts'
import { readText, root, showcase } from './format/helpers'

const python = (() => {
  try {
    execFileSync('python3', ['--version'])
    return true
  } catch {
    return false
  }
})()

const validate = (file: string) => {
  try {
    return { code: 0, out: execFileSync('python3', [root(`${SKILL_DIR}/scripts/validate.py`), file], { encoding: 'utf8' }) }
  } catch (e) {
    const err = e as { status: number; stdout: string }
    return { code: err.status, out: err.stdout }
  }
}

describe('Claude skill', () => {
  it('ships exact copies of the format, schema and example (run `pnpm skill` after changing them)', () => {
    for (const [target, source] of Object.entries(SKILL_COPIES)) {
      expect(readText(`${SKILL_DIR}/${target}`), target).toBe(readText(source))
    }
  })

  it('has valid frontmatter for claude.ai', () => {
    const md = readText(`${SKILL_DIR}/SKILL.md`)
    const front = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(md)
    expect(front).not.toBeNull()
    const [, name, description] = front!
    expect(name).toBe(SKILL_NAME)
    expect(name).toMatch(/^[a-z0-9-]{1,64}$/)
    expect(name).not.toMatch(/claude|anthropic/)
    expect(description.length).toBeLessThanOrEqual(1024)
    expect(description).not.toMatch(/[<>]/)
  })

  it('zips the skill folder under its own name and nothing else', () => {
    const entries = Object.keys(unzipSync(skillZip(root(''))))
    expect(entries).toContain(`${SKILL_NAME}/SKILL.md`)
    expect(entries).toContain(`${SKILL_NAME}/scripts/validate.py`)
    expect(entries.every((e) => e.startsWith(`${SKILL_NAME}/`) && !e.includes('__pycache__'))).toBe(true)
  })

  it.skipIf(!python)('validate.py accepts the showcase without warnings', () => {
    const result = validate(root('examples/showcase.board'))
    expect(result.code).toBe(0)
    expect(result.out.trim()).toBe('OK: 48 elements on 2 pages')
  })

  it.skipIf(!python)('validate.py rejects what the app would have to repair', () => {
    const doc = showcase()
    doc.elements['s-rect'].kind = 'star'
    doc.elements['a-flow'].to = 'missing'
    doc.elements['n-later'].parent = 'n-danang'
    doc.pages[1].order.push('s-rect')
    const file = join(mkdtempSync(join(tmpdir(), 'board-')), 'broken.board')
    writeFileSync(file, JSON.stringify(doc))
    const result = validate(file)
    expect(result.code).toBe(1)
    for (const path of ['/elements/s-rect/kind', '/elements/a-flow/to', '/elements/n-later/parent', '/pages/1/order']) {
      expect(result.out).toContain(path)
    }
  })

  it.skipIf(!python)('validate.py warns when an arrow runs through another box', () => {
    const doc = JSON.parse(readText('skill/evals/edit-add-risks/files/architecture.board'))
    doc.elements['a-x'] = { id: 'a-x', type: 'arrow', from: 's-web-app', to: 's-postgres', fromSide: 'right', toSide: 'left' }
    doc.pages[0].order.push('a-x')
    const file = join(mkdtempSync(join(tmpdir(), 'board-')), 'cross.board')
    writeFileSync(file, JSON.stringify(doc))
    const result = validate(file)
    expect(result.code).toBe(0)
    expect(result.out).toContain('/elements/a-x: runs through s-api-gateway')
  })

  it('keeps the SKILL.md reference list in step with the bundled files', () => {
    const md = readFileSync(root(`${SKILL_DIR}/SKILL.md`), 'utf8')
    for (const file of [...Object.keys(SKILL_COPIES), 'scripts/validate.py', 'scripts/boardkit.py']) expect(md).toContain(file)
  })
})
