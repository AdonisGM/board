# Board file format, version 1

Status: **final**. Version 1 is frozen: any later change to the format gets a new version number and a migration from version 1 (see [section 11](#11-versions-and-migration)).

A board file stores one whiteboard: its pages, the elements on them, embedded images and comments. The machine-readable definition is [`schema/board.schema.json`](schema/board.schema.json) (JSON Schema draft-07), generated from `src/format/schema.ts`. This document explains the rules the schema cannot express.

## Contents

1. [File container](#1-file-container)
2. [Top level](#2-top-level)
3. [Identifiers](#3-identifiers)
4. [Geometry](#4-geometry)
5. [Colours](#5-colours)
6. [Text](#6-text)
7. [Common element fields](#7-common-element-fields)
8. [Element types](#8-element-types)
9. [Pages, assets and comments](#9-pages-assets-and-comments)
10. [Links](#10-links)
11. [Versions and migration](#11-versions-and-migration)
12. [Loading rules](#12-loading-rules)
13. [Appendix: changes from the original specification](#appendix-changes-from-the-original-specification)

## 1. File container

A board is saved with the extension `.board`, in one of two forms:

| Form | When | Content |
| --- | --- | --- |
| JSON | Default | The board document, UTF-8, no byte order mark. |
| Zip | When embedded images exceed about 2 MB in total | `board.json` (the same document) and an `assets/` folder with one file per image. |
| Encrypted | When the board is locked with a password | One of the two forms above, encrypted, behind a 42-byte header. |

All forms use the same extension. A reader tells them apart by the first bytes: `PK\x03\x04` is a zip, `BOARDENC` is an encrypted board, `{` (after optional whitespace) is JSON. This lets an application overwrite a file it opened even when the save switches between forms.

In the zip form, assets reference their file with `path` (for example `assets/d4794b5b85e93ea2.svg`) instead of carrying `data`. Nothing else in the document changes.

The encrypted form wraps the bytes of a JSON or zip file exactly as they would be saved, so the document inside is an ordinary board of this version, and nothing in it records that it was encrypted. It is a container, not a format version: it has its own version byte. All numbers are big-endian.

| Offset | Bytes | Content |
| --- | --- | --- |
| 0 | 8 | `BOARDENC` in ASCII. |
| 8 | 1 | Container version: `1`. |
| 9 | 1 | Key derivation: `1` is PBKDF2-HMAC-SHA256. |
| 10 | 4 | Iterations. Board writes 600 000. |
| 14 | 16 | Salt. |
| 30 | 12 | Initialisation vector. |
| 42 | the rest | The inner file encrypted with AES-256-GCM, ending in the 16-byte tag. |

The 256-bit key is PBKDF2-HMAC-SHA256 of the password (UTF-8, in Unicode NFC) with the salt and the iteration count. The whole 42-byte header is the cipher's additional authenticated data, so a change to any byte of the file makes decryption fail; a reader cannot tell a wrong password from a damaged file. Every save draws a new initialisation vector, and every new password a new salt. A reader that does not know the container version or the key derivation says the file needs a newer version of the application; one that finds more than 10 000 000 iterations treats the file as damaged rather than spend minutes on it. Writers must never reuse an initialisation vector with the same key.

## 2. Top level

```json
{
  "format": "board",
  "version": 1,
  "meta": { "title": "Launch plan", "created": "2026-11-28T08:00:00.000Z", "updated": "2026-11-28T09:30:00.000Z", "theme": "dark" },
  "pages": [{ "id": "p-main", "title": "Main", "order": ["s-plan"] }],
  "elements": { "s-plan": { "id": "s-plan", "type": "shape", "kind": "rounded", "x": 0, "y": 0, "w": 192, "h": 96, "text": "Plan" } },
  "assets": {},
  "comments": {}
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `format` | `"board"` | Always this literal. |
| `version` | integer ≥ 1 | Format version of this document. See [section 11](#11-versions-and-migration). |
| `meta.title` | string | Board title. |
| `meta.created`, `meta.updated` | ISO 8601 date-time | Creation and last save time of the board. |
| `meta.theme` | `"dark"` or `"light"`, optional | Theme used for SVG and PNG export. It never overrides the theme the viewer chose in the app. |
| `pages` | array, at least one | Page order is the order of this array. |
| `elements` | object | Map from element id to element. |
| `assets` | object, optional | Map from asset id to asset. Readers treat a missing map as empty. |
| `comments` | object, optional | Map from comment id to comment. Readers treat a missing map as empty. |

Timestamps follow one convention: the board uses `created` and `updated` inside `meta`; elements, comments and replies use `createdAt` and `updatedAt`.

## 3. Identifiers

Every id (element, page, asset, comment, reply, table row and column) matches `^[A-Za-z0-9_-]{1,64}$`. Ids are safe to use in a URL fragment, which is how deep links (`#id`) and internal links work.

Element ids are unique across the whole board, not per page. An element's `id` field must equal its key in `elements`.

Asset ids should be the first 16 hexadecimal digits of the SHA-256 of the image bytes, so the same image added twice is stored once. Readers accept any valid id.

## 4. Geometry

Positions and sizes are in **world units**. At 100 % zoom one world unit is one CSS pixel. The background grid has a step of 24 units.

- `x`, `y` are the top-left corner of the element's box before rotation; `w`, `h` its size. All coordinates are absolute, including those of elements inside a section. Moving a section moves its children by rewriting their coordinates.
- `rotation` is in degrees, clockwise, around the centre of the box. Default 0.
- The order of ids in `pages[].order` is the drawing order, bottom first. It also decides which page an element belongs to.
- **Sections** keep their title outside the frame: the title band occupies the 28 units directly above the frame, from `y - 28` to `y`. A section's `x`, `y`, `w`, `h` describe the frame only. Anything that needs the visible extent of a section (selection outline, culling, zoom to fit, export bounds) must add the band.
- An arrow's box is derived from its two ends and bend points, so `x`, `y`, `w`, `h` are optional on arrows and ignored if present.
- A text element's `w` and `h` are the last measured size. Readers may measure again on load; the intent is carried by `wrap`.

## 5. Colours

Colours are stored as **tokens**, which the app maps to theme colours, so a board looks right in both dark and light mode. Any field that takes a token also accepts a hex colour `#rrggbb`, which is drawn as is in both themes.

The same token can appear in two palettes. Which palette applies depends on the field:

| Role | Fields | Tokens |
| --- | --- | --- |
| Fill | `shape.color`, `container.color`, table `fills` and `heat` | `yellow`, `peach`, `pink`, `green`, `blue`, `purple`, `white`, `grey` |
| Ink | `shape.stroke`, `text.color`, `arrow.color`, `stroke.color` | `ink`, `terracotta`, `blue`, `green`, `purple` |

So `"blue"` as a fill is a pale tint, and `"blue"` as ink is a strong blue.

## 6. Text

`size` accepts a token or a number of world units:

| Token | `small` | `body` | `large` | `title` | `huge` |
| --- | --- | --- | --- | --- | --- |
| Size | 14 | 16 | 28 | 48 | 96 |

Text in `text`, `shape.text` and table cells is plain text with a small Markdown subset:

| Syntax | Result |
| --- | --- |
| `**bold**` | bold |
| `*italic*` | italic |
| `***both***` | bold italic |
| `` `code` `` | inline code, set in JetBrains Mono |
| `[label](url)` | link, following the rules in [section 10](#10-links) |
| `- ` at the start of a line | bulleted list item |
| `1. ` at the start of a line | numbered list item |
| `\n` | line break |

Nothing else is interpreted: no headings, no images, no HTML.

## 7. Common element fields

Every element has these fields besides those of its type.

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `id` | id | | Equal to the key in `elements`. |
| `type` | string | | One of the ten types in [section 8](#8-element-types). |
| `x`, `y`, `w`, `h` | number | | See [section 4](#4-geometry). `w` and `h` are at least 0. |
| `rotation` | number | `0` | Degrees, clockwise. |
| `opacity` | number 0–1 | `1` | |
| `groups` | id[] | `[]` | Groups the element belongs to, innermost first. A group exists only as a shared id. |
| `locked` | boolean | `false` | Locked elements cannot be selected by clicking or changed. |
| `parent` | id | | The section that contains this element. See [section 8.3](#83-container-section). |
| `href` | string | | Link opened on click. See [section 10](#10-links). |
| `by` | string | | Name of the author. The app has no accounts, so this is free text. |
| `createdAt`, `updatedAt` | ISO 8601 | | |

## 8. Element types

### 8.1 `shape`

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `kind` | see below | | |
| `color` | fill | `yellow` for notes, `white` otherwise | Background. |
| `stroke` | ink | none | Outline. |
| `hollow` | boolean | `false` | Draws no background. |
| `text` | string | | Label, Markdown subset. |
| `size` | text size | `body` | |
| `textAlign` | `left`, `center`, `right` | `center` | |

`kind` is one of `rect`, `rounded`, `ellipse`, `diamond`, `pill`, `hexagon`, `parallelogram`, `database`, `queue`, `document`, `cloud`, `person` and `note`. A `note` is a sticky note: a rounded square in yellow by default, with a soft shadow.

<!-- example: element -->
```json
{ "id": "s-plan", "type": "shape", "kind": "rounded", "x": 0, "y": 0, "w": 192, "h": 96, "color": "yellow", "stroke": "ink", "text": "Plan", "size": "body", "textAlign": "center" }
```

<!-- example: element -->
```json
{ "id": "n-idea", "type": "shape", "kind": "note", "x": 216, "y": 0, "w": 144, "h": 144, "text": "Ship the viewer first" }
```

### 8.2 `text`

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `text` | string | | Markdown subset. |
| `size` | text size | `body` | |
| `wrap` | number | | Width at which lines wrap. Without it, the text grows on one line per paragraph. |
| `textAlign` | `left`, `center`, `right` | `left` | |
| `color` | ink | `ink` | |
| `placeholder` | string | | Grey text shown while `text` is empty, for example a question with a guessed answer. |

<!-- example: element -->
```json
{ "id": "t-intro", "type": "text", "x": 0, "y": 0, "w": 360, "h": 72, "text": "**Bold**, *italic* and `code`.\n- A list item", "size": "body", "wrap": 360, "color": "ink" }
```

### 8.3 `container` (section)

A section is a titled frame that holds other elements. Children point to it with `parent`; the section itself does not list them. A child must be on the same page and come after its section in `order`. Sections may nest, but parent chains must not loop.

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `title` | string | | Shown in the 28-unit band above the frame. |
| `color` | fill | `grey` | Tint of the frame. |

<!-- example: element -->
```json
{ "id": "c-ideas", "type": "container", "x": 0, "y": 168, "w": 480, "h": 320, "title": "Ideas", "color": "yellow" }
```

### 8.4 `arrow`

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `from`, `to` | id or `[x, y]` | | An element id, which the arrow follows when the element moves, or a fixed point. |
| `fromSide`, `toSide` | `top`, `right`, `bottom`, `left`, `auto` | `auto` | Side of the element the end attaches to. `auto` picks the side facing the other end. |
| `route` | `elbow`, `straight`, `curve` | `elbow` | Elbow routes use right angles. |
| `bends` | `[x, y][]` | `[]` | Points the route must pass through, to steer around other elements. |
| `label` | string | | Drawn at the middle of the route. |
| `dash` | boolean | `false` | |
| `heads` | `[from, to]` | `["none", "arrow"]` | Each end is `none`, `arrow` or `circle`. |
| `color` | ink | `ink` | |
| `width` | number | `2` | Line width in world units. |

<!-- example: element -->
```json
{ "id": "a-next", "type": "arrow", "from": "s-plan", "to": [480, 48], "fromSide": "right", "route": "elbow", "bends": [[300, 48]], "label": "next", "heads": ["none", "arrow"], "color": "terracotta" }
```

### 8.5 `stroke` (freehand)

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `points` | number[] | | `[x0, y0, x1, y1, …]` relative to the element's `x`, `y`. At least two points. With three or more the line is smoothed. |
| `pressure` | number[] 0–1 | | One value per point, from a pen. Without it the width is constant. |
| `color` | ink | `ink` | |
| `width` | number | `2` | Base line width. |

<!-- example: element -->
```json
{ "id": "st-1", "type": "stroke", "x": 0, "y": 0, "w": 120, "h": 20, "points": [0, 10, 40, 0, 80, 20, 120, 10], "pressure": [0.4, 0.7, 0.7, 0.4], "color": "ink", "width": 3 }
```

### 8.6 `image`

| Field | Type | Default | Notes |
| --- | --- | --- | --- |
| `src` | asset id | | The image lives in `assets`. Data URIs are converted to assets when pasted or imported. |
| `crop.zoom` | number ≥ 1 | `1` | How far the image is zoomed inside its box. |
| `crop.x`, `crop.y` | number 0–1 | `0.5` | Centre of the visible region, as a fraction of the image. |
| `alt` | string | | Text for screen readers and for search. |

SVG images are drawn as images, never inlined into the page, so scripts inside them do not run.

<!-- example: element -->
```json
{ "id": "img-chart", "type": "image", "x": 0, "y": 0, "w": 320, "h": 200, "src": "d4794b5b85e93ea2", "crop": { "zoom": 1.25, "x": 0.5, "y": 0.4 }, "href": "https://example.com", "alt": "Chart" }
```

### 8.7 `table`

| Field | Type | Notes |
| --- | --- | --- |
| `cols` | `{ id: { at, w } }` | `at` orders the columns, ascending. `w` is the column width. |
| `rows` | `{ id: { at, h?, cells } }` | `at` orders the rows. `h` is the row's least height: a row is as tall as its tallest cell's text, and never shorter than `h`. `cells` maps a column id to the cell text. The first row is the header and is drawn bold. |
| `fills` | `{ rowId: { colId: fill } }` | Background of single cells. |
| `heat` | `{ axis, id, from?, to? }` | Colours the cells of one column (`axis: "col"`) or row (`axis: "row"`) by their numeric value, from the `from` fill (lowest) to the `to` fill (highest). |
| `spans` | `{ row, col, rows, cols }[]` | Merges a block of cells, starting at the given row and column. |
| `size`, `textAlign` | | As for text. |

Ordering by `at` rather than by array position keeps every row and column addressable by id, so fills, heat and spans survive reordering.

<!-- example: element -->
```json
{
  "id": "tbl-plan", "type": "table", "x": 0, "y": 0, "w": 312, "h": 108,
  "cols": { "c-task": { "at": 0, "w": 216 }, "c-score": { "at": 1, "w": 96 } },
  "rows": {
    "r-head": { "at": 0, "cells": { "c-task": "Task", "c-score": "Score" } },
    "r-1": { "at": 1, "cells": { "c-task": "Format", "c-score": "9" } },
    "r-2": { "at": 2, "cells": { "c-task": "Viewer", "c-score": "6" } }
  },
  "fills": { "r-1": { "c-task": "green" } },
  "heat": { "axis": "col", "id": "c-score", "from": "white", "to": "green" }
}
```

### 8.8 `html` (embed)

A small web page that runs inside the board, for widgets such as counters or calculators.

| Field | Type | Notes |
| --- | --- | --- |
| `html` | string | A complete HTML document, up to 1 MB. |
| `state` | any JSON value | Data the page saved. |

The page runs in an `<iframe sandbox="allow-scripts">` without same-origin access, and the app prepends a Content Security Policy (`default-src 'none'`, inline scripts and styles, images from `data:` and `blob:` only), so it cannot load anything from the network. One gap cannot be closed by the browser: the page may navigate its own frame to another address. It can only take its own `html` and `state` with it.

The page gets a global `board` object:

| Call | Effect |
| --- | --- |
| `board.load()` | Returns the current `state`. |
| `board.save(value)` | Stores `value` as the new `state`. |
| `board.onLoad(fn)` | Calls `fn(state)` once the state is available. |

<!-- example: element -->
```json
{ "id": "h-counter", "type": "html", "x": 0, "y": 0, "w": 320, "h": 160, "html": "<button>Clicked 3 times</button>", "state": { "count": 3 } }
```

A page may ask for a viewer the app carries instead of holding code of its own, by containing `<meta name="board-embed" content="KIND">`. The app adds that viewer to the page when it runs it. An app without the viewer runs the page as it is, so the page should also say in plain words what it holds. This adds nothing to the format: such an element is an ordinary embed. Two kinds exist:

| Kind | `state` | Shown as |
| --- | --- | --- |
| `bpmn` | `{ "bpmn": "…" }`, the XML of a BPMN 2.0 diagram (`.bpmn`, `.bpmn20.xml`) | The diagram as BPMN draws it (bpmn-js), filling the frame. Read-only. |
| `latex` | `{ "latex": "…" }`, a formula in LaTeX math, without `$$` around it; `\\` starts a new line | The formula in display style (KaTeX), scaled to fill the frame with a 12 px margin, centred. |

<!-- example: element -->
```json
{ "id": "h-process", "type": "html", "x": 0, "y": 0, "w": 640, "h": 240, "html": "<meta name=\"board-embed\" content=\"bpmn\">\n<p>A BPMN diagram, drawn by Board 1.8 and later.</p>", "state": { "bpmn": "<definitions xmlns=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" …>…</definitions>" } }
```

<!-- example: element -->
```json
{ "id": "h-euler", "type": "html", "x": 0, "y": 0, "w": 160, "h": 56, "html": "<meta name=\"board-embed\" content=\"latex\">\n<p>A formula in LaTeX, drawn by Board 1.9 and later.</p>", "state": { "latex": "e^{i\\pi} + 1 = 0" } }
```

### 8.9 `link` (card)

| Field | Type | Notes |
| --- | --- | --- |
| `title` | string | |
| `kind` | string, optional | A short hint for the icon, such as `website`, `board` or `video`. |
| `href` | string | Required. An external URL, or `#id` to fly to an element of this board. |

<!-- example: element -->
```json
{ "id": "l-plan", "type": "link", "x": 0, "y": 0, "w": 240, "h": 72, "title": "Jump to the plan", "kind": "board", "href": "#tbl-plan" }
```

### 8.10 `sticker`

| Field | Type | Notes |
| --- | --- | --- |
| `emoji` | string | One emoji. |
| `on` | id, optional | The element the sticker is stuck to. It moves with that element. |

Stickers count as votes: the app shows a count when the same emoji is stuck to the same element two or more times.

<!-- example: element -->
```json
{ "id": "sk-vote", "type": "sticker", "x": 168, "y": -12, "w": 28, "h": 28, "emoji": "😀", "on": "s-plan" }
```

## 9. Pages, assets and comments

**Page**: `{ id, title, order }`. Every element appears in exactly one page's `order`.

**Asset**: an image used by `image` elements.

| Field | Type | Notes |
| --- | --- | --- |
| `mime` | string | `image/png`, `image/jpeg`, `image/svg+xml`, … |
| `w`, `h` | number, optional | Natural size in pixels, so crops can be laid out before the image loads. |
| `name` | string, optional | Original file name. |
| `data` | base64 string | The image bytes. Used in the JSON form. |
| `path` | string | `assets/<file>` inside the zip. Used in the zip form. |

Exactly one of `data` and `path` is present.

**Comment**: pinned to an element or to a point on a page, with a flat list of replies.

```json
{
  "id": "cm-1",
  "at": { "element": "s-plan" },
  "by": "Tung",
  "createdAt": "2026-11-28T08:00:00.000Z",
  "text": "Should this be wider?",
  "resolved": false,
  "replies": [{ "id": "cm-1-r1", "by": "Linh", "createdAt": "2026-11-28T09:00:00.000Z", "text": "Keep it." }]
}
```

A comment on a point uses `"at": { "page": "p-main", "x": 792, "y": 120 }`; the page is needed because coordinates repeat across pages.

## 10. Links

Any element may carry `href`, and Markdown text may contain `[label](url)`. Only three forms are followed:

- `http://…` and `https://…`, opened in a new tab;
- `mailto:…`;
- `#id`, which flies the camera to that element, switching page if needed.

Anything else, such as `javascript:` or `data:`, is never followed. An element `href` with another scheme is removed when the file is loaded; a Markdown link with another scheme is drawn as plain text, and the text itself is left unchanged. Board files are shared between people, so a file must never be able to run code in the app.

## 11. Versions and migration

`version` is the format version the document was written in. The app keeps a chain of migrations, each one upgrading a document from version N to N + 1, and applies them in order on load, so files from any earlier version open. Steps are never removed.

A file with a **newer** version than the app understands is still opened as far as possible, but read-only: the app does not overwrite it and offers to save a copy instead, so data it does not know about is never lost.

## 12. Loading rules

A loader checks a file in three tiers.

1. **Envelope.** `format`, `version`, `meta`, `pages` and the three maps must be valid. If not, the file is rejected with an error message and nothing is opened.
2. **Entries.** Each element, asset and comment is checked on its own against its schema. An invalid entry is dropped and listed; the rest of the board opens.
3. **References.** Rules a JSON Schema cannot express are checked next, and repaired in the smallest possible way:

| Problem | Repair |
| --- | --- |
| An id in `order` has no element | Removed from `order`. |
| An element is in two `order` lists | Kept in the first. |
| An element is in no `order` | Appended to the first page. |
| `id` differs from its key | The key wins. |
| `parent` is missing, not a section, or on another page | `parent` is removed. |
| Parent chain loops | The link that closes the loop is removed. |
| A child comes before its section in `order` | The child moves to just after the section. |
| An arrow end points to a missing element | The arrow is dropped. |
| A sticker's `on` is missing | `on` is removed; the sticker stays where it is. |
| An image's asset is missing | Kept; drawn as a placeholder. |
| `href` uses an unsafe scheme | `href` is removed; a link card without a safe `href` is dropped. |
| `#id` link target is missing | Kept; reported. |
| Odd number of stroke coordinates | The stroke is dropped. |
| `pressure` length does not match the points | `pressure` is removed. |
| Table cells, fills, heat or spans name unknown rows or columns | Those references are removed. |
| A comment's element or page is missing | The comment is dropped. |
| An asset has neither or both of `data` and `path` | The asset is dropped. |

Fields the schema does not know are reported as warnings but kept, and written back on save. A file edited by hand or by a newer tool therefore loses nothing. The published JSON Schema is deliberately stricter (`additionalProperties: false`) so that editors flag typos while a file is being written; readers stay lenient.

Every dropped entry and every repair is listed for the user. If anything was dropped, the first save over the original file asks for confirmation.

## Appendix: changes from the original specification

Version 1 differs from the first written specification in these places. The importer for the Claude whiteboard element JSON applies the same mapping.

Elements copied in the Claude whiteboard itself reach the clipboard as HTML with a `data-appifact-object` attribute: base64 of `{ "appifact": 1, "kind": "whiteboard-elements", "data": [ …elements ] }`. Pasting reads that array with the same importer, plus what the copied elements show of the whiteboard's own shape: a section's title is its `text`, an arrow's heads are one word in `head` (`"end"`, `"start"`, `"both"` or `"none"`), text has no box (one is estimated from its words, `size` and `wrap`), and sections carry no `children` (an element lying wholly inside a section becomes its child).

Copying in the board writes the same clipboard shape, so the copy pastes into the whiteboard: plain text with the elements' words, and HTML whose span carries `data-appifact-object` with the elements in that shape (and the original specification's fields where the whiteboard's copy shows nothing else: `note: true`, `target`, rows holding their cells, `span`, `state` as a JSON string, images as data URIs). The same span carries `data-board-fragment` with the elements unchanged, which another board reads instead, so nothing is lost between boards.

| Original | Version 1 | Why |
| --- | --- | --- |
| `page` on every element | Removed; `pages[].order` decides the page | One source of truth for page membership and drawing order. |
| `container.children` | `parent` on each child | An element can only ever be in one section. |
| `rows[rowId][colId]` | `rows[rowId].cells[colId]` | A column id such as `at` could not clash with row fields, and the schema can be strict. |
| `span` | `spans: [{ row, col, rows, cols }]` | Spans are addressed by ids, like fills and heat. |
| Image `src` as a data URI | `src` is always an asset id | Images are stored once and can move into the zip. |
| `html.state` as a JSON string | `state` is a JSON value | Readable in the file; no double escaping. |
| Link card `target` | `href: "#id"` | One link mechanism for cards, any element and Markdown. |
| Shape flag `note` | `kind: "note"` | No meaningless combinations such as a note that is also an ellipse. |
| Smiley stickers as votes | Any emoji stuck twice or more to one element shows a count | No list of which emoji count as smileys. |
| Pen pressure, unspecified | `pressure` array, one value per point | |
