import { describe, expect, it } from 'vitest'
import { importBpmn, isBpmn } from '../../src/format/import/bpmn'
import { importForeignXml } from '../../src/format/import'
import { parseXml } from '../../src/format/import/xml'
import { loadBoard } from '../../src/format/validate'
import { readText } from './helpers'

function load(raw: unknown) {
  const result = loadBoard(JSON.parse(JSON.stringify(raw)))
  if (!result.ok) throw new Error(JSON.stringify(result.issues))
  expect(result.issues).toEqual([])
  expect(result.dropped).toEqual([])
  return result.board
}

const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL'

describe('XML reader', () => {
  it('reads elements, attributes, text and CDATA, by local name', () => {
    const root = parseXml(`﻿<?xml version="1.0"?>
<!DOCTYPE x [ <!ENTITY e "boom"> ]>
<!-- a comment with <tags> -->
<a:root xmlns:a="urn:a" a:one="1" two='it&apos;s &lt;2&gt; &amp; &#65;&#x42;'>
  <child>text &amp; more<![CDATA[ <raw> & ]]></child>
  <empty flag="x"/><b:other xmlns:b="urn:b">&e;</b:other>
</a:root>`)!
    expect(root.name).toBe('root')
    expect(root.attrs).toEqual({ 'xmlns:a': 'urn:a', one: '1', two: "it's <2> & AB" })
    expect(root.children.map((c) => c.name)).toEqual(['child', 'empty', 'other'])
    expect(root.children[0].text).toBe('text & more <raw> & ')
    expect(root.children[1]).toEqual({ name: 'empty', attrs: { flag: 'x' }, children: [], text: '' })
    // Entities the file declares are not expanded.
    expect(root.children[2].text).toBe('&e;')
  })

  it('turns down what is not well-formed', () => {
    expect(parseXml('<a><b></a>')).toBeNull()
    expect(parseXml('<a>')).toBeNull()
    expect(parseXml('<a></a><b></b>')).toBeNull()
    expect(parseXml('<a x=1></a>')).toBeNull()
    expect(parseXml('<a><!-- open</a>')).toBeNull()
    expect(parseXml('just text')).toBeNull()
  })
})

describe('BPMN', () => {
  const flowable = parseXml(readText('test/format/fixtures/loan.bpmn20.xml'))
  const bpmnIo = parseXml(readText('test/format/fixtures/order.bpmn'))

  it('is recognised by its namespace, whatever the prefix', () => {
    expect(isBpmn(flowable)).toBe(true)
    expect(isBpmn(bpmnIo)).toBe(true)
    expect(isBpmn(parseXml('<definitions xmlns="urn:other"/>'))).toBe(false)
    expect(isBpmn(parseXml(`<svg xmlns="${MODEL}"/>`))).toBe(false)
    expect(importForeignXml('<svg xmlns="http://www.w3.org/2000/svg"/>', 'x')).toBeNull()
    expect(importForeignXml('<not xml', 'x')).toBeNull()
  })

  it('brings a Flowable process across: pool, lanes, tasks, events, gateway, subprocess, data and a note', () => {
    const board = load(importBpmn(flowable!, 'loan'))
    const el = board.elements
    expect(board.meta.title).toBe('loan')
    expect(board.pages).toHaveLength(1)
    expect(board.pages[0].title).toBe('Duyệt khoản vay')

    // Each lane's title goes inside its top; the pool's sits above it.
    expect(el['pool-loan']).toMatchObject({ type: 'container', title: 'Ngân hàng', x: 90, y: 60, w: 1800, h: 630 })
    expect(el['lane-teller']).toMatchObject({ type: 'container', title: 'Giao dịch viên', parent: 'pool-loan', y: 60 + 28, h: 300 - 28 })
    expect(el['lane-manager']).toMatchObject({ parent: 'pool-loan', y: 360 + 28 })
    expect(el.disburse).toMatchObject({ type: 'container', title: 'Giải ngân', color: 'blue', parent: 'lane-manager' })
    expect(el.transfer).toMatchObject({ kind: 'rounded', text: 'Chuyển tiền', parent: 'disburse' })

    expect(el.receive).toMatchObject({ type: 'shape', kind: 'rounded', text: 'Kiểm tra hồ sơ', parent: 'lane-teller', x: 307.5, y: 150, w: 150, h: 120 })
    // A number in front stays part of the name rather than starting a list.
    expect(el.review).toMatchObject({ text: '1.\u00a0Duyệt & ký', parent: 'lane-manager' })
    // Task markers are stickers in the corner.
    expect(el['receive-marker']).toMatchObject({ type: 'sticker', emoji: '👤', on: 'receive' })
    expect(el['score-marker']).toMatchObject({ emoji: '⚙️', on: 'score' })
    expect(el['notify-marker']).toMatchObject({ emoji: '✉️', on: 'notify' })
    expect(el['transfer-marker']).toMatchObject({ emoji: '📜', on: 'transfer' })

    // Events and gateways carry their symbol inside and their name below, grouped with them.
    expect(el.start).toMatchObject({ kind: 'ellipse', color: 'green', groups: ['g-start'] })
    expect(el.start).not.toHaveProperty('text')
    expect(el['start-label']).toMatchObject({ type: 'text', text: 'Nhận hồ sơ', groups: ['g-start'], textAlign: 'center', parent: 'lane-teller' })
    expect(el['end-no']).toMatchObject({ kind: 'ellipse', color: 'pink', stroke: 'terracotta', text: '●' })
    expect(el.decision).toMatchObject({ kind: 'diamond', text: '×', groups: ['g-decision'] })
    expect(el['decision-label'].type === 'text' && el['decision-label'].text).toBe('Đủ điều kiện?')
    // A boundary event moves with its task.
    expect(el.timeout).toMatchObject({ text: '⏱', groups: ['g-timeout', 'g-review-events'] })
    expect(el['timeout-label'].groups).toEqual(['g-timeout', 'g-review-events'])
    expect(el.review.groups).toEqual(['g-review-events'])

    expect(el.core).toMatchObject({ kind: 'database', color: 'grey' })
    expect(el.note1).toMatchObject({ kind: 'note', text: 'Hạn mức trên 1 tỷ cần thêm chữ ký' })
    // Form fields inside extension elements are not elements.
    expect(el.amount).toBeUndefined()

    // Flows: right-angled ones keep their corners, sides come from where they leave and arrive.
    expect(el.flow1).toMatchObject({ type: 'arrow', from: 'start', to: 'receive', route: 'elbow', fromSide: 'right', toSide: 'left' })
    expect(el.flow3).toMatchObject({ from: 'score', to: 'decision', route: 'elbow', fromSide: 'right', toSide: 'top', bends: [[787.5, 210]] })
    expect(el['flow-timeout']).toMatchObject({ from: 'timeout', to: 'end-no', fromSide: 'bottom', toSide: 'right', route: 'elbow' })
    // A flow without a name shows its condition.
    expect(el['flow-yes']).toMatchObject({ label: '${score >= 700}' })
    expect(el['flow-no']).toMatchObject({ label: 'Không đủ' })
    expect(el.assoc1).toMatchObject({ from: 'note1', to: 'decision', dash: true, heads: ['none', 'none'], route: 'straight' })
    expect(el.do1).toMatchObject({ from: 'score', to: 'core', dash: true })

    // Sections first, largest down, and arrows after what they join.
    const order = board.pages[0].order
    expect(order[0]).toBe('pool-loan')
    expect(order.indexOf('lane-teller')).toBeLessThan(order.indexOf('receive'))
    expect(order.indexOf('receive')).toBeLessThan(order.indexOf('flow1'))
    expect(order.indexOf('flow1')).toBeLessThan(order.indexOf('receive-marker'))
  })

  it('brings a bpmn.io diagram across: two pools, a message flow, colours, labels and a subprocess on its own page', () => {
    const board = load(importBpmn(bpmnIo!, 'order'))
    const el = board.elements
    expect(board.pages.map((p) => p.title)).toEqual(['Customer · Shop', 'Cook'])
    expect(el.customer).toMatchObject({ type: 'container', title: 'Customer' })
    expect(el.shop).toMatchObject({ type: 'container', title: 'Shop' })
    expect(el['send-order-marker']).toMatchObject({ emoji: '📤' })
    expect(el['c-end']).toMatchObject({ text: '✉', parent: 'customer' })
    // The file's own label box.
    expect(el['c-start-label']).toMatchObject({ x: 219, y: 225, w: 61.5, wrap: 61.5, text: 'Hungry' })
    expect(el.split).toMatchObject({ kind: 'diamond', text: '+' })
    expect(el.pack).toMatchObject({ color: '#ffcdd2', stroke: '#e53935', parent: 'shop' })
    // A collapsed subprocess is a box with a + marker, inside its group.
    expect(el.cook).toMatchObject({ type: 'shape', kind: 'rounded', text: 'Cook', parent: 'grp' })
    expect(el['cook-marker']).toMatchObject({ emoji: '➕' })
    expect(el.grp).toMatchObject({ type: 'container', title: 'Kitchen', parent: 'shop' })
    expect(el['order-msg']).toMatchObject({ from: 'send-order', to: 'got-order', dash: true, heads: ['circle', 'arrow'], label: 'order' })
    // A turn too close to the box is drawn as it is, not rerouted.
    expect(el.s2).toMatchObject({ route: 'straight', fromSide: 'top', toSide: 'left', bends: [[555, 495]] })
    expect(el.s3).toMatchObject({ route: 'elbow', fromSide: 'bottom', toSide: 'left' })
    expect(el.s5).toMatchObject({ route: 'elbow', fromSide: 'right', toSide: 'bottom' })
    // The subprocess's content, on the second page.
    expect(board.pages[1].order).toEqual(expect.arrayContaining(['cook-start', 'fry', 'k1']))
    expect(el.k1).toMatchObject({ from: 'cook-start', to: 'fry' })
  })

  it('lays out a process that has no diagram, left to right', () => {
    const xml = `<definitions xmlns="${MODEL}"><process id="p" name="Plain">
      <startEvent id="s"/><task id="a" name="A"/><exclusiveGateway id="g"/><task id="b" name="B"/><task id="c" name="C"/><endEvent id="e"/>
      <sequenceFlow id="f1" sourceRef="s" targetRef="a"/><sequenceFlow id="f2" sourceRef="a" targetRef="g"/>
      <sequenceFlow id="f3" sourceRef="g" targetRef="b"/><sequenceFlow id="f4" sourceRef="g" targetRef="c"/>
      <sequenceFlow id="f5" sourceRef="b" targetRef="e"/><sequenceFlow id="f6" sourceRef="c" targetRef="a" name="again"/>
    </process></definitions>`
    const board = load(importBpmn(parseXml(xml)!, 'plain'))
    const el = board.elements
    expect(board.pages[0].title).toBe('Plain')
    const x = (id: string) => el[id].x! + el[id].w! / 2
    expect(x('s')).toBeLessThan(x('a'))
    expect(x('a')).toBeLessThan(x('g'))
    expect(x('g')).toBeLessThan(x('b'))
    // The loop back does not push its target along.
    expect(x('b')).toBe(x('c'))
    expect(el.b.y).not.toBe(el.c.y)
    expect(x('b')).toBeLessThan(x('e'))
    expect(el.f6).toMatchObject({ from: 'c', to: 'a', label: 'again' })
    expect(el.f6).not.toHaveProperty('route')
  })

  it('opens an empty or drawing-less file as an empty board, not a failure', () => {
    const board = load(importBpmn(parseXml(`<definitions xmlns="${MODEL}"/>`)!, 'empty'))
    expect(board.pages).toHaveLength(1)
    expect(board.pages[0].order).toEqual([])
  })
})
