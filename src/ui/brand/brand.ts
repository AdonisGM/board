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
