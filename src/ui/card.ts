// A layout card (dialogs, popovers): an optional header and footer that stay
// put, and a body between them that scrolls when its content is too long.
// Not to be confused with card elements on the board.

export type CardOptions = { header?: boolean; footer?: boolean; className?: string }
export type Card = { root: HTMLElement; header: HTMLElement | null; body: HTMLElement; footer: HTMLElement | null }

export function createCard(opts: CardOptions = {}): Card {
  const root = document.createElement('div')
  root.className = `ui-card ${opts.className ?? ''}`.trim()

  const header = opts.header ? document.createElement('header') : null
  if (header) header.className = 'ui-card-header'
  const body = document.createElement('div')
  body.className = 'ui-card-body'
  const footer = opts.footer ? document.createElement('footer') : null
  if (footer) footer.className = 'ui-card-footer'

  root.append(...[header, body, footer].filter((n): n is HTMLElement => n !== null))

  // Lines under the header and above the footer appear only while content is scrolled behind them.
  const edges = () => {
    root.classList.toggle('has-above', body.scrollTop > 0)
    root.classList.toggle('has-below', body.scrollTop + body.clientHeight < body.scrollHeight - 1)
  }
  body.addEventListener('scroll', edges, { passive: true })
  const resize = new ResizeObserver(edges)
  resize.observe(body)
  new MutationObserver(() => {
    for (const child of body.children) resize.observe(child)
    edges()
  }).observe(body, { childList: true })

  return { root, header, body, footer }
}
