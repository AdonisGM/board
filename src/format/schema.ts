import Type, { type TSchema } from 'typebox'
import { FILL_COLORS, HEX_COLOR, INK_COLORS, TEXT_SIZES } from './colors'
import { ID_PATTERN } from './links'
import { FORMAT_NAME, FORMAT_VERSION } from './version'

// Single source for the .board format: TypeScript types come from Static<>, the
// published JSON Schema from publishedSchema(), and the loader validates against
// the same objects.

export { ID_PATTERN }
export const SECTION_TITLE_BAND = 28

const Id = Type.String({ pattern: ID_PATTERN })
const idMap = <T extends TSchema>(value: T) => Type.Record(Id, value, { additionalProperties: false })
const Timestamp = Type.String({ format: 'date-time' })
const Point = Type.Tuple([Type.Number(), Type.Number()])
const Hex = Type.String({ pattern: HEX_COLOR })

export const FillColor = Type.Union([Type.Enum([...FILL_COLORS]), Hex])
export const InkColor = Type.Union([Type.Enum([...INK_COLORS]), Hex])
export const TextSize = Type.Union([
  Type.Enum(Object.keys(TEXT_SIZES) as (keyof typeof TEXT_SIZES)[]),
  Type.Number({ exclusiveMinimum: 0, maximum: 1000 }),
])
export const TextAlign = Type.Enum(['left', 'center', 'right'])
export const Side = Type.Enum(['top', 'right', 'bottom', 'left', 'auto'])
export const ArrowHead = Type.Enum(['none', 'arrow', 'circle'])

export const SHAPE_KINDS = [
  'rect',
  'rounded',
  'ellipse',
  'diamond',
  'pill',
  'hexagon',
  'parallelogram',
  'database',
  'queue',
  'document',
  'cloud',
  'person',
  'note',
] as const

const common = {
  id: Id,
  x: Type.Number(),
  y: Type.Number(),
  w: Type.Number({ minimum: 0 }),
  h: Type.Number({ minimum: 0 }),
  rotation: Type.Optional(Type.Number()),
  opacity: Type.Optional(Type.Number({ minimum: 0, maximum: 1 })),
  groups: Type.Optional(Type.Array(Id)),
  locked: Type.Optional(Type.Boolean()),
  parent: Type.Optional(Id),
  href: Type.Optional(Type.String({ maxLength: 2048 })),
  by: Type.Optional(Type.String({ maxLength: 200 })),
  createdAt: Type.Optional(Timestamp),
  updatedAt: Type.Optional(Timestamp),
}

const element = <N extends string, P extends Record<string, TSchema>>(name: string, type: N, props: P) =>
  Type.Object({ ...common, type: Type.Literal(type), ...props }, { title: name, additionalProperties: false })

export const ShapeSchema = element('Shape', 'shape', {
  kind: Type.Enum([...SHAPE_KINDS]),
  color: Type.Optional(FillColor),
  stroke: Type.Optional(InkColor),
  hollow: Type.Optional(Type.Boolean()),
  text: Type.Optional(Type.String()),
  size: Type.Optional(TextSize),
  textAlign: Type.Optional(TextAlign),
})

export const TextSchema = element('Text', 'text', {
  text: Type.String(),
  size: Type.Optional(TextSize),
  wrap: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
  textAlign: Type.Optional(TextAlign),
  color: Type.Optional(InkColor),
  placeholder: Type.Optional(Type.String()),
})

export const ContainerSchema = element('Container', 'container', {
  title: Type.String(),
  color: Type.Optional(FillColor),
})

// An arrow's box is derived from its ends, so x, y, w and h may be left out.
export const ArrowSchema = Type.Object(
  {
    ...common,
    x: Type.Optional(Type.Number()),
    y: Type.Optional(Type.Number()),
    w: Type.Optional(Type.Number({ minimum: 0 })),
    h: Type.Optional(Type.Number({ minimum: 0 })),
    type: Type.Literal('arrow'),
    from: Type.Union([Id, Point]),
    to: Type.Union([Id, Point]),
    fromSide: Type.Optional(Side),
    toSide: Type.Optional(Side),
    route: Type.Optional(Type.Enum(['elbow', 'straight', 'curve'])),
    bends: Type.Optional(Type.Array(Point)),
    label: Type.Optional(Type.String()),
    dash: Type.Optional(Type.Boolean()),
    heads: Type.Optional(Type.Tuple([ArrowHead, ArrowHead])),
    color: Type.Optional(InkColor),
    width: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 64 })),
  },
  { title: 'Arrow', additionalProperties: false },
)

export const StrokeSchema = element('Stroke', 'stroke', {
  points: Type.Array(Type.Number(), { minItems: 4 }),
  pressure: Type.Optional(Type.Array(Type.Number({ minimum: 0, maximum: 1 }))),
  color: Type.Optional(InkColor),
  width: Type.Optional(Type.Number({ exclusiveMinimum: 0, maximum: 200 })),
})

export const ImageSchema = element('Image', 'image', {
  src: Id,
  crop: Type.Optional(
    Type.Object(
      {
        zoom: Type.Number({ minimum: 1 }),
        x: Type.Number({ minimum: 0, maximum: 1 }),
        y: Type.Number({ minimum: 0, maximum: 1 }),
      },
      { additionalProperties: false },
    ),
  ),
  alt: Type.Optional(Type.String()),
})

export const TableSchema = element('Table', 'table', {
  cols: idMap(Type.Object({ at: Type.Number(), w: Type.Number({ exclusiveMinimum: 0 }) }, { additionalProperties: false })),
  rows: idMap(
    Type.Object(
      { at: Type.Number(), h: Type.Optional(Type.Number({ exclusiveMinimum: 0 })), cells: idMap(Type.String()) },
      { additionalProperties: false },
    ),
  ),
  fills: Type.Optional(idMap(idMap(FillColor))),
  heat: Type.Optional(
    Type.Object(
      {
        axis: Type.Enum(['row', 'col']),
        id: Id,
        from: Type.Optional(FillColor),
        to: Type.Optional(FillColor),
      },
      { additionalProperties: false },
    ),
  ),
  spans: Type.Optional(
    Type.Array(
      Type.Object(
        {
          row: Id,
          col: Id,
          rows: Type.Integer({ minimum: 1 }),
          cols: Type.Integer({ minimum: 1 }),
        },
        { additionalProperties: false },
      ),
    ),
  ),
  size: Type.Optional(TextSize),
  textAlign: Type.Optional(TextAlign),
})

export const HtmlSchema = element('Html', 'html', {
  html: Type.String({ maxLength: 1_000_000 }),
  state: Type.Optional(Type.Unknown()),
})

// href is required here, so it is taken out of the common fields rather than overridden.
const { href: _optionalHref, ...commonWithoutHref } = common
export const LinkSchema = Type.Object(
  {
    ...commonWithoutHref,
    type: Type.Literal('link'),
    title: Type.String(),
    kind: Type.Optional(Type.String({ maxLength: 40 })),
    href: Type.String({ minLength: 1, maxLength: 2048 }),
  },
  { title: 'Link', additionalProperties: false },
)

export const StickerSchema = element('Sticker', 'sticker', {
  emoji: Type.String({ minLength: 1, maxLength: 32 }),
  on: Type.Optional(Id),
})

export const ELEMENT_SCHEMAS = {
  shape: ShapeSchema,
  text: TextSchema,
  container: ContainerSchema,
  arrow: ArrowSchema,
  stroke: StrokeSchema,
  image: ImageSchema,
  table: TableSchema,
  html: HtmlSchema,
  link: LinkSchema,
  sticker: StickerSchema,
} as const

export type ElementType = keyof typeof ELEMENT_SCHEMAS
export const ELEMENT_TYPES = Object.keys(ELEMENT_SCHEMAS) as ElementType[]

export const ElementSchema = Type.Union([
  ShapeSchema,
  TextSchema,
  ContainerSchema,
  ArrowSchema,
  StrokeSchema,
  ImageSchema,
  TableSchema,
  HtmlSchema,
  LinkSchema,
  StickerSchema,
])

export const PageSchema = Type.Object(
  { id: Id, title: Type.String(), order: Type.Array(Id) },
  { title: 'Page', additionalProperties: false },
)

export const MetaSchema = Type.Object(
  {
    title: Type.String(),
    created: Timestamp,
    updated: Timestamp,
    theme: Type.Optional(Type.Enum(['dark', 'light'])),
  },
  { title: 'Meta', additionalProperties: false },
)

// Exactly one of data (base64) or path (inside the zip) is set; the loader checks that.
export const AssetSchema = Type.Object(
  {
    mime: Type.String({ pattern: '^image/[a-z0-9.+-]+$' }),
    w: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
    h: Type.Optional(Type.Number({ exclusiveMinimum: 0 })),
    name: Type.Optional(Type.String()),
    data: Type.Optional(Type.String()),
    path: Type.Optional(Type.String({ pattern: '^assets/[^/]+$' })),
  },
  { title: 'Asset', additionalProperties: false },
)

const Reply = Type.Object(
  { id: Id, by: Type.Optional(Type.String({ maxLength: 200 })), createdAt: Timestamp, text: Type.String() },
  { additionalProperties: false },
)

export const CommentSchema = Type.Object(
  {
    id: Id,
    at: Type.Union([
      Type.Object({ element: Id }, { additionalProperties: false }),
      Type.Object({ page: Id, x: Type.Number(), y: Type.Number() }, { additionalProperties: false }),
    ]),
    by: Type.Optional(Type.String({ maxLength: 200 })),
    createdAt: Timestamp,
    text: Type.String(),
    resolved: Type.Optional(Type.Boolean()),
    replies: Type.Optional(Type.Array(Reply)),
  },
  { title: 'Comment', additionalProperties: false },
)

export const BoardSchema = Type.Object(
  {
    format: Type.Literal(FORMAT_NAME),
    version: Type.Integer({ minimum: 1 }),
    meta: MetaSchema,
    pages: Type.Array(PageSchema, { minItems: 1 }),
    elements: idMap(ElementSchema),
    assets: Type.Optional(idMap(AssetSchema)),
    comments: Type.Optional(idMap(CommentSchema)),
  },
  { title: 'Board', additionalProperties: false },
)

// The envelope checks the top level only; elements, assets and comments are
// checked one by one so a single bad entry does not reject the whole file.
export const EnvelopeSchema = Type.Object(
  {
    format: Type.Literal(FORMAT_NAME),
    version: Type.Integer({ minimum: 1 }),
    meta: MetaSchema,
    pages: Type.Array(PageSchema, { minItems: 1 }),
    elements: Type.Record(Type.String(), Type.Unknown()),
    assets: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    comments: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: false },
)

const plain = (schema: unknown) => JSON.parse(JSON.stringify(schema)) as Record<string, unknown>

// Draft-07 because TypeBox writes tuples as draft-07 'items' arrays, and it is the
// draft editors support best. Element variants live in 'definitions' for readability.
export function publishedSchema(): Record<string, unknown> {
  const definitions: Record<string, unknown> = {}
  for (const schema of Object.values(ELEMENT_SCHEMAS)) {
    const def = plain(schema)
    definitions[def.title as string] = def
  }
  const board = plain(BoardSchema)
  const properties = board.properties as Record<string, Record<string, unknown>>
  properties.elements.patternProperties = {
    [ID_PATTERN]: { oneOf: Object.keys(definitions).map((name) => ({ $ref: `#/definitions/${name}` })) },
  }
  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: `urn:adonisgm:board:format:${FORMAT_VERSION}`,
    description: `AdonisGM Board file, format version ${FORMAT_VERSION}. See FORMAT.md.`,
    ...board,
    definitions,
  }
}
