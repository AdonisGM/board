import type { Point } from '../geometry/bounds'
import type { Element } from '../format/types'
import { BPMN_EMBED_HTML } from '../format/embed-kinds'

// A BPMN diagram on the board, drawn in a frame by the viewer the app carries
// (render/embed.ts): an html element whose state holds the diagram's XML.

// `drawn`: the file says where everything goes; without that the viewer has nothing to draw (File › Import lays it out).
export type Bpmn = { xml: string; w: number; h: number; drawn: boolean }

// Worth reading as BPMN before parsing it: XML naming the BPMN model namespace.
export const looksLikeBpmn = (text: string): boolean =>
  text.trimStart().startsWith('<') && text.includes('http://www.omg.org/spec/BPMN/20100524/MODEL')

// The diagram and the size to give its frame, or null when the text is not a BPMN diagram.
export async function readBpmn(text: string): Promise<Bpmn | null> {
  if (!looksLikeBpmn(text)) return null
  const [{ parseXml }, { isBpmn, bpmnExtent }] = await Promise.all([import('../format/import/xml'), import('../format/import/bpmn')])
  const root = parseXml(text)
  if (!isBpmn(root)) return null
  // About the size the import draws it at, within reason; the viewer fits it to the frame.
  const drawn = bpmnExtent(root)
  const extent = drawn ?? { w: 600, h: 360 }
  const k = Math.min(1.5, 1500 / extent.w, 1000 / extent.h)
  // Room below for the viewer's bpmn.io mark.
  return { xml: text, w: Math.max(320, Math.round(extent.w * k)), h: Math.max(200, Math.round(extent.h * k) + 40), drawn: !!drawn }
}

export function bpmnElement(id: string, diagram: Bpmn, centre: Point, at: string): Element {
  return {
    id,
    type: 'html',
    x: Math.round(centre.x - diagram.w / 2),
    y: Math.round(centre.y - diagram.h / 2),
    w: diagram.w,
    h: diagram.h,
    html: BPMN_EMBED_HTML,
    state: { bpmn: diagram.xml },
    createdAt: at,
    updatedAt: at,
  }
}
