import katex from 'katex'
import css from 'katex/dist/katex.min.css?raw'
import { FORMULA_MARGIN } from '../format/embed-kinds'

// Formulas, drawn by KaTeX in the app and shown in a frame (render/embed.ts).
// The frame may load nothing, so its fonts go in as data: addresses, and only
// the families the formula uses: a frame needs a fraction of KaTeX's 20 faces.
// This module is loaded only when a formula is shown or typed.

// The faces' files, built along with the app (and kept by it offline).
const FILES = import.meta.glob<string>('/node_modules/katex/dist/fonts/*.woff2', { query: '?url', import: 'default', eager: true })

// KaTeX's stylesheet, split into its faces and the rest.
type Face = { family: string; file: string; body: string }
const faces: Face[] = []
const rules = css.replace(/@font-face\{([^}]*)\}/g, (_, body: string) => {
  const family = /font-family:\s*["']?([\w-]+)/.exec(body)?.[1]
  const file = /url\(fonts\/([\w-]+\.woff2)\)/.exec(body)?.[1]
  if (family && file) faces.push({ family, file, body: body.replace(/;?\s*src:[^;]*/, '') })
  return ''
})

// The classes that call for each family. Main is the base font, set with the
// `font` shorthand, so it is always wanted.
const uses: { family: string; classes: string[] }[] = []
for (const [, selectors, body] of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const family = /font-family:\s*["']?([\w-]+)/.exec(body)?.[1]
  if (!family) continue
  for (const selector of selectors.split(','))
    uses.push({ family, classes: [...selector.matchAll(/\.([\w-]+)/g)].map((m) => m[1]).filter((c) => c !== 'katex') })
}

function familiesOf(html: string): Set<string> {
  // Should the stylesheet change shape, every family goes in.
  if (!uses.length) return new Set(faces.map((f) => f.family))
  const classes = new Set<string>()
  for (const [, list] of html.matchAll(/class="([^"]*)"/g)) for (const c of list.split(/\s+/)) classes.add(c)
  const wanted = new Set(['KaTeX_Main'])
  for (const use of uses) if (use.classes.length && use.classes.every((c) => classes.has(c))) wanted.add(use.family)
  return wanted
}

const fonts = new Map<string, Promise<string>>()
function dataUrl(file: string): Promise<string> {
  let url = fonts.get(file)
  if (!url) {
    const src = FILES[`/node_modules/katex/dist/fonts/${file}`]
    url = src
      ? fetch(src)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
          .then(
            (bytes) =>
              new Promise<string>((resolve, reject) => {
                const reader = new FileReader()
                reader.onload = () => resolve(String(reader.result))
                reader.onerror = () => reject(reader.error)
                reader.readAsDataURL(new Blob([bytes], { type: 'font/woff2' }))
              }),
          )
      : Promise.resolve('')
    // A face that could not be read is tried again next time; the formula shows meanwhile in the fallback font.
    url = url.catch(() => {
      fonts.delete(file)
      return ''
    })
    fonts.set(file, url)
  }
  return url
}

// The formula as HTML, or a ParseError. Macros a formula defines stay in it.
export function renderLatex(latex: string): string {
  return katex.renderToString(latex, {
    displayMode: true,
    throwOnError: true,
    trust: false,
    strict: 'ignore',
    macros: {},
    maxSize: 50,
    maxExpand: 1000,
  })
}

export const latexError = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^KaTeX parse error:\s*/, '')

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ENTITIES[c])

const LAYOUT =
  'html,body{margin:0;height:100%;background:#fff;color:#1f1f1f;overflow:hidden}body>p:not(.board-embed-note){display:none}' +
  '#formula{position:absolute;left:50%;top:50%;width:max-content;transform-origin:0 0;transform:translate(-50%,-50%)}#formula .katex-display{margin:0}' +
  '.board-embed-note{font:14px system-ui,sans-serif;color:#6b6b6b;margin:12px}'

// What a frame shows for a formula: the stylesheet with the faces it uses and
// the formula in #formula, or a line saying why there is none.
export async function latexPage(latex: string, words: { empty: string; failed: string }): Promise<string> {
  const say = (text: string) => `<style>${LAYOUT}</style><p class="board-embed-note">${escape(text)}</p>`
  if (!latex.trim()) return say(words.empty)
  let html: string
  try {
    html = renderLatex(latex)
  } catch (e) {
    return say(`${words.failed} ${latexError(e)}`)
  }
  const wanted = familiesOf(html)
  const declared = await Promise.all(
    faces.filter((f) => wanted.has(f.family)).map(async (f) => {
      const url = await dataUrl(f.file)
      return url ? `@font-face{${f.body};src:url(${url}) format("woff2")}` : ''
    }),
  )
  return `<style>${declared.join('')}${rules}${LAYOUT}</style><div id="formula">${html}</div>`
}

// Fits #formula into the frame with a margin, no larger than `max` times its size, again whenever the frame changes size.
export const fitScript = (max = Infinity) =>
  `<script>(()=>{const m=document.getElementById('formula');if(!m)return;const fit=()=>{const w=m.offsetWidth,h=m.offsetHeight;if(!w||!h)return;` +
  `const k=Math.max(0.01,Math.min(${Number.isFinite(max) ? max : 'Infinity'},(innerWidth-${2 * FORMULA_MARGIN})/w,(innerHeight-${2 * FORMULA_MARGIN})/h));` +
  `m.style.transform='scale('+k+') translate(-50%,-50%)'};fit();document.fonts.ready.then(fit);addEventListener('resize',fit)})()</script>`

// The formula's own size, in the frame's pixels before it is fitted, laid out
// with its fonts in a hidden frame that runs no script. Null if it has none.
export async function measureLatex(latex: string): Promise<{ w: number; h: number } | null> {
  const page = await latexPage(latex, { empty: '', failed: '' })
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:4000px;height:2000px;border:0;visibility:hidden;pointer-events:none'
  const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))
  frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">${page}`
  document.body.append(frame)
  try {
    await loaded
    const doc = frame.contentDocument
    const box = doc?.getElementById('formula')
    if (!doc || !box) return null
    // Laying it out starts the fonts loading; the size counts once they are in.
    void box.offsetWidth
    await doc.fonts.ready
    const w = box.offsetWidth
    const h = box.offsetHeight
    return w && h ? { w, h } : null
  } finally {
    frame.remove()
  }
}
