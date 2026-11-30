import { SECTION_TITLE_BAND } from '../../geometry/bounds'
import { hexColor, idMaker, parentsFirst, type RawBoard, type RawElement } from './shared'
import { child, descendants, type XmlElement } from './xml'
import { FORMAT_VERSION } from '../version'

// BPMN 2.0 process diagrams, as Flowable, Camunda, bpmn.io and other modellers
// save them. Each diagram in the file becomes a page, drawn where the file draws
// it: tasks, events, gateways, data and annotations become shapes, pools, lanes
// and expanded subprocesses become sections, and flows become arrows between
// them. A file without diagram information is laid out left to right.

const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL'

// BPMN tools draw at about two thirds of the board's own sizes (a task is 100 × 80, a board shape 192 × 96).
const SCALE = 1.5
// How far an arrow leaves its box before it may turn (STUB in arrow-route.ts).
const STUB = 24

export const isBpmn = (root: XmlElement | null): root is XmlElement =>
  root?.name === 'definitions' && Object.entries(root.attrs).some(([k, v]) => (k === 'xmlns' || k.startsWith('xmlns:')) && v === MODEL)

type Rect = { x: number; y: number; w: number; h: number }
type Pt = [number, number]
type Side = 'top' | 'right' | 'bottom' | 'left'
type Shape = { ref: XmlElement; rect: Rect; label?: Rect; expanded?: boolean; fill?: string; stroke?: string }
// `auto`: laid out here rather than drawn by the file, so the router picks the way.
type Edge = { ref: XmlElement; points: Pt[]; stroke?: string; auto?: boolean }
type Diagram = { title: string; shapes: Shape[]; edges: Edge[] }

const TASKS = new Set(['task', 'userTask', 'serviceTask', 'scriptTask', 'businessRuleTask', 'manualTask', 'receiveTask', 'sendTask', 'callActivity'])
const SUBPROCESSES = new Set(['subProcess', 'transaction', 'adHocSubProcess'])
const EVENTS = new Set(['startEvent', 'endEvent', 'intermediateCatchEvent', 'intermediateThrowEvent', 'boundaryEvent', 'implicitThrowEvent'])
const GATEWAYS: Record<string, string> = { exclusiveGateway: '×', parallelGateway: '+', inclusiveGateway: '○', eventBasedGateway: '⬠', complexGateway: '✱' }
const DATA: Record<string, string> = {
  dataObjectReference: 'document',
  dataObject: 'document',
  dataInput: 'document',
  dataOutput: 'document',
  dataStoreReference: 'database',
  dataStore: 'database',
}
const FLOWS = new Set(['sequenceFlow', 'messageFlow', 'association', 'dataInputAssociation', 'dataOutputAssociation'])

// The marker BPMN draws in a task's corner, as a sticker.
const TASK_MARKS: Record<string, string> = {
  userTask: '👤',
  manualTask: '✋',
  scriptTask: '📜',
  businessRuleTask: '📋',
  sendTask: '📤',
  receiveTask: '📥',
  serviceTask: '⚙️',
  callActivity: '↪️',
}
// Flowable writes its own kinds of task as service tasks with a type.
const SERVICE_TYPES: Record<string, string> = { mail: '✉️', http: '🌐', dmn: '📋', shell: '💻', 'send-event': '📤', case: '🗂️' }
// The symbol inside an event, by its definition.
const EVENT_MARKS: Record<string, string> = {
  messageEventDefinition: '✉',
  timerEventDefinition: '⏱',
  signalEventDefinition: '△',
  errorEventDefinition: '↯',
  escalationEventDefinition: '⇧',
  conditionalEventDefinition: '≡',
  compensateEventDefinition: '«',
  linkEventDefinition: '➜',
  terminateEventDefinition: '●',
  cancelEventDefinition: '✕',
}

const number = (v: string | undefined) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const round = (v: number) => Math.round(v * 10) / 10
const scaled = (b: XmlElement): Rect => ({
  x: round(number(b.attrs.x) * SCALE),
  y: round(number(b.attrs.y) * SCALE),
  w: round(Math.max(1, number(b.attrs.width)) * SCALE),
  h: round(Math.max(1, number(b.attrs.height)) * SCALE),
})
const centre = (r: Rect): Pt => [r.x + r.w / 2, r.y + r.h / 2]
const inside = (p: Pt, r: Rect) => p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h
const covers = (outer: Rect, r: Rect) => r.x >= outer.x - 1 && r.y >= outer.y - 1 && r.x + r.w <= outer.x + outer.w + 1 && r.y + r.h <= outer.y + outer.h + 1
// Names are plain text, and shapes read light Markdown: "1. Check" would become a list. A
// no-break space after the number (or dash) keeps it looking the same and reading as words.
const plain = (text: string) => text.replace(/^(\s*(?:\d+\.|-)) /gm, '$1\u00a0')
const oneLine = (text: string, max = 80) => {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1)}…` : t
}
// Only the keys that have a value, so a colour the file does not give leaves the default in place.
const definedOnly = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
// Colours from BPMN in Color (color:background-color) and bpmn.io (bioc:fill).
const colour = (el: XmlElement, ...names: string[]) => names.map((n) => hexColor(el.attrs[n])).find(Boolean)

// The semantic elements by id, and each one's parent. Extension elements hold ids of their own (form fields) and are left out.
function index(root: XmlElement) {
  const byId = new Map<string, XmlElement>()
  const parentOf = new Map<XmlElement, XmlElement>()
  const visit = (el: XmlElement) => {
    for (const c of el.children) {
      if (c.name === 'BPMNDiagram' || c.name === 'extensionElements') continue
      parentOf.set(c, el)
      if (c.attrs.id && !byId.has(c.attrs.id)) byId.set(c.attrs.id, c)
      visit(c)
    }
  }
  visit(root)
  return { byId, parentOf }
}

function drawn(root: XmlElement, byId: Map<string, XmlElement>): Diagram[] {
  const out: Diagram[] = []
  for (const diagram of root.children.filter((c) => c.name === 'BPMNDiagram')) {
    const plane = child(diagram, 'BPMNPlane')
    if (!plane) continue
    const shapes: Shape[] = []
    const edges: Edge[] = []
    for (const { el } of descendants(plane)) {
      const ref = byId.get(el.attrs.bpmnElement ?? '')
      if (!ref) continue
      if (el.name === 'BPMNShape') {
        const bounds = child(el, 'Bounds')
        if (!bounds) continue
        const label = child(el, 'BPMNLabel')
        const labelBounds = label && child(label, 'Bounds')
        shapes.push({
          ref,
          rect: scaled(bounds),
          label: labelBounds ? scaled(labelBounds) : undefined,
          expanded: el.attrs.isExpanded === undefined ? undefined : el.attrs.isExpanded === 'true',
          fill: colour(el, 'fill', 'background-color'),
          stroke: colour(el, 'stroke', 'border-color'),
        })
      } else if (el.name === 'BPMNEdge') {
        const points = el.children.filter((c) => c.name === 'waypoint').map((w): Pt => [round(number(w.attrs.x) * SCALE), round(number(w.attrs.y) * SCALE)])
        if (points.length >= 2) edges.push({ ref, points, stroke: colour(el, 'stroke', 'border-color') })
      }
    }
    const subject = byId.get(plane.attrs.bpmnElement ?? '')
    // A collaboration is named after its processes, which say what happens, or else its pools.
    const pools = subject?.name === 'collaboration' ? subject.children.filter((c) => c.name === 'participant') : []
    const names = (list: (string | undefined)[]) => list.filter(Boolean).join(' · ')
    const title =
      diagram.attrs.name ||
      subject?.attrs.name ||
      names(pools.map((p) => byId.get(p.attrs.processRef ?? '')?.attrs.name)) ||
      names(pools.map((p) => p.attrs.name)) ||
      `Page ${out.length + 1}`
    out.push({ title, shapes, edges })
  }
  return out
}

// Without diagram information: each process left to right, a column for each step.
function laidOut(root: XmlElement, byId: Map<string, XmlElement>): Diagram[] {
  const size = (el: XmlElement): [number, number] | null => {
    if (TASKS.has(el.name) || SUBPROCESSES.has(el.name)) return [100, 80]
    if (EVENTS.has(el.name) && el.name !== 'boundaryEvent') return [36, 36]
    if (el.name in GATEWAYS) return [50, 50]
    return null
  }
  return root.children
    .filter((c) => c.name === 'process')
    .map((process, n): Diagram => {
      const nodes = process.children.filter((c) => c.attrs.id && size(c))
      const ids = new Set(nodes.map((c) => c.attrs.id))
      const flows = process.children.filter((c) => c.name === 'sequenceFlow' && ids.has(c.attrs.sourceRef) && ids.has(c.attrs.targetRef))
      const next = new Map<string, string[]>()
      for (const f of flows) next.set(f.attrs.sourceRef, [...(next.get(f.attrs.sourceRef) ?? []), f.attrs.targetRef])
      // Depth first from the steps nothing leads to, so loops back do not push their target on.
      const state = new Map<string, 'open' | 'done'>()
      const finished: string[] = []
      const visit = (id: string) => {
        if (state.has(id)) return
        state.set(id, 'open')
        for (const to of next.get(id) ?? []) if (state.get(to) !== 'open') visit(to)
        state.set(id, 'done')
        finished.push(id)
      }
      const targets = new Set(flows.map((f) => f.attrs.targetRef))
      for (const id of [...ids].filter((id) => !targets.has(id))) visit(id)
      for (const id of ids) visit(id)
      const order = finished.reverse()
      const position = new Map(order.map((id, i) => [id, i]))
      const column = new Map<string, number>()
      for (const id of order) {
        const c = column.get(id) ?? 0
        column.set(id, c)
        for (const to of next.get(id) ?? []) if (position.get(to)! > position.get(id)!) column.set(to, Math.max(column.get(to) ?? 0, c + 1))
      }
      const rows = new Map<number, number>()
      const rects = new Map<string, Rect>()
      for (const id of order) {
        const c = column.get(id)!
        const row = rows.get(c) ?? 0
        rows.set(c, row + 1)
        const [w, h] = size(byId.get(id)!)!
        const x = 60 + c * 170 + (100 - w) / 2
        const y = 60 + row * 120 + (80 - h) / 2
        rects.set(id, { x: x * SCALE, y: y * SCALE, w: w * SCALE, h: h * SCALE })
      }
      const shapes = nodes.map((ref): Shape => ({ ref, rect: rects.get(ref.attrs.id)!, expanded: false }))
      const edges = flows.map((ref): Edge => ({ ref, points: [centre(rects.get(ref.attrs.sourceRef)!), centre(rects.get(ref.attrs.targetRef)!)], auto: true }))
      return { title: process.attrs.name || `Page ${n + 1}`, shapes, edges }
    })
}

// The side of a box a point lies on, or nearest to.
function sideOf(r: Rect, p: Pt): Side {
  const gaps: [Side, number][] = [
    ['left', Math.abs(p[0] - r.x)],
    ['right', Math.abs(p[0] - (r.x + r.w))],
    ['top', Math.abs(p[1] - r.y)],
    ['bottom', Math.abs(p[1] - (r.y + r.h))],
  ]
  return gaps.reduce((a, b) => (b[1] < a[1] ? b : a))[0]
}
const NORMAL: Record<Side, Pt> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }
// How far a point lies out from a side.
const out = (from: Pt, side: Side, to: Pt) => (to[0] - from[0]) * NORMAL[side][0] + (to[1] - from[1]) * NORMAL[side][1]

export function importBpmn(root: XmlElement, title: string): RawBoard {
  const now = new Date().toISOString()
  const board: RawBoard = {
    format: 'board',
    version: FORMAT_VERSION,
    meta: { title, created: now, updated: now },
    pages: [],
    elements: {},
    assets: {},
    comments: {},
  }
  const { byId, parentOf } = index(root)
  let diagrams = drawn(root, byId)
  if (!diagrams.some((d) => d.shapes.length)) diagrams = laidOut(root, byId)
  const id = idMaker('b')
  const usedOnPage = new Set<string>()

  diagrams.forEach((diagram, n) => {
    // The same element drawn on two pages gets an id on each.
    const keyOf = new Map<string, string>()
    const key = (bpmnId: string) => {
      let k = keyOf.get(bpmnId)
      if (!k) {
        k = usedOnPage.has(bpmnId) ? `${bpmnId}-${n + 1}` : bpmnId
        usedOnPage.add(bpmnId)
        keyOf.set(bpmnId, k)
      }
      return k
    }
    const placed = new Map<string, { id: string; rect: Rect }>()
    const sections: { id: string; rect: Rect }[] = []
    const nodes: RawElement[] = []
    const labels: RawElement[] = []
    const stickers: RawElement[] = []
    const arrows: RawElement[] = []
    // Where each element really is, for finding its section: a lane's box is drawn below its title.
    const area = new Map<string, Rect>()
    const groups = new Map<string, string[]>()
    // Boundary events by the task they sit on, with their labels.
    const attached: { host: string; ids: string[] }[] = []
    const group = (g: string, ...ids: string[]) => {
      for (const i of ids) groups.set(i, [...(groups.get(i) ?? []), g])
    }

    const label = (bpmnId: string, shape: Shape, text: string) => {
      const r = shape.rect
      const box = shape.label ?? { x: r.x + r.w / 2 - Math.max(r.w, 150) / 2, y: r.y + r.h + 6, w: Math.max(r.w, 150), h: 24 }
      const el: RawElement = { id: id(`${key(bpmnId)}:label`), type: 'text', ...box, text, wrap: box.w, textAlign: 'center', size: 'small' }
      labels.push(el)
      area.set(el.id, box)
      return el.id
    }

    for (const shape of diagram.shapes) {
      const ref = shape.ref
      const bpmnId = ref.attrs.id
      const eid = id(key(bpmnId))
      const r = shape.rect
      const name = plain(ref.attrs.name?.trim() ?? '')
      area.set(eid, r)
      placed.set(bpmnId, { id: eid, rect: r })
      const style = { color: shape.fill, stroke: shape.stroke }
      const hasContent = () => [...descendants(ref)].some(({ el }) => diagram.shapes.some((s) => s.ref === el))
      const expanded = SUBPROCESSES.has(ref.name) && (shape.expanded ?? hasContent())

      if (ref.name === 'participant' || ref.name === 'lane' || ref.name === 'group' || expanded) {
        let text = name
        if (ref.name === 'participant' && !text) text = byId.get(ref.attrs.processRef ?? '')?.attrs.name ?? ''
        if (ref.name === 'group' && !text) text = byId.get(ref.attrs.categoryValueRef ?? '')?.attrs.value ?? ''
        // Lanes sit edge to edge, so each one's title goes inside the top of it.
        const box = ref.name === 'lane' && r.h > SECTION_TITLE_BAND * 2 ? { ...r, y: r.y + SECTION_TITLE_BAND, h: r.h - SECTION_TITLE_BAND } : r
        const tint = expanded ? (ref.attrs.triggeredByEvent === 'true' ? 'purple' : 'blue') : undefined
        nodes.push({ id: eid, type: 'container', ...box, title: text, color: shape.fill ?? tint })
        sections.push({ id: eid, rect: r })
      } else if (EVENTS.has(ref.name)) {
        const definitions = ref.children.filter((c) => c.name.endsWith('EventDefinition'))
        const mark = definitions.length > 1 ? (ref.attrs.parallelMultiple === 'true' ? '✚' : '⬠') : EVENT_MARKS[definitions[0]?.name ?? '']
        const tone =
          ref.name === 'startEvent' ? { color: 'green', stroke: 'green' } : ref.name === 'endEvent' ? { color: 'pink', stroke: 'terracotta' } : { color: 'peach' }
        nodes.push({ id: eid, type: 'shape', kind: 'ellipse', ...r, ...tone, ...definedOnly(style), text: mark, size: Math.round(r.h * 0.4) })
        const labelId = name ? label(bpmnId, shape, name) : undefined
        if (labelId) group(id(`g:${key(bpmnId)}`), eid, labelId)
        if (ref.name === 'boundaryEvent' && ref.attrs.attachedToRef) attached.push({ host: ref.attrs.attachedToRef, ids: labelId ? [eid, labelId] : [eid] })
      } else if (ref.name in GATEWAYS) {
        nodes.push({ id: eid, type: 'shape', kind: 'diamond', ...r, color: 'yellow', ...definedOnly(style), text: GATEWAYS[ref.name], size: Math.round(r.h * 0.4) })
        if (name) group(id(`g:${key(bpmnId)}`), eid, label(bpmnId, shape, name))
      } else if (ref.name in DATA) {
        nodes.push({ id: eid, type: 'shape', kind: DATA[ref.name], ...r, color: 'grey', ...definedOnly(style) })
        if (name) group(id(`g:${key(bpmnId)}`), eid, label(bpmnId, shape, name))
      } else if (ref.name === 'textAnnotation') {
        nodes.push({ id: eid, type: 'shape', kind: 'note', ...r, ...definedOnly(style), text: plain(child(ref, 'text')?.text.trim() ?? '') })
      } else if (!FLOWS.has(ref.name)) {
        // Tasks, collapsed subprocesses, and anything else the file draws as a box.
        nodes.push({ id: eid, type: 'shape', kind: 'rounded', ...r, ...definedOnly(style), text: name })
        const mark = SUBPROCESSES.has(ref.name) ? '➕' : ref.name === 'serviceTask' ? (SERVICE_TYPES[ref.attrs.type ?? ''] ?? TASK_MARKS.serviceTask) : TASK_MARKS[ref.name]
        if (mark) {
          const s = Math.round(Math.min(24, r.h / 3, r.w / 3))
          stickers.push({ id: id(`${key(bpmnId)}:marker`), type: 'sticker', x: r.x + 6, y: r.y + 6, w: s, h: s, emoji: mark, on: eid })
        }
      }
    }

    // A boundary event moves with its task: the task, its events and their labels make one group.
    const byHost = new Map<string, string[]>()
    for (const { host, ids } of attached) byHost.set(host, [...(byHost.get(host) ?? []), ...ids])
    for (const [host, ids] of byHost) {
      const target = placed.get(host)
      if (target) group(id(`g:${key(host)}:events`), target.id, ...ids)
    }

    for (const edge of diagram.edges) {
      const ref = edge.ref
      const [source, target] =
        ref.name === 'dataInputAssociation'
          ? [child(ref, 'sourceRef')?.text.trim(), parentOf.get(ref)?.attrs.id]
          : ref.name === 'dataOutputAssociation'
            ? [parentOf.get(ref)?.attrs.id, child(ref, 'targetRef')?.text.trim()]
            : [ref.attrs.sourceRef, ref.attrs.targetRef]
      const pts = edge.points
      const from = source ? placed.get(source) : undefined
      const to = target ? placed.get(target) : undefined
      const el: RawElement = { id: id(key(ref.attrs.id || `flow-${arrows.length + 1}`)), type: 'arrow', from: from?.id ?? pts[0], to: to?.id ?? pts[pts.length - 1] }
      if (!edge.auto) {
        const inner = pts.slice(1, -1)
        const fromSide = from ? sideOf(from.rect, pts[0]) : undefined
        const toSide = to ? sideOf(to.rect, pts[pts.length - 1]) : undefined
        // Right-angled paths stay right-angled when things move, unless a turn comes before the arrow is clear of its box.
        const square = pts.every((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) < 1 || Math.abs(p[1] - pts[i - 1][1]) < 1)
        const clear =
          (!fromSide || out(pts[0], fromSide, pts[1]) >= STUB) && (!toSide || out(pts[pts.length - 1], toSide, pts[pts.length - 2]) >= STUB)
        Object.assign(el, { route: square && clear ? 'elbow' : 'straight', fromSide, toSide, bends: inner.length ? inner : undefined })
      }
      if (ref.name === 'sequenceFlow') {
        const condition = child(ref, 'conditionExpression')?.text
        const text = ref.attrs.name?.trim() || (condition ? oneLine(condition) : '')
        if (text) el.label = text
      } else {
        el.dash = true
        if (ref.name === 'messageFlow') el.heads = ['circle', 'arrow']
        else if (ref.name === 'association') el.heads = ref.attrs.associationDirection === 'Both' ? ['arrow', 'arrow'] : ref.attrs.associationDirection === 'One' ? undefined : ['none', 'none']
        if (ref.attrs.name?.trim()) el.label = ref.attrs.name.trim()
      }
      if (edge.stroke) el.color = edge.stroke
      arrows.push(el)
    }

    // Each element belongs to the smallest section around it: a section must hold all of it, anything else its middle.
    const smallestFirst = [...sections].sort((a, b) => a.rect.w * a.rect.h - b.rect.w * b.rect.h)
    for (const el of [...nodes, ...labels]) {
      const r = area.get(el.id)!
      const isSection = el.type === 'container'
      const host = smallestFirst.find((s) => s.id !== el.id && (isSection ? covers(s.rect, r) && s.rect.w * s.rect.h > r.w * r.h : inside(centre(r), s.rect)))
      if (host) el.parent = host.id
      const g = groups.get(el.id)
      if (g) el.groups = g
    }

    // Sections from the largest down, then what is in them, then arrows, then markers on top.
    const largestFirst = (a: RawElement, b: RawElement) =>
      Number(b.type === 'container') - Number(a.type === 'container') || (a.type === 'container' ? area.get(b.id)!.w * area.get(b.id)!.h - area.get(a.id)!.w * area.get(a.id)!.h : 0)
    const all = [...nodes.sort(largestFirst), ...labels, ...arrows, ...stickers]
    for (const el of all) {
      for (const [k, v] of Object.entries(el)) if (v === undefined) delete el[k]
      board.elements[el.id] = el
    }
    board.pages.push({ id: `p-${n + 1}`, title: diagram.title, order: parentsFirst(all.map((e) => e.id), board.elements) })
  })
  if (!board.pages.length) board.pages.push({ id: 'p-1', title: 'Page 1', order: [] })
  return board
}


// The size a file draws its first diagram at, in its own units: for giving an embed of it the same shape.
export function bpmnExtent(root: XmlElement): { w: number; h: number } | null {
  const plane = root.children.find((c) => c.name === 'BPMNDiagram')?.children.find((c) => c.name === 'BPMNPlane')
  if (!plane) return null
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { el, parent } of descendants(plane)) {
    if (el.name !== 'Bounds' && el.name !== 'waypoint') continue
    if (parent.name === 'BPMNLabel') continue
    const x = number(el.attrs.x)
    const y = number(el.attrs.y)
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x + number(el.attrs.width))
    y1 = Math.max(y1, y + number(el.attrs.height))
  }
  return x1 > x0 && y1 > y0 ? { w: x1 - x0, h: y1 - y0 } : null
}
