import { hrefKind } from '../format/links'
import { readBpmn, type Bpmn } from './bpmn-embed'
import { createDialog } from '../ui/dialog'
import { t } from '../ui/i18n'

// Small forms for things that need typing before they exist: a link's address
// and an embed's HTML or BPMN diagram.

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
  return { dialog, submit, error }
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

export type EmbedInput = { kind: 'html'; html: string } | { kind: 'bpmn'; diagram: Bpmn }

// An embed's content: a page of HTML, or a BPMN diagram's XML. Editing keeps the kind the embed has.
export function askEmbed(initial?: { kind: 'html' | 'bpmn'; text: string }): Promise<EmbedInput | null> {
  let kind = initial?.kind ?? 'html'
  const texts = { html: SAMPLE_HTML, bpmn: '', [kind]: initial?.text ?? (kind === 'html' ? SAMPLE_HTML : '') }
  const area = document.createElement('textarea')
  area.className = 'ui-field ui-field--code'
  area.spellcheck = false
  area.rows = 12
  const { dialog, submit, error } = form(t.insert.htmlTitle, initial ? t.insert.apply : t.insert.add, [area])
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

  const show = () => {
    const bpmn = kind === 'bpmn'
    heading.textContent = bpmn ? (initial ? t.insert.bpmnEditTitle : t.insert.bpmnTitle) : t.insert.htmlTitle
    dialog.element.setAttribute('aria-label', heading.textContent)
    note.textContent = bpmn ? t.insert.bpmnNote : t.insert.htmlNote
    area.value = texts[kind]
    area.placeholder = bpmn ? '<?xml version="1.0" encoding="UTF-8"?>\n<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" …>' : ''
    choose.hidden = !bpmn
    error.hidden = true
  }
  // A new embed picks its kind; one being edited stays what it is.
  if (!initial) {
    const kinds = document.createElement('div')
    kinds.className = 'ui-segmented ui-form-kinds'
    kinds.setAttribute('role', 'radiogroup')
    kinds.setAttribute('aria-label', t.insert.embedKind)
    const buttons = (['html', 'bpmn'] as const).map((k) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = k.toUpperCase()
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
    const done = async () => {
      if (kind === 'html') {
        result = { kind, html: area.value }
        dialog.close()
        return
      }
      const diagram = await readBpmn(area.value)
      if (!diagram || !diagram.drawn) {
        error.textContent = diagram ? t.insert.bpmnNoDrawing : t.insert.bpmnInvalid
        error.hidden = false
        area.focus()
        return
      }
      result = { kind, diagram }
      dialog.close()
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
        dialog.element.remove()
        resolve(result)
      },
      { once: true },
    )
    dialog.open()
    area.focus()
  })
}
