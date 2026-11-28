import { ArrowLeft, LocateFixed, Minus, Plus, Scan } from 'lucide'
import { t } from './i18n'
import { createDivider, createIconButton, setTooltip } from './widgets'

export function createNavbar(): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-navbar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t.navigation)

  const zoomLevel = document.createElement('button')
  zoomLevel.type = 'button'
  zoomLevel.className = 'ui-zoom-level'
  zoomLevel.dataset.command = 'zoomActual'
  zoomLevel.textContent = '100'
  setTooltip(zoomLevel, 'zoomActual')

  bar.setAttribute('aria-orientation', 'vertical')
  bar.append(
    createIconButton(ArrowLeft, 'goBack'),
    createDivider(),
    createIconButton(LocateFixed, 'centerView'),
    createIconButton(Scan, 'zoomFit'),
    createDivider(),
    createIconButton(Plus, 'zoomIn'),
    zoomLevel,
    createIconButton(Minus, 'zoomOut'),
  )
  return bar
}
