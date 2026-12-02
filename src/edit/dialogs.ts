import { hrefKind } from '../format/links'
import { previewFormula } from '../render/embed'
import { readBpmn, type Bpmn } from './bpmn-embed'
import { FORMULA_SCALE, readLatex, stripDelimiters, type Formula } from './latex-embed'
import { createDialog } from '../ui/dialog'
import { t } from '../ui/i18n'

// Small forms for things that need typing before they exist: a link's address
// and an embed's HTML, BPMN diagram or formula.

function form(title: string, submitLabel: string, fields: HTMLElement[], note?: string) {
  const dialog = createDialog(title, { className: 'ui-confirm ui-form', footer: true })
  const heading = document.createElement('h2')
  heading.className = 'ui-dialog-title'
  heading.textContent = title
  dialog.body.append(heading, ...fields)
  const error = document.createElement('p')
  error.className = 'ui-form-error'
  error.hidden = true
  dialog.body.append(error)
  if (note) {
    const p = document.createElement('p')
    p.className = 'ui-confirm-body'
    p.textContent = note
    dialog.body.append(p)
  }
  const cancel = document.createElement('button')
  cancel.type = 'button'
  cancel.className = 'ui-button'
  cancel.textContent = t.save.cancel
  cancel.addEventListener('click', () => dialog.close())
  const submit = document.createElement('button')
  submit.type = 'button'
  submit.className = 'ui-button ui-button--primary'
  submit.textContent = submitLabel
  dialog.footer!.append(cancel, submit)
  return { dialog, submit, error, cancel }
}

function input(placeholder: string, value = ''): HTMLInputElement {
  const el = document.createElement('input')
  el.className = 'ui-field'
  el.placeholder = placeholder
  el.value = value
  el.spellcheck = false
  return el
}

export type LinkInput = { href: string; title: string }

export function askLink(initial?: LinkInput): Promise<LinkInput | null> {
  const href = input(t.insert.linkPlaceholder, initial?.href ?? '')
  const title = input(t.insert.linkName, initial?.title ?? '')
  const { dialog, submit, error } = form(initial ? t.insert.linkEditTitle : t.insert.linkTitle, initial ? t.insert.apply : t.insert.add, [href, title])
  return new Promise((resolve) => {
    let result: LinkInput | null = null
    const done = () => {
      let value = href.value.trim()
      // A bare domain is taken as a web address.
      if (value && !value.startsWith('#') && !/^[a-z][a-z0-9+.-]*:/i.test(value)) value = `https://${value}`
      if (hrefKind(value) === 'unsafe') {
        error.textContent = t.insert.linkInvalid
        error.hidden = false
        href.focus()
        return
      }
      result = { href: value, title: title.value.trim() }
      dialog.close()
    }
    submit.addEventListener('click', done)
    for (const field of [href, title])
      field.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault()
          done()
        }
      })
    dialog.element.addEventListener(
      'close',
      () => {
        dialog.element.remove()
        resolve(result)
      },
      { once: true },
    )
    dialog.open()
    href.focus()
  })
}

const SAMPLE_HTML = `<button id="b">Clicked 0 times</button>
<script>
  let n = 0
  board.onLoad((state) => { n = state?.n ?? 0; show() })
  document.getElementById('b').onclick = () => { n++; board.save({ n }); show() }
  function show() { document.getElementById('b').textContent = 'Clicked ' + n + ' times' }
</script>`

export type EmbedType = 'html' | 'bpmn' | 'latex'
export type EmbedInput = { kind: 'html'; html: string } | { kind: 'bpmn'; diagram: Bpmn } | { kind: 'latex'; formula: Formula }

const KIND_NAMES: Record<EmbedType, string> = { html: 'HTML', bpmn: 'BPMN', latex: 'LaTeX' }

// An embed's content: a page of HTML, a BPMN diagram's XML or a formula in LaTeX. Editing keeps the kind the embed has.
export function askEmbed(initial?: { kind: EmbedType; text: string }): Promise<EmbedInput | null> {
  let kind: EmbedType = initial?.kind ?? 'html'
  const texts: Record<EmbedType, string> = { html: SAMPLE_HTML, bpmn: '', latex: '' }
  if (initial) texts[initial.kind] = initial.text
  const area = document.createElement('textarea')
  area.className = 'ui-field ui-field--code'
  area.spellcheck = false
  area.rows = 12
  // A formula as it will be drawn, while it is typed.
  const preview = document.createElement('iframe')
  preview.className = 'ui-form-preview'
  preview.title = t.insert.latexPreview
  preview.tabIndex = -1
  const { dialog, submit, error } = form(t.insert.htmlTitle, initial ? t.insert.apply : t.insert.add, [area, preview])
  dialog.element.classList.add('ui-form--wide')
  const heading = dialog.body.querySelector('.ui-dialog-title')!
  const note = document.createElement('p')
  note.className = 'ui-confirm-body'
  dialog.body.append(note)

  // A .bpmn file read into the box.
  const choose = document.createElement('button')
  choose.type = 'button'
  choose.className = 'ui-button ui-form-file'
  choose.textContent = t.insert.chooseFile
  choose.addEventListener('click', () => {
    const picker = document.createElement('input')
    picker.type = 'file'
    picker.accept = '.bpmn,.xml'
    picker.addEventListener('change', async () => {
      const file = picker.files?.[0]
      if (!file) return
      area.value = await file.text()
      error.hidden = true
      area.focus()
    })
    picker.click()
  })
  dialog.footer!.prepend(choose)

  // The preview follows the typing; a formula KaTeX cannot read says why and keeps the last one drawn.
  let typing = 0
  const redraw = async () => {
    if (kind !== 'latex') return
    const turn = ++typing
    const latex = stripDelimiters(area.value)
    const { renderLatex, latexError } = await import('../render/latex')
    if (turn !== typing || kind !== 'latex') return
    let problem = ''
    try {
      if (latex) renderLatex(latex)
    } catch (e) {
      problem = `${t.insert.latexInvalid} ${latexError(e)}`
    }
    error.textContent = problem
    error.hidden = !problem
    if (!problem) previewFormula(preview, latex, FORMULA_SCALE)
  }
  let pending = 0
  area.addEventListener('input', () => {
    clearTimeout(pending)
    pending = window.setTimeout(() => void redraw(), 150)
  })

  const titles: Record<EmbedType, string> = {
    html: t.insert.htmlTitle,
    bpmn: initial ? t.insert.bpmnEditTitle : t.insert.bpmnTitle,
    latex: initial ? t.insert.latexEditTitle : t.insert.latexTitle,
  }
  const notes: Record<EmbedType, string> = { html: t.insert.htmlNote, bpmn: t.insert.bpmnNote, latex: t.insert.latexNote }
  const placeholders: Record<EmbedType, string> = {
    html: '',
    bpmn: '<?xml version="1.0" encoding="UTF-8"?>\n<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" …>',
    latex: '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
  }
  const show = () => {
    heading.textContent = titles[kind]
    dialog.element.setAttribute('aria-label', heading.textContent)
    dialog.element.dataset.kind = kind
    note.textContent = notes[kind]
    area.value = texts[kind]
    area.placeholder = placeholders[kind]
    choose.hidden = kind !== 'bpmn'
    preview.hidden = kind !== 'latex'
    error.hidden = true
    void redraw()
  }
  // A new embed picks its kind; one being edited stays what it is.
  if (!initial) {
    const kinds = document.createElement('div')
    kinds.className = 'ui-segmented ui-form-kinds'
    kinds.setAttribute('role', 'radiogroup')
    kinds.setAttribute('aria-label', t.insert.embedKind)
    const buttons = (['html', 'bpmn', 'latex'] as const).map((k) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = KIND_NAMES[k]
      b.dataset.kind = k
      b.setAttribute('role', 'radio')
      b.setAttribute('aria-checked', String(k === kind))
      b.addEventListener('click', () => {
        texts[kind] = area.value
        kind = k
        for (const other of buttons) other.setAttribute('aria-checked', String(other.dataset.kind === k))
        show()
        area.focus()
      })
      return b
    })
    kinds.append(...buttons)
    heading.after(kinds)
  }
  show()

  return new Promise((resolve) => {
    let result: EmbedInput | null = null
    const fail = (text: string) => {
      error.textContent = text
      error.hidden = false
      area.focus()
    }
    const done = async () => {
      if (kind === 'html') {
        result = { kind, html: area.value }
        dialog.close()
      } else if (kind === 'bpmn') {
        const diagram = await readBpmn(area.value)
        if (!diagram || !diagram.drawn) return fail(diagram ? t.insert.bpmnNoDrawing : t.insert.bpmnInvalid)
        result = { kind, diagram }
        dialog.close()
      } else {
        const read = await readLatex(area.value)
        if ('error' in read) return fail(read.error)
        result = { kind, formula: read.formula }
        dialog.close()
      }
    }
    submit.addEventListener('click', () => void done())
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        void done()
      }
    })
    dialog.element.addEventListener(
      'close',
      () => {
        clearTimeout(pending)
        dialog.element.remove()
        resolve(result)
      },
      { once: true },
    )
    dialog.open()
    area.focus()
  })
}

export type PasswordOptions = {
  title: string
  note: string
  submit: string
  // A new password: typed twice, and at least this long.
  repeat?: { minLength: number }
  // Says what is wrong with the password, or null to take it. The dialog waits, busy, while it runs.
  check: (password: string) => Promise<string | null>
  // Another way out, at the start of the footer.
  other?: { label: string; run: () => void }
  // A lock screen: no cancelling, and it covers the app until the password or the other way out.
  fixed?: boolean
}

function passwordField(label: string, autocomplete: string): HTMLInputElement {
  const el = input(label)
  el.type = 'password'
  el.autocomplete = autocomplete as AutoFill
  el.setAttribute('aria-label', label)
  return el
}

// A password, to lock a board or to open one. Resolves to null when cancelled.
export function askPassword(options: PasswordOptions): Promise<string | null> {
  const fresh = !!options.repeat
  const first = passwordField(fresh ? t.lock.newPassword : t.lock.password, fresh ? 'new-password' : 'current-password')
  const second = fresh ? passwordField(t.lock.repeat, 'new-password') : null
  const { dialog, submit, error, cancel } = form(options.title, options.submit, second ? [first, second] : [first], options.note)
  dialog.element.classList.add('ui-form--password')
  if (options.fixed) {
    dialog.element.classList.add('ui-form--locked')
    cancel.remove()
    dialog.element.querySelector('.ui-dialog-close')?.remove()
    dialog.element.addEventListener('cancel', (e) => e.preventDefault())
  }
  return new Promise((resolve) => {
    let result: string | null = null
    let busy = false
    let closed = false
    // Set before the dialog closes itself; any other closing (Escape, the backdrop) is undone on a lock screen.
    let finished = false
    const fail = (text: string, field: HTMLInputElement) => {
      error.textContent = text
      error.hidden = false
      field.focus()
      field.select()
    }
    const done = async () => {
      if (busy) return
      const password = first.value
      if (options.repeat && password.length < options.repeat.minLength) return fail(t.lock.tooShort, first)
      if (second && second.value !== password) return fail(t.lock.mismatch, second)
      if (!password) return first.focus()
      busy = true
      submit.disabled = true
      dialog.element.setAttribute('aria-busy', 'true')
      const problem = await options.check(password).catch(() => t.lock.damaged)
      busy = false
      submit.disabled = false
      dialog.element.removeAttribute('aria-busy')
      if (closed) return
      if (problem) return fail(problem, first)
      result = password
      finished = true
      dialog.close()
    }
    if (options.other) {
      const other = document.createElement('button')
      other.type = 'button'
      other.className = 'ui-button ui-form-file'
      other.textContent = options.other.label
      other.addEventListener('click', () => {
        if (busy) return
        finished = true
        dialog.close()
        options.other!.run()
      })
      dialog.footer!.prepend(other)
    }
    submit.addEventListener('click', () => void done())
    for (const field of second ? [first, second] : [first])
      field.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault()
          void done()
        }
      })
    const onClose = () => {
      if (options.fixed && !finished) {
        dialog.element.showModal()
        first.focus()
        return
      }
      dialog.element.removeEventListener('close', onClose)
      closed = true
      dialog.element.remove()
      resolve(result)
    }
    dialog.element.addEventListener('close', onClose)
    dialog.open()
    first.focus()
  })
}
