import type { HtmlElement } from '../format/types'
import { boardInput } from './input'

// The CSP goes first in srcdoc so it covers everything after it, including the
// bridge. The frame has an opaque origin (no allow-same-origin), so it cannot
// reach the app, and the CSP stops it from reaching the network.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:"

// Inside the frame: the `board` API for the page, plus forwarding of zoom and
// pan gestures. Without it a pinch over an embed would zoom the whole browser
// page. A plain scroll stays in the page only when something there can scroll.
const BRIDGE = `<script>(()=>{
let state,ready=false;const waiting=[];
addEventListener('message',(e)=>{if(e.source!==parent||!e.data||e.data.type!=='board:state')return;state=e.data.state;ready=true;waiting.splice(0).forEach((fn)=>fn(state))});
window.board={load:()=>state,save:(value)=>{state=value;parent.postMessage({type:'board:save',state:value},'*')},onLoad:(fn)=>{ready?fn(state):waiting.push(fn)}};
const scrollable=(start,dx,dy)=>{for(let n=start;n&&n.nodeType===1;n=n.parentElement){const s=getComputedStyle(n),root=n===document.scrollingElement;
if(dy&&(root||/auto|scroll/.test(s.overflowY))&&n.scrollHeight>n.clientHeight+1&&(dy<0?n.scrollTop>0:n.scrollTop+n.clientHeight<n.scrollHeight-1))return true;
if(dx&&(root||/auto|scroll/.test(s.overflowX))&&n.scrollWidth>n.clientWidth+1&&(dx<0?n.scrollLeft>0:n.scrollLeft+n.clientWidth<n.scrollWidth-1))return true}return false};
addEventListener('wheel',(e)=>{if(!e.ctrlKey&&!e.metaKey&&scrollable(e.target,e.deltaX,e.deltaY))return;e.preventDefault();
parent.postMessage({type:'board:wheel',deltaX:e.deltaX,deltaY:e.deltaY,deltaMode:e.deltaMode,ctrlKey:e.ctrlKey,metaKey:e.metaKey,clientX:e.clientX,clientY:e.clientY,wheelDeltaY:e.wheelDeltaY||0},'*')},{passive:false});
for(const phase of['start','change','end'])addEventListener('gesture'+phase,(e)=>{e.preventDefault();parent.postMessage({type:'board:gesture',phase,scale:e.scale,clientX:e.clientX,clientY:e.clientY},'*')});
})()</script>`

type Frame = { el: HtmlElement; iframe: HTMLIFrameElement; onSave: (state: unknown) => void }
const frames = new Map<Window, Frame>()

const num = (v: unknown, limit = 1e5): number | null =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit ? v : null

// Frame coordinates are in the frame's own CSS pixels; the frame is scaled by the camera.
function toPage(iframe: HTMLIFrameElement, x: number, y: number) {
  const rect = iframe.getBoundingClientRect()
  const k = iframe.offsetWidth ? rect.width / iframe.offsetWidth : 1
  return { x: rect.left + x * k, y: rect.top + y * k }
}

// A message counts only if it comes from a frame we created and has the shape we expect.
window.addEventListener('message', (e) => {
  const source = e.source as Window | null
  const frame = source ? frames.get(source) : undefined
  const data = e.data as Record<string, unknown> | null
  if (!frame || typeof data !== 'object' || data === null) return

  if (data.type === 'board:save') {
    frame.onSave(data.state)
    return
  }
  const x = num(data.clientX)
  const y = num(data.clientY)
  if (x === null || y === null) return
  const at = toPage(frame.iframe, x, y)

  if (data.type === 'board:wheel') {
    const deltaX = num(data.deltaX, 5000)
    const deltaY = num(data.deltaY, 5000)
    const deltaMode = num(data.deltaMode, 2)
    if (deltaX === null || deltaY === null || deltaMode === null) return
    boardInput.wheel({
      deltaX,
      deltaY,
      deltaMode,
      ctrlKey: data.ctrlKey === true,
      metaKey: data.metaKey === true,
      clientX: at.x,
      clientY: at.y,
      wheelDeltaY: num(data.wheelDeltaY, 1e6) ?? undefined,
    })
  } else if (data.type === 'board:gesture') {
    const scale = num(data.scale, 100)
    if (scale === null || scale <= 0) return
    if (data.phase === 'start' || data.phase === 'change' || data.phase === 'end') boardInput.gesture(data.phase, scale, at.x, at.y)
  }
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
    frames.set(win, { el, iframe, onSave })
    // The frame's origin is opaque, so '*' is the only target origin that reaches it.
    win.postMessage({ type: 'board:state', state: el.state }, '*')
  })
  return iframe
}
