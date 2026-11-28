import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './ui/styles/fonts.css'
import './ui/styles/tokens.css'
import './render/palette.css'
import './ui/styles/base.css'
import './render/board.css'
import './render/elements.css'
import './ui/styles/layout.css'
import './ui/styles/card.css'
import './ui/styles/dialog.css'
import './ui/styles/viewer.css'
import { camera } from './model/camera'
import { currentBounds, documentStore } from './model/document'
import { TOOL_IDS, tools } from './model/tools'
import { mountScene } from './render/scene'
import { mountViewport } from './render/viewport'
import { installDrop, openExample, pickAndOpen } from './storage/open'
import { registerAbout } from './ui/about'
import { registerClaudeSkill } from './ui/claude-skill'
import { registerCommand } from './ui/commands'
import { disableNativeContextMenu } from './ui/context-menu'
import { registerFileFormat } from './ui/file-format'
import { installKeyboard } from './ui/keyboard'
import { mountLayout } from './ui/layout'
import { installLinks, setFlash } from './ui/links'
import { registerShortcutsHelp } from './ui/shortcuts-help'
import { registerViewCommands, view } from './ui/view-settings'

registerViewCommands()
registerCommand('zoomIn', () => camera.zoomStep(1))
registerCommand('zoomOut', () => camera.zoomStep(-1))
registerCommand('zoomActual', () => camera.zoomToActual())
registerCommand('zoomFit', () => camera.fit(currentBounds()))
registerCommand('centerView', () => camera.centerOn(currentBounds()))
registerCommand('goBack', () => camera.back())
registerCommand('open', () => void pickAndOpen())
registerCommand('openExample', () => void openExample())
for (const id of TOOL_IDS) registerCommand(id, () => tools.set(id))
registerAbout()
registerShortcutsHelp()
registerFileFormat()
registerClaudeSkill()

disableNativeContextMenu()
const viewport = mountViewport(document.body)
// Embeds can save their state; the board is only held in memory until saving lands.
const scene = mountScene(viewport.world, (el, state) => {
  el.state = state
})
view.subscribe((s) => viewport.setGridVisible(s.grid))
viewport.setGridVisible(view.get().grid)
setFlash(scene.flash)
installLinks(viewport.world)
mountLayout(document.body, { onSearchMatches: scene.setMatches })
installDrop(document.body)
documentStore.subscribe(() => {
  const title = documentStore.get().doc?.board.meta.title
  document.title = title ? `${title} · AdonisGM | Board` : 'AdonisGM | Board'
})
installKeyboard()

if (import.meta.env.DEV) {
  void import('./dev').then((dev) => dev.install(scene))
}
