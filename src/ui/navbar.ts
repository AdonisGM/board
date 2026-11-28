import { ArrowLeft, LocateFixed, Minus, Plus, Scan } from 'lucide'
import { camera } from '../model/camera'
import { runCommand } from './commands'
import { t } from './i18n'
import { createDivider, createIconButton, setTooltip } from './widgets'
import { own } from './scope'

export function createNavbar(): HTMLElement {
  const bar = document.createElement('div')
  bar.className = 'ui-navbar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', t.navigation)

  const zoomLevel = document.createElement('button')
  zoomLevel.type = 'button'
  zoomLevel.className = 'ui-zoom-level'
  zoomLevel.dataset.command = 'zoomActual'
  zoomLevel.addEventListener('click', () => runCommand('zoomActual'))
  setTooltip(zoomLevel, 'zoomActual')

  const back = createIconButton(ArrowLeft, 'goBack')

  // aria-disabled rather than disabled, so the tooltip still explains the button.
  const sync = () => {
    zoomLevel.textContent = String(Math.round(camera.get().z * 100))
    back.setAttribute('aria-disabled', String(!camera.canGoBack))
  }
  sync()
  own(camera.subscribe(sync))

  bar.setAttribute('aria-orientation', 'vertical')
  bar.append(
    back,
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
