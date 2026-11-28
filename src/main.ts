import '@fontsource-variable/inter'
import './ui/styles/tokens.css'
import './ui/styles/base.css'
import './ui/styles/layout.css'
import { disableNativeContextMenu } from './ui/context-menu'
import { mountLayout } from './ui/layout'

disableNativeContextMenu()
mountLayout(document.body)
