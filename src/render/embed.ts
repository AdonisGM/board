import type { HtmlElement } from '../format/types'

// The CSP goes first in srcdoc so it covers everything after it, including the
// bridge. The frame has an opaque origin (no allow-same-origin), so it cannot
// reach the app, and the CSP stops it from reaching the network.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"

const BRIDGE = `<script>window.board=(()=>{let state,ready=false;const waiting=[];addEventListener('message',(e)=>{if(e.source!==parent||!e.data||e.data.type!=='board:state')return;state=e.data.state;ready=true;waiting.splice(0).forEach((fn)=>fn(state))});return{load:()=>state,save:(value)=>{state=value;parent.postMessage({type:'board:save',state:value},'*')},onLoad:(fn)=>{ready?fn(state):waiting.push(fn)}}})()</script>`

type Frame = { el: HtmlElement; onSave: (state: unknown) => void }
const frames = new Map<Window, Frame>()

// The message has to come from the frame we created, with the shape we expect.
window.addEventListener('message', (e) => {
  const source = e.source as Window | null
  const frame = source ? frames.get(source) : undefined
  if (!frame || typeof e.data !== 'object' || e.data === null || e.data.type !== 'board:save') return
  frame.onSave(e.data.state)
})

export function createEmbed(el: HtmlElement, onSave: (state: unknown) => void): HTMLIFrameElement {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.setAttribute('csp', CSP)
  iframe.setAttribute('referrerpolicy', 'no-referrer')
  iframe.setAttribute('loading', 'lazy')
  iframe.title = 'Embedded page'
  iframe.srcdoc = `<meta http-equiv="Content-Security-Policy" content="${CSP}">${BRIDGE}${el.html}`
  iframe.addEventListener('load', () => {
    const win = iframe.contentWindow
    if (!win) return
    for (const [w, f] of frames) if (f.el.id === el.id) frames.delete(w)
    frames.set(win, { el, onSave })
    // The frame's origin is opaque, so '*' is the only target origin that reaches it.
    win.postMessage({ type: 'board:state', state: el.state }, '*')
  })
  return iframe
}
