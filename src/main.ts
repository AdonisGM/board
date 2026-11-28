import '@fontsource-variable/inter'
import './ui/styles/fonts.css'
import './ui/styles/tokens.css'
import './ui/styles/base.css'
import './render/board.css'
import './ui/styles/layout.css'
import './ui/styles/dialog.css'
import { camera, type Rect } from './model/camera'
import { TOOL_IDS, tools } from './model/tools'
import { mountViewport } from './render/viewport'
import { registerAbout } from './ui/about'
import { registerCommand } from './ui/commands'
import { disableNativeContextMenu } from './ui/context-menu'
import { installKeyboard } from './ui/keyboard'
import { mountLayout } from './ui/layout'
import { registerShortcutsHelp } from './ui/shortcuts-help'

// No elements yet, so there are no content bounds: centre and fit fall back to the origin.
const contentBounds = (): Rect | null => null

registerCommand('zoomIn', () => camera.zoomStep(1))
registerCommand('zoomOut', () => camera.zoomStep(-1))
registerCommand('zoomActual', () => camera.zoomToActual())
registerCommand('zoomFit', () => camera.fit(contentBounds()))
registerCommand('centerView', () => camera.centerOn(contentBounds()))
registerCommand('goBack', () => camera.back())
for (const id of TOOL_IDS) registerCommand(id, () => tools.set(id))

registerAbout()
registerShortcutsHelp()

disableNativeContextMenu()
mountViewport(document.body)
mountLayout(document.body)
installKeyboard()
