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
import { closeDocument, currentBounds, documentStore, markDirty, newBoardDocument, noteChange, openDocument, pagesChanged, showPage } from './model/document'
import { TOOL_IDS, tools } from './model/tools'
import { selection } from './edit/selection'
import { registerEditCommands } from './edit/commands'
import { installBoardContext } from './edit/context'
import { registerExportCommands } from './edit/export'
import { installCreateTools } from './edit/create-tool'
import { mountOverlay } from './edit/overlay'
import { installSelectTool } from './edit/select-tool'
import { pickImages, setMeasure } from './edit/insert'
import { createPropertiesBar } from './edit/properties'
import { mountTextEditor } from './edit/text-editor'
import { editor } from './model/editor'
import { mountScene } from './render/scene'
import { mountViewport } from './render/viewport'
import { installDrafts, restoreDraft, scheduleDraft } from './storage/drafts'
import { installDrop, openExample, pickAndOpen } from './storage/open'
import { confirmDiscard, save, saveAs } from './storage/save'
import { installSizeEstimate } from './storage/size'
import { registerAbout } from './ui/about'
import { registerClaudeSkill } from './ui/claude-skill'
import { registerCommand, runCommand } from './ui/commands'
import { disableNativeContextMenu } from './ui/context-menu'
import { registerFileFormat } from './ui/file-format'
import { getLocale, t } from './ui/i18n'
import { installKeyboard } from './ui/keyboard'
import { mountLayout } from './ui/layout'
import { installPanelFading } from './ui/fade'
import { installLinks, setFlash } from './ui/links'
import { registerShortcutsHelp } from './ui/shortcuts-help'
import { registerViewCommands, view } from './ui/view-settings'
import { installErrorNotice } from './ui/crash'
import { installDiskWatch } from './storage/disk-watch'
import { installOffline } from './storage/offline'
import { registerPasswordCommand } from './storage/lock'
import { lockBoard } from './storage/lock-board'
import { installAutoLock } from './storage/auto-lock'

registerViewCommands()
registerCommand('zoomIn', () => camera.zoomStep(1))
registerCommand('zoomOut', () => camera.zoomStep(-1))
registerCommand('zoomActual', () => camera.zoomToActual())
registerCommand('zoomFit', () => camera.fit(currentBounds()))
registerCommand('centerView', () => camera.centerOn(currentBounds()))
registerCommand('goBack', () => camera.back())
registerCommand('open', () => void pickAndOpen())
registerCommand('import', () => void pickAndOpen('import'))
registerExportCommands()
registerCommand('openExample', () => void openExample())
registerCommand('save', () => void save())
registerCommand('saveAs', () => void saveAs())
registerPasswordCommand()
// A new board opens straight into renaming, so its first act is to get a name.
registerCommand('newBoard', async () => {
  if (!(await confirmDiscard())) return
  openDocument(newBoardDocument(t.viewer.untitled, t.viewer.firstPage))
  runCommand('rename')
})
// Before the open board goes from the page: lets go of what refers to it.
const letGo = () => {
  ;(document.activeElement as HTMLElement | null)?.blur?.()
  selection.clear()
  tools.set('toolSelect')
}
// File › Close Board: back to the start screen, asking first if there is work to save.
registerCommand('closeBoard', async () => {
  if (!documentStore.get().doc || !(await confirmDiscard())) return
  letGo()
  closeDocument()
})
registerCommand('lockBoard', () => void lockBoard(letGo))
for (const id of TOOL_IDS) registerCommand(id, () => tools.set(id))
registerAbout()
registerShortcutsHelp()
registerFileFormat()
registerClaudeSkill()

// The page's language follows the one picked in View › Language.
document.documentElement.lang = getLocale()
disableNativeContextMenu()
const viewport = mountViewport(document.body)
// An embed's saved state is part of the board but not an undo step, and it must
// not re-render the embed, so it is written straight onto the element.
const scene = mountScene(viewport.world, (el, state) => {
  const live = documentStore.get().doc?.board.elements[el.id]
  if (live?.type !== 'html') return
  live.state = state
  markDirty(true)
  scheduleDraft()
})
view.subscribe((s) => viewport.setGridVisible(s.grid))
viewport.setGridVisible(view.get().grid)
setFlash(scene.flash)
const overlay = mountOverlay(viewport.board)
const textEditor = mountTextEditor(viewport.board, scene)
installSelectTool(viewport.board, overlay, {
  editText: (id, cell) => textEditor.start(id, undefined, cell),
  measure: scene.measure,
  beginArrow: (id, e) => createTools.beginArrow(id, e),
})
installBoardContext(viewport.board)
const createTools = installCreateTools(viewport.board, {
  editText: (id, tx) => textEditor.start(id, tx),
  editExisting: (id) => textEditor.start(id),
  setTarget: overlay.setTarget,
  measure: scene.measure,
})
registerEditCommands(textEditor)
setMeasure(scene.measure)
// The Image tool asks for files straight away; the click or key that chose it allows the picker.
tools.subscribe((tool) => {
  if (tool !== 'toolImage') return
  const doc = documentStore.get().doc
  if (doc && !doc.readOnly) pickImages()
  // Switched back after the other listeners have seen this change, so none is left behind.
  else queueMicrotask(() => tools.set('toolSelect'))
})

// The editor works on the open board; undo returns to the page a change was made on.
let editing: unknown = null
documentStore.subscribe(() => {
  const doc = documentStore.get().doc
  viewport.board.dataset.editable = String(!!doc && !doc.readOnly)
  if (doc === editing) return
  editing = doc
  editor.setBoard(doc?.board ?? null)
})
editor.pageOf = () => documentStore.get().pageId
editor.onPage = (pageId) => showPage(pageId)
editor.subscribe((change) => {
  noteChange(change)
  if (change.pageList) pagesChanged()
})
installLinks(viewport.world)
mountLayout(document.body, {
  onSearchMatches: scene.setMatches,
  createProperties: (onVisible) => createPropertiesBar(scene.measure, onVisible),
})
installDrop(document.body)
installPanelFading(scene.covers)
documentStore.subscribe(() => {
  const title = documentStore.get().doc?.board.meta.title
  document.title = title ? `${title} · AdonisGM | Board` : 'AdonisGM | Board'
})
installKeyboard()
installDrafts()
installErrorNotice()
installOffline()
installDiskWatch()
installSizeEstimate()
installAutoLock(() => runCommand('lockBoard'))
void restoreDraft()

if (import.meta.env.DEV) {
  void import('./dev').then((dev) => dev.install(scene))
}
