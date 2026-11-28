import markSvg from './mark.svg?raw'

// Shape copied from @adonisgm/logo 0.1.0 (the React package Home uses). Re-copy if the logo changes.
export function createBrandMark(): HTMLElement {
  const el = document.createElement('span')
  el.className = 'ui-brand'
  el.setAttribute('role', 'img')
  el.setAttribute('aria-label', 'AdonisGM')
  el.innerHTML = markSvg
  return el
}

// Same lockup as Home's title bar: mark and wordmark, a thin bar, then the product name.
export function createBrandLockup(product: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'ui-lockup'

  const brand = document.createElement('span')
  brand.className = 'ui-lockup-brand'
  const mark = createBrandMark()
  mark.removeAttribute('role')
  mark.removeAttribute('aria-label')
  mark.setAttribute('aria-hidden', 'true')
  const word = document.createElement('span')
  word.className = 'ui-lockup-word'
  word.textContent = 'AdonisGM'
  brand.append(mark, word)

  const bar = document.createElement('span')
  bar.className = 'ui-lockup-bar'
  bar.setAttribute('aria-hidden', 'true')
  bar.textContent = '|'

  const name = document.createElement('span')
  name.className = 'ui-lockup-product'
  name.textContent = product

  el.append(brand, bar, name)
  return el
}
