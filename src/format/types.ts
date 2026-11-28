import type { Static } from 'typebox'
import type {
  ArrowSchema,
  AssetSchema,
  BoardSchema,
  CommentSchema,
  ContainerSchema,
  ElementSchema,
  HtmlSchema,
  ImageSchema,
  LinkSchema,
  MetaSchema,
  PageSchema,
  ShapeSchema,
  StickerSchema,
  StrokeSchema,
  TableSchema,
  TextSchema,
} from './schema'

export type BoardFile = Static<typeof BoardSchema>
export type Meta = Static<typeof MetaSchema>
export type Page = Static<typeof PageSchema>
export type Asset = Static<typeof AssetSchema>
export type Comment = Static<typeof CommentSchema>

export type Element = Static<typeof ElementSchema>
export type ShapeElement = Static<typeof ShapeSchema>
export type TextElement = Static<typeof TextSchema>
export type ContainerElement = Static<typeof ContainerSchema>
export type ArrowElement = Static<typeof ArrowSchema>
export type StrokeElement = Static<typeof StrokeSchema>
export type ImageElement = Static<typeof ImageSchema>
export type TableElement = Static<typeof TableSchema>
export type HtmlElement = Static<typeof HtmlSchema>
export type LinkElement = Static<typeof LinkSchema>
export type StickerElement = Static<typeof StickerSchema>

// What the loader hands to the app: optional maps are always present.
export type Board = Omit<BoardFile, 'assets' | 'comments'> & {
  assets: Record<string, Asset>
  comments: Record<string, Comment>
}
