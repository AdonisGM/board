import { embedKind, latexOf } from '../format/embed-kinds'
import type { HtmlElement } from '../format/types'
import { t } from '../ui/i18n'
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

// A BPMN diagram or a formula (format/embed-kinds.ts) gets its viewer added
// here, so the file keeps no code and each is drawn by the current viewer.

// Script text inside <script>: the sequences that would end or confuse the element are written another way.
const inline = (code: string) => code.replace(/<\/script/gi, '\\x3C/script').replace(/<!--/g, '\\x3C!--')

// The viewer, loaded once and only when a diagram is shown.
let viewer: Promise<string> | null = null
function bpmnViewer(): Promise<string> {
  viewer ??= Promise.all([
    import('bpmn-js/dist/bpmn-viewer.production.min.js?raw'),
    import('bpmn-js/dist/assets/diagram-js.css?raw'),
    import('bpmn-js/dist/assets/bpmn-js.css?raw'),
  ]).then(
    ([js, diagramCss, bpmnCss]) =>
      `<style>${diagramCss.default}${bpmnCss.default}html,body{margin:0;height:100%;background:#fff;overflow:hidden}body>p:not(.board-embed-note){display:none}#diagram{position:absolute;inset:0}.board-embed-note{font:14px system-ui,sans-serif;color:#6b6b6b;margin:12px}</style>` +
      `<script>${inline(js.default)}</script>`,
  )
  return viewer
}

// Draws the diagram from the state, filling the frame with a margin, and fits it again when the frame changes size.
// The viewer's bpmn.io mark (its licence wants it in full view) gets a strip of its own below the diagram.
// A subprocess whose inside is drawn around it is open, though the file may not say so (Flowable leaves it out).
function bpmnMount(): string {
  const words = JSON.stringify({ empty: t.insert.bpmnEmpty, failed: t.insert.bpmnFailed, noDrawing: t.insert.bpmnNoDrawing })
  return `<script>(()=>{const words=${inline(words)};
const host=document.createElement('div');host.id='diagram';document.body.append(host);
const say=(text)=>{const p=document.createElement('p');p.className='board-embed-note';p.textContent=text;document.body.replaceChildren(p)};
let shown=null;
const fit=()=>{if(!shown)return;try{const c=shown.get('canvas');c.resized();const{inner,outer}=c.viewbox();if(!inner.width||!outer.width)return;
const mark=host.querySelector('.bjs-powered-by');const below=mark?host.getBoundingClientRect().bottom-mark.getBoundingClientRect().top+6:0;
const room=Math.max(1,outer.height-below),pad=16,w=inner.width+2*pad,h=inner.height+2*pad,k=Math.min(outer.width/w,room/h);
c.viewbox({x:inner.x-pad-(outer.width/k-w)/2,y:inner.y-pad-(room/k-h)/2,width:outer.width/k,height:outer.height/k})}catch{}};
board.onLoad(async(state)=>{const xml=state&&typeof state.bpmn==='string'?state.bpmn:'';if(!xml.trim())return say(words.empty);
try{const v=new BpmnJS({container:host});
v.on('import.parse.complete',({definitions})=>{for(const d of (definitions&&definitions.diagrams)||[]){const shapes=(d.plane&&d.plane.planeElement)||[];const drawn=new Set(shapes.map((s)=>s.bpmnElement));
for(const s of shapes){const el=s.bpmnElement;if(s.isExpanded===undefined&&el&&/SubProcess|Transaction/.test(el.$type)&&(el.flowElements||[]).some((f)=>drawn.has(f)))s.isExpanded=true}}});
await v.importXML(xml);shown=v;fit()}catch(e){const m=String(e&&e.message||e);say(/no diagram to display/i.test(m)?words.noDrawing:words.failed+' '+m)}});
addEventListener('resize',fit);
})()</script>`
}

// A formula, drawn by KaTeX in the app (render/latex.ts) and fitted to the frame.
function formulaPage(latex: string, max?: number): Promise<string> {
  const words = { empty: t.insert.latexEmpty, failed: t.insert.latexFailed }
  return import('./latex').then(async ({ latexPage, fitScript }) => `${await latexPage(latex, words)}${fitScript(max)}`)
}

// The formula being typed in the Embed dialog, as its frame will show it, no larger than `max` times its size.
const previews = new WeakMap<HTMLIFrameElement, number>()
export function previewFormula(iframe: HTMLIFrameElement, latex: string, max: number): void {
  iframe.setAttribute('sandbox', 'allow-scripts')
  iframe.setAttribute('csp', CSP)
  const turn = (previews.get(iframe) ?? 0) + 1
  previews.set(iframe, turn)
  void formulaPage(latex, max).then((page) => {
    if (previews.get(iframe) === turn) iframe.srcdoc = `<meta http-equiv="Content-Security-Policy" content="${CSP}">${page}`
  })
}

// What each frame was built from: moving or resizing it keeps the page inside running.
const built = new WeakMap<Element, { html: string; state: unknown }>()
export const showsSame = (node: Element, el: HtmlElement): boolean => {
  const from = built.get(node)
  return !!from && from.html === el.html && from.state === el.state
}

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
  const from = { html: el.html, state: el.state }
  built.set(iframe, from)
  const head = `<meta http-equiv="Content-Security-Policy" content="${CSP}">${BRIDGE}`
  const kind = embedKind(el)
  if (kind === 'bpmn') {
    iframe.title = 'BPMN diagram'
    void bpmnViewer().then(
      (lib) => (iframe.srcdoc = `${head}${lib}${el.html}${bpmnMount()}`),
      () => (iframe.srcdoc = `${head}${el.html}`),
    )
  } else if (kind === 'latex') {
    iframe.title = 'Formula'
    void formulaPage(latexOf(el)).then(
      (page) => (iframe.srcdoc = `${head}${el.html}${page}`),
      () => (iframe.srcdoc = `${head}${el.html}`),
    )
  } else {
    iframe.srcdoc = `${head}${el.html}`
  }
  const saved = (state: unknown) => {
    from.state = state
    onSave(state)
  }
  iframe.addEventListener('load', () => {
    const win = iframe.contentWindow
    if (!win) return
    for (const [w, f] of frames) if (f.el.id === el.id) frames.delete(w)
    frames.set(win, { el, iframe, onSave: saved })
    // The frame's origin is opaque, so '*' is the only target origin that reaches it.
    win.postMessage({ type: 'board:state', state: el.state }, '*')
  })
  return iframe
}
