import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { unzipSync } from 'fflate'
import { SKILL_COPIES, SKILL_DIR, SKILL_NAME, skillZip } from '../tools/skill.ts'
import { readText, root, showcase } from './format/helpers'
import { BPMN_EMBED_HTML, LATEX_EMBED_HTML, embedKind, latexOf } from '../src/format/embed-kinds'
import type { HtmlElement } from '../src/format/types'
import { loadBoard } from '../src/format/validate'
import { encodeBoardFile } from '../src/format/codec'
import { encrypt, newSeal } from '../src/format/crypt'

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

  it.skipIf(!python)('boardkit writes formulas and BPMN diagrams as the app shows them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'board-'))
    const script = join(dir, 'make.py')
    writeFileSync(
      script,
      [
        'import sys',
        'sys.dont_write_bytecode = True',
        `sys.path.insert(0, ${JSON.stringify(root(`${SKILL_DIR}/scripts`))})`,
        'from boardkit import Board',
        'b = Board("Maths")',
        'p = b.pages[0]',
        'p.formula(r"\\frac{a}{b} + \\sqrt{x^2+1} = \\sum_{k=1}^{n} k", 0, 0, id="h-wide")',
        'p.formula("$$ E = mc^2 $$", 0, 144, id="h-energy")',
        `p.bpmn(open(${JSON.stringify(root('test/format/fixtures/order.bpmn'))}, encoding="utf-8").read(), 0, 288, id="h-order")`,
        // Written without r, as is easy to do: a form feed and a backspace where \\f and \\b were meant.
        'for bad in ("\\frac{a}{b}", "\\beta + 1"):',
        '    try:',
        '        p.formula(bad, 0, 0)',
        '    except ValueError as e:',
        '        print("refused:", e)',
        'try:',
        '    p.bpmn(\'<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><process id="p"/></definitions>\', 0, 0)',
        'except ValueError as e:',
        '    print("refused:", e)',
        `b.save(${JSON.stringify(join(dir, 'maths.board'))})`,
      ].join('\n'),
    )
    const out = execFileSync('python3', [script], { encoding: 'utf8' })
    expect(out.match(/refused: the formula holds a control character/g)).toHaveLength(2)
    expect(out).toContain('refused: this BPMN file has no drawing')
    expect(out.trim().split('\n').at(-1)).toBe('OK: 3 elements on 1 page')

    const result = loadBoard(JSON.parse(readFileSync(join(dir, 'maths.board'), 'utf8')))
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.issues).toEqual([])
    const el = (id: string) => result.board.elements[id] as HtmlElement
    // The very page the app writes, so the app draws them with its viewers.
    expect(el('h-wide').html).toBe(LATEX_EMBED_HTML)
    expect(el('h-order').html).toBe(BPMN_EMBED_HTML)
    expect(embedKind(el('h-wide'))).toBe('latex')
    expect(latexOf(el('h-energy'))).toBe('E = mc^2')
    expect(el('h-wide').w / el('h-wide').h).toBeGreaterThan(2.5)
    expect(el('h-order').state).toEqual({ bpmn: readText('test/format/fixtures/order.bpmn') })
    expect(el('h-order').w / el('h-order').h).toBeGreaterThan(1.5)
  })

  it.skipIf(!python)('boardkit puts a formula inside a table cell, in a row tall enough for it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'board-'))
    const script = join(dir, 'make.py')
    writeFileSync(
      script,
      [
        'import sys',
        'sys.dont_write_bytecode = True',
        `sys.path.insert(0, ${JSON.stringify(root(`${SKILL_DIR}/scripts`))})`,
        'from boardkit import Board',
        'b = Board("Formulas")',
        'p = b.pages[0]',
        't = p.table([["Name", "Formula"], ["Sum", ""], ["Note", "text"]], 0, 0, col_widths=[144, 240], row_heights=[None, 72], id="tb")',
        'p.formula_in_cell(r"S = \\sum_{k=1}^{n} k", t, 1, 1, id="h-sum")',
        // A cell smaller than the formula shrinks it to fit.
        't2 = p.table([["Name", "Formula"], ["Wide", ""]], 0, 240, col_widths=[144, 96], id="tb2")',
        'p.formula_in_cell(r"\\frac{a}{b} + \\sqrt{x^2+1} = \\sum_{k=1}^{n} k", t2, 1, 1, id="h-wide")',
        `b.save(${JSON.stringify(join(dir, 'cells.board'))})`,
      ].join('\n'),
    )
    // Inside an empty cell, a formula is neither an overlap nor off the grid.
    expect(execFileSync('python3', [script], { encoding: 'utf8' }).trim().split('\n').at(-1)).toBe('OK: 4 elements on 1 page')
    const board = JSON.parse(readFileSync(join(dir, 'cells.board'), 'utf8'))
    const table = board.elements.tb
    expect(table.rows.r1.h).toBe(72)
    expect(table.rows.r0.h).toBeUndefined()
    expect(table.h).toBe(36 + 72 + 36)
    const inside = (id: string, cell: { x: number; y: number; w: number; h: number }) => {
      const f = board.elements[id]
      expect(f.x).toBeGreaterThanOrEqual(cell.x)
      expect(f.y).toBeGreaterThanOrEqual(cell.y)
      expect(f.x + f.w).toBeLessThanOrEqual(cell.x + cell.w)
      expect(f.y + f.h).toBeLessThanOrEqual(cell.y + cell.h)
      // Centred in it.
      expect(f.x + f.w / 2).toBeCloseTo(cell.x + cell.w / 2, 0)
      expect(f.y + f.h / 2).toBeCloseTo(cell.y + cell.h / 2, 0)
    }
    inside('h-sum', { x: 144, y: 36, w: 240, h: 72 })
    inside('h-wide', { x: 144, y: 276, w: 96, h: 36 })

    // A formula over a cell that has text, or reaching past its cell, still overlaps the table.
    board.elements['h-sum'].y = 108
    board.elements['h-wide'].x = 100
    writeFileSync(join(dir, 'cells.board'), JSON.stringify(board))
    const result = validate(join(dir, 'cells.board'))
    expect(result.out).toContain('/elements/tb: overlaps h-sum')
    expect(result.out).toContain('/elements/tb2: overlaps h-wide')
  })

  it.skipIf(!python)('validate.py warns about LaTeX broken by single backslashes and embeds that do not show their state', () => {
    const doc = showcase()
    const mark = LATEX_EMBED_HTML
    const embeds: [string, string, unknown][] = [
      ['h-feed', mark, { latex: '\x0crac{a}{b}' }],
      ['h-tab', mark, { latex: '\theta + 1' }],
      ['h-break', mark, { latex: 'f(x) = \nabla g' }],
      ['h-dollars', mark, { latex: '$$x^2$$' }],
      ['h-document', mark, { latex: '\\usepackage{amsmath} x' }],
      ['h-unmarked', '<p>x</p>', { latex: 'x' }],
      ['h-empty', mark, {}],
      ['h-undrawn', BPMN_EMBED_HTML, { bpmn: '<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"/>' }],
      ['h-fine', mark, { latex: '\\begin{aligned} a &= b \\\\\nu &= c \\end{aligned}' }],
    ]
    embeds.forEach(([id, html, state], i) => {
      doc.elements[id] = { id, type: 'html', x: 2400 + (i % 3) * 360, y: (Math.floor(i / 3)) * 240, w: 288, h: 168, html, state }
      doc.pages[0].order.push(id)
    })
    const file = join(mkdtempSync(join(tmpdir(), 'board-')), 'formulas.board')
    writeFileSync(file, JSON.stringify(doc))
    const result = validate(file)
    expect(result.code).toBe(0)
    const warned = (where: string) => result.out.split('\n').find((line) => line.startsWith(`warning ${where}: `))
    for (const [where, words] of [
      ['/elements/h-feed/state/latex', 'control character'],
      ['/elements/h-tab/state/latex', 'tab where \\theta was meant'],
      ['/elements/h-break/state/latex', 'line break where \\nabla was meant'],
      ['/elements/h-dollars/state/latex', 'leave out the $$'],
      ['/elements/h-document/state/latex', 'KaTeX draws math only'],
      ['/elements/h-unmarked/html', 'state.latex is shown only when html holds the latex mark'],
      ['/elements/h-empty/state', 'missing or empty'],
      ['/elements/h-undrawn/state/bpmn', 'has no drawing'],
    ])
      expect(warned(where), where).toContain(words)
    // A line of an aligned formula that starts with u is meant.
    expect(result.out).not.toContain('h-fine')
  })

  it.skipIf(!python)('a board locked with a password is reported as such, not as broken JSON', async () => {
    const { bytes } = await encodeBoardFile(showcase(), {})
    const dir = mkdtempSync(join(tmpdir(), 'board-'))
    const file = join(dir, 'locked.board')
    writeFileSync(file, await encrypt(bytes, await newSeal('secret password', 1000)))
    const result = validate(file)
    expect(result.code).toBe(1)
    expect(result.out).toContain('error   /: this board is locked with a password')
    expect(result.out).toContain('Remove password')
    expect(result.out).not.toContain('JSON')
    const script = join(dir, 'load.py')
    writeFileSync(
      script,
      [
        'import sys',
        'sys.dont_write_bytecode = True',
        `sys.path.insert(0, ${JSON.stringify(root(`${SKILL_DIR}/scripts`))})`,
        'from boardkit import Board',
        'try:',
        `    Board.load(${JSON.stringify(file)})`,
        'except ValueError as e:',
        '    print("refused:", e)',
      ].join('\n'),
    )
    expect(execFileSync('python3', [script], { encoding: 'utf8' })).toContain('refused: this board is locked with a password')
  })

  it('keeps the SKILL.md reference list in step with the bundled files', () => {
    const md = readFileSync(root(`${SKILL_DIR}/SKILL.md`), 'utf8')
    for (const file of [...Object.keys(SKILL_COPIES), 'scripts/validate.py', 'scripts/boardkit.py']) expect(md).toContain(file)
  })
})
