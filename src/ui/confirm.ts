import { createDialog } from './dialog'

export type Choice<T extends string> = { id: T; label: string; primary?: boolean }

// Asks a question in a small dialog. Resolves to the chosen id, or null when the
// dialog is dismissed with Escape, the close button or a click outside.
export function ask<T extends string>(title: string, body: string, choices: Choice<T>[]): Promise<T | null> {
  const dialog = createDialog(title, { className: 'ui-confirm', footer: true })
  const heading = document.createElement('h2')
  heading.className = 'ui-dialog-title'
  heading.textContent = title
  const text = document.createElement('p')
  text.className = 'ui-confirm-body'
  text.textContent = body
  dialog.body.append(heading, text)

  return new Promise((resolve) => {
    let result: T | null = null
    let primary: HTMLButtonElement | null = null
    for (const choice of choices) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = choice.primary ? 'ui-button ui-button--primary' : 'ui-button'
      button.textContent = choice.label
      button.addEventListener('click', () => {
        result = choice.id
        dialog.close()
      })
      if (choice.primary) primary = button
      dialog.footer!.append(button)
    }
    dialog.element.addEventListener(
      'close',
      () => {
        dialog.element.remove()
        resolve(result)
      },
      { once: true },
    )
    dialog.open()
    primary?.focus()
  })
}
