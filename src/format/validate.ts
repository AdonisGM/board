import Value from 'typebox/value'
import type { TSchema } from 'typebox'
import { migrate, type Migration, type RawDoc } from './migrate'
import {
  AssetSchema,
  CommentSchema,
  ELEMENT_SCHEMAS,
  EnvelopeSchema,
  ID_PATTERN,
  type ElementType,
} from './schema'
import type { Asset, Board, Comment, Element } from './types'
import { FORMAT_VERSION } from './version'

export type IssueCode =
  | 'not-json'
  | 'not-board'
  | 'bad-version'
  | 'no-migration'
  | 'invalid-file'
  | 'newer-version'
  | 'unknown-field'
  | 'invalid-element'
  | 'invalid-asset'
  | 'invalid-comment'
  | 'id-mismatch'
  | 'missing-in-elements'
  | 'duplicate-in-order'
  | 'orphan-element'
  | 'bad-parent'
  | 'child-below-parent'
  | 'missing-endpoint'
  | 'missing-sticker-target'
  | 'missing-asset'
  | 'missing-link-target'
  | 'unsafe-href'
  | 'bad-stroke'
  | 'bad-table-ref'
  | 'missing-comment-target'

export type Issue = { level: 'error' | 'warning'; code: IssueCode; path: string; detail?: string }

export type LoadResult =
  | { ok: true; board: Board; issues: Issue[]; dropped: string[]; migratedFrom: number; readOnly: boolean }
  | { ok: false; issues: Issue[] }

const ID = new RegExp(ID_PATTERN)
const SAFE_HREF = [/^https?:\/\//i, /^mailto:/i]

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

// TypeBox reports an unknown key twice: once as 'additionalProperties' on the
// object and once as a 'boolean' false-schema on the key itself.
function check(schema: TSchema, value: unknown) {
  const unknown: string[] = []
  const errors: string[] = []
  for (const e of Value.Errors(schema, value)) {
    if (e.keyword === 'additionalProperties') unknown.push(...((e.params as { additionalProperties?: string[] }).additionalProperties ?? []).map((k) => `${e.instancePath}/${k}`))
    else if (e.keyword === 'boolean' && e.schemaPath.endsWith('/additionalProperties')) continue
    else errors.push(`${e.instancePath || '/'} ${e.message}`)
  }
  return { errors, unknown }
}

export function hrefIssue(href: string): 'ok' | 'internal' | 'unsafe' {
  if (href.startsWith('#')) return ID.test(href.slice(1)) ? 'internal' : 'unsafe'
  return SAFE_HREF.some((re) => re.test(href)) ? 'ok' : 'unsafe'
}

export function parseBoard(text: string, migrations?: Record<number, Migration>): LoadResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    return { ok: false, issues: [{ level: 'error', code: 'not-json', path: '', detail: (e as Error).message }] }
  }
  return loadBoard(raw, migrations)
}

// Three tiers: a broken envelope rejects the file; a broken element, asset or
// comment is dropped and listed; broken references are repaired where possible.
// Unknown fields are reported but kept, so files from newer tools round-trip.
export function loadBoard(raw: unknown, migrations?: Record<number, Migration>): LoadResult {
  const issues: Issue[] = []
  const warn = (code: IssueCode, path: string, detail?: string) => issues.push({ level: 'warning', code, path, detail })
  const fail = (code: IssueCode, path: string, detail?: string): LoadResult => ({
    ok: false,
    issues: [...issues, { level: 'error', code, path, detail }],
  })

  if (!isObject(raw)) return fail('not-board', '')
  const migrated = migrate(raw, migrations)
  if (!migrated.ok) return fail(migrated.reason, migrated.reason === 'no-migration' ? '/version' : '', migrated.version?.toString())
  const doc: RawDoc = structuredClone(migrated.doc)
  if (migrated.newer) warn('newer-version', '/version', `${doc.version} > ${FORMAT_VERSION}`)

  const envelope = check(EnvelopeSchema, doc)
  if (envelope.errors.length) return fail('invalid-file', '', envelope.errors.join('; '))
  for (const path of envelope.unknown) warn('unknown-field', path)

  const dropped: string[] = []
  const elements: Record<string, Element> = {}
  for (const [key, value] of Object.entries(doc.elements as Record<string, unknown>)) {
    const path = `/elements/${key}`
    const type = isObject(value) ? value.type : undefined
    const schema = typeof type === 'string' ? ELEMENT_SCHEMAS[type as ElementType] : undefined
    if (!ID.test(key) || !schema) {
      dropped.push(key)
      issues.push({ level: 'error', code: 'invalid-element', path, detail: !ID.test(key) ? 'bad id' : `unknown type ${String(type)}` })
      continue
    }
    const result = check(schema, value)
    if (result.errors.length) {
      dropped.push(key)
      issues.push({ level: 'error', code: 'invalid-element', path, detail: result.errors.join('; ') })
      continue
    }
    for (const p of result.unknown) warn('unknown-field', `${path}${p}`)
    const el = value as Element
    if (el.id !== key) {
      warn('id-mismatch', `${path}/id`, `${el.id} → ${key}`)
      el.id = key
    }
    elements[key] = el
  }

  const assets: Record<string, Asset> = {}
  for (const [key, value] of Object.entries((doc.assets ?? {}) as Record<string, unknown>)) {
    const path = `/assets/${key}`
    const result = ID.test(key) ? check(AssetSchema, value) : { errors: ['bad id'], unknown: [] }
    const asset = value as Asset
    const sources = result.errors.length ? 0 : Number(asset.data !== undefined) + Number(asset.path !== undefined)
    if (result.errors.length || sources !== 1) {
      issues.push({ level: 'error', code: 'invalid-asset', path, detail: result.errors.join('; ') || 'needs exactly one of data or path' })
      continue
    }
    for (const p of result.unknown) warn('unknown-field', `${path}${p}`)
    assets[key] = asset
  }

  const board: Board = {
    ...(doc as Omit<Board, 'elements' | 'assets' | 'comments'>),
    elements,
    assets,
    comments: {},
  }
  repairPages(board, dropped, warn)
  repairReferences(board, dropped, warn)

  for (const [key, value] of Object.entries((doc.comments ?? {}) as Record<string, unknown>)) {
    const path = `/comments/${key}`
    const result = ID.test(key) ? check(CommentSchema, value) : { errors: ['bad id'], unknown: [] }
    if (result.errors.length) {
      issues.push({ level: 'error', code: 'invalid-comment', path, detail: result.errors.join('; ') })
      continue
    }
    for (const p of result.unknown) warn('unknown-field', `${path}${p}`)
    const comment = value as Comment
    const at = comment.at
    const target = 'element' in at ? board.elements[at.element] : board.pages.find((p) => p.id === at.page)
    if (!target) {
      warn('missing-comment-target', `${path}/at`)
      continue
    }
    board.comments[key] = comment
  }

  return { ok: true, board, issues, dropped, migratedFrom: migrated.from, readOnly: migrated.newer }
}

type Warn = (code: IssueCode, path: string, detail?: string) => void

// Every element sits in exactly one page's order, and every id in an order exists.
function repairPages(board: Board, dropped: string[], warn: Warn) {
  const seen = new Set<string>()
  board.pages.forEach((page, p) => {
    page.order = page.order.filter((id, i) => {
      const path = `/pages/${p}/order/${i}`
      if (!board.elements[id]) {
        if (!dropped.includes(id)) warn('missing-in-elements', path, id)
        return false
      }
      if (seen.has(id)) {
        warn('duplicate-in-order', path, id)
        return false
      }
      seen.add(id)
      return true
    })
  })
  for (const id of Object.keys(board.elements)) {
    if (seen.has(id)) continue
    warn('orphan-element', `/elements/${id}`, board.pages[0].id)
    board.pages[0].order.push(id)
  }
}

function repairReferences(board: Board, dropped: string[], warn: Warn) {
  const { elements } = board
  const pageOf = new Map<string, string>()
  for (const page of board.pages) for (const id of page.order) pageOf.set(id, page.id)
  const remove = (id: string) => {
    delete elements[id]
    dropped.push(id)
    for (const page of board.pages) page.order = page.order.filter((x) => x !== id)
  }

  // Dropping one element can break a reference held by another, so repeat until
  // nothing more goes. Only then run the repairs that keep elements.
  for (let changed = true; changed; ) {
    changed = false
    for (const el of Object.values(elements)) {
      const path = `/elements/${el.id}`
      if (el.type === 'link' && hrefIssue(el.href) === 'unsafe') warn('unsafe-href', `${path}/href`, el.href)
      else if (el.type === 'stroke' && el.points.length % 2 !== 0) warn('bad-stroke', `${path}/points`, 'odd number of coordinates')
      else if (el.type === 'arrow') {
        const broken = [el.from, el.to].find(
          (end) => typeof end === 'string' && (!elements[end] || pageOf.get(end) !== pageOf.get(el.id)),
        )
        if (broken === undefined) continue
        warn('missing-endpoint', path, String(broken))
      } else continue
      remove(el.id)
      changed = true
    }
  }

  for (const el of Object.values(elements)) {
    const path = `/elements/${el.id}`

    if (el.href !== undefined) {
      const kind = hrefIssue(el.href)
      if (kind === 'unsafe') {
        warn('unsafe-href', `${path}/href`, el.href)
        delete el.href
      } else if (kind === 'internal' && !elements[el.href.slice(1)]) {
        warn('missing-link-target', `${path}/href`, el.href)
      }
    }

    if (el.parent !== undefined) {
      const parent = elements[el.parent]
      if (!parent || parent.type !== 'container' || pageOf.get(parent.id) !== pageOf.get(el.id) || parent.id === el.id) {
        warn('bad-parent', `${path}/parent`, el.parent)
        delete el.parent
      }
    }

    switch (el.type) {
      case 'sticker':
        if (el.on !== undefined && !elements[el.on]) {
          warn('missing-sticker-target', `${path}/on`, el.on)
          delete el.on
        }
        break
      case 'image':
        if (!board.assets[el.src]) warn('missing-asset', `${path}/src`, el.src)
        break
      case 'stroke':
        if (el.pressure && el.pressure.length !== el.points.length / 2) {
          warn('bad-stroke', `${path}/pressure`, 'one value per point expected')
          delete el.pressure
        }
        break
      case 'table': {
        const rowIds = new Set(Object.keys(el.rows))
        const colIds = new Set(Object.keys(el.cols))
        for (const [rowId, row] of Object.entries(el.rows)) {
          for (const colId of Object.keys(row.cells)) {
            if (colIds.has(colId)) continue
            warn('bad-table-ref', `${path}/rows/${rowId}/cells/${colId}`)
            delete row.cells[colId]
          }
        }
        for (const [rowId, fills] of Object.entries(el.fills ?? {})) {
          for (const colId of Object.keys(fills)) {
            if (rowIds.has(rowId) && colIds.has(colId)) continue
            warn('bad-table-ref', `${path}/fills/${rowId}/${colId}`)
            delete fills[colId]
          }
        }
        if (el.heat && !(el.heat.axis === 'row' ? rowIds : colIds).has(el.heat.id)) {
          warn('bad-table-ref', `${path}/heat`, el.heat.id)
          delete el.heat
        }
        if (el.spans) {
          el.spans = el.spans.filter((span, i) => {
            if (rowIds.has(span.row) && colIds.has(span.col)) return true
            warn('bad-table-ref', `${path}/spans/${i}`)
            return false
          })
        }
        break
      }
    }
  }

  // Parent chains must not loop: walk up from each element and cut the link that closes a cycle.
  for (const el of Object.values(elements)) {
    const trail = new Set<string>([el.id])
    let current = el
    while (current.parent !== undefined) {
      const parent = elements[current.parent]
      if (!parent) break
      if (trail.has(parent.id)) {
        warn('bad-parent', `/elements/${current.id}/parent`, 'cycle')
        delete current.parent
        break
      }
      trail.add(parent.id)
      current = parent
    }
  }

  // A child must be drawn above its section, so it comes later in the order.
  for (const page of board.pages) {
    for (let pass = 0; pass < page.order.length; pass++) {
      const index = new Map(page.order.map((id, i) => [id, i]))
      const child = page.order.find((id) => {
        const parent = elements[id]?.parent
        return parent !== undefined && (index.get(parent) ?? -1) > (index.get(id) ?? -1)
      })
      if (!child) break
      warn('child-below-parent', `/elements/${child}`, elements[child].parent)
      page.order.splice(index.get(child)!, 1)
      page.order.splice(page.order.indexOf(elements[child].parent!) + 1, 0, child)
    }
  }
}
