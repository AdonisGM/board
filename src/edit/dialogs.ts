import { hrefKind } from '../format/links'
import { createDialog } from '../ui/dialog'
import { t } from '../ui/i18n'

// Small forms for things that need typing before they exist: a link's address
// and an embed's HTML.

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

export function askHtml(initial?: string): Promise<string | null> {
  const area = document.createElement('textarea')
  area.className = 'ui-field ui-field--code'
  area.value = initial ?? SAMPLE_HTML
  area.spellcheck = false
  area.rows = 12
  const { dialog, submit } = form(t.insert.htmlTitle, initial !== undefined ? t.insert.apply : t.insert.add, [area], t.insert.htmlNote)
  dialog.element.classList.add('ui-form--wide')
  return new Promise((resolve) => {
    let result: string | null = null
    submit.addEventListener('click', () => {
      result = area.value
      dialog.close()
    })
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        submit.click()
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
