---
name: adonisgm-board
description: Create and edit whiteboards as .board files for AdonisGM Board, a self-hosted whiteboard app that opens .board files. Covers sticky notes, shapes, flowcharts, process and architecture diagrams, mind maps, sections, arrows, tables, link cards and emoji votes. Use this skill whenever the user asks for a whiteboard, board, canvas, diagram, flowchart, mind map, user journey, retro or brainstorming board, kanban-style board, sticky notes or a ".board" file, or uploads a .board file to change it, even if they never name the app. Also use it for Vietnamese requests such as "vẽ sơ đồ", "tạo board", "bảng trắng", "giấy nhớ", "sơ đồ luồng". The result is always a validated .board file the user opens in Board.
---

# AdonisGM Board files

A `.board` file is a JSON document that the Board app opens as an infinite whiteboard. Your job is to turn the user's request into a file that opens cleanly and looks deliberate: aligned to the grid, nothing overlapping, text that fits its shapes, and arrows that connect the right things.

The user opens the result in Board with **File › Open** (⌘O) or by dropping the file onto the page.

## Workflow

1. **Work out the content before the layout.** List the items, how they group, and what connects to what. Pick a structure that fits: a left-to-right flow, columns (retro, kanban), a grid of notes, a tree (mind map, org chart), or a top-to-bottom process.
2. **Write a Python script with `scripts/boardkit.py`** rather than typing JSON by hand. Compute coordinates in loops from a few constants (column width, row height, gap), so spacing is consistent and nothing overlaps. Every helper call returns the element id, which you pass to arrows and as `parent`.
3. **Save and validate.** `Board.save()` writes the file and runs `scripts/validate.py`. Fix every error. Fix warnings too unless you meant it (an overlap you intended, say). Re-run until it reports OK.
4. **Deliver the file** with a short kebab-case name (`login-flow.board`) and tell the user in a sentence or two what is on the board and how to open it.

```python
import sys; sys.path.insert(0, "<path to this skill>/scripts")
from boardkit import Board, snap

b = Board("Sprint retro")
p = b.pages[0]
p.text("Sprint 14 retro", 0, 0, size="title")
columns = [("Went well", "green"), ("To improve", "pink"), ("Actions", "blue")]
for i, (title, color) in enumerate(columns):
    x = i * 432
    sec = p.section(title, x, 120, 408, 456, color=color)
    for j, idea in enumerate(ideas[title]):
        p.note(idea, x + 24 + (j % 2) * 192, 144 + (j // 2) * 192, parent=sec)
    p.fit_section(sec)
b.save("sprint-14-retro.board")
```

To **edit an uploaded board**, load it with `json`, change only what was asked, keep every id and any field you do not recognise, set `meta.updated` to now, then validate with `python3 scripts/validate.py file.board` and deliver it under the same name. When you add elements, append their ids to the right page's `order` (children after their section, arrows after the boxes they join).

## Layout

Positions and sizes are in world units: at 100 % zoom one unit is one pixel. The background grid has a step of **24**, so keep `x`, `y`, `w` and `h` on multiples of 24 (12 at a pinch). All coordinates are absolute, including those of elements inside a section.

| Thing | Good default size |
| --- | --- |
| Sticky note | 168 × 168 (144 × 144 when there are many) |
| Process step (`rounded`, `rect`) | 192 × 96, or 168 × 72 for short labels |
| Decision (`diamond`) | 168 × 120 |
| Database, queue, document, cloud | 168 × 120 |
| Person | 96 × 120 |
| Title text | `size: "title"` (48), about 60 tall |
| Paragraph text | `size: "body"` with `wrap` 360–480 |
| Link card | 240 × 72 |
| Sticker | 28 × 28 to 40 × 40 |

- **Spacing:** at least 24 between boxes, 48–96 between groups. In a flow, put steps about 240 apart horizontally or 144 apart vertically so arrows have room for their labels.
- **Sections** (`container`) draw their title in a 28-unit band *above* `y`, so leave at least 48 between a section and whatever is above it. Pad children 24 inside the frame; `fit_section()` does this for you.
- **Text must fit.** A character is about half the font size wide and a line is 1.4 × the font size tall. A 192-wide shape holds roughly 18 characters per line at `body` size. Keep shape labels short and put detail in a note or text element instead.
- **Drawing order** is `pages[].order`, first is bottom. Sections come before their children; arrows and stickers last. `boardkit` sorts this for you.
- Read left to right, top to bottom. Start the board near (0, 0); the app fits the view to the content when it opens.

## Elements

Every element has `id`, `type`, `x`, `y`, `w`, `h` (arrows omit the box), and may have `rotation` (degrees), `opacity` (0–1), `parent` (a section id), `groups`, `locked`, `href`, `by`, `createdAt`, `updatedAt`.

| `type` | Key fields |
| --- | --- |
| `shape` | `kind`: `rect`, `rounded`, `ellipse`, `diamond`, `pill`, `hexagon`, `parallelogram`, `database`, `queue`, `document`, `cloud`, `person`, `note` (sticky note). `text`, `size`, `textAlign`, `color` (fill), `stroke` (outline), `hollow` |
| `text` | `text`, `size` (`small` 14, `body` 16, `large` 28, `title` 48, `huge` 96, or a number), `wrap` (width to wrap at), `textAlign`, `color`, `placeholder` |
| `container` | Section: `title`, `color`. Children point to it with `parent` |
| `arrow` | `from`, `to` (element id, or `[x, y]`), `fromSide`/`toSide` (`top`, `right`, `bottom`, `left`, `auto`), `route` (`elbow` default, `straight`, `curve`), `bends` (`[[x, y], …]`), `label`, `dash`, `heads` (`["none", "arrow"]` default; each `none`, `arrow`, `circle`), `color`, `width` |
| `stroke` | Freehand: `points` `[x0, y0, x1, y1, …]` relative to `x`, `y`; `pressure`, `color`, `width` |
| `image` | `src` (an asset id), `crop`, `alt`, `href` |
| `table` | `cols` `{id: {at, w}}`, `rows` `{id: {at, cells: {colId: text}}}`, first row is the header; `fills`, `heat`, `spans` |
| `html` | `html` (a full page run in a sandbox, no network), `state` |
| `link` | Card: `title`, `href` (URL or `#element-id`), `kind` (`website`, `board`, `video`, `doc`) |
| `sticker` | `emoji`, `on` (element it sticks to). Two or more of the same emoji on one element show a vote count |

Text in shapes, text elements and table cells supports `**bold**`, `*italic*`, `***both***`, `` `code` ``, `[label](url)`, lines starting with `- ` or `1. `, and `\n` for line breaks. Nothing else is interpreted.

**Arrows:** connect them by element id so they follow the boxes. Leave sides on `auto` unless the route looks wrong, then pick sides that face each other. Use `straight` between neighbours on one line, `elbow` for diagrams, `curve` for loose mind-map links, and `bends` to steer around a box in the way. Keep labels to a word or two.

**Links:** any element's `href`, a link card or a Markdown link can be `https://…`, `mailto:…` or `#element-id`. An `#id` link flies the camera to that element, even on another page, so use link cards to tie pages together.

**Images:** call `b.add_image(path)` to embed a file as an asset and get its id, then add `{"type": "image", "src": asset_id, …}` with the image's aspect ratio.

## Colours

Use colour tokens, not hex, so the board looks right in both dark and light mode. Hex `#rrggbb` works but stays the same in both themes.

- **Fill** (shapes, notes, sections, table cells): `yellow`, `peach`, `pink`, `green`, `blue`, `purple`, `white`, `grey`. Notes default to yellow, other shapes to white, sections to grey.
- **Ink** (text, outlines, arrows, strokes): `ink` (default), `terracotta`, `blue`, `green`, `purple`.

Give colour a meaning and keep to two or three fills per board, for example one colour per column, per actor, or per status.

## Mistakes to avoid

These come from older descriptions of the format and are rejected by the validator:

- `page` on elements: page membership comes only from `pages[].order`, and every element must appear in exactly one `order`.
- `children` on a section: set `parent` on each child instead.
- `target` on a link card: use `href: "#element-id"`.
- `note: true` on a shape: use `kind: "note"`.
- Table cells directly on a row: put them in `rows[rowId].cells`.
- `state` as a JSON string on an `html` element: store the value itself.
- An image `src` that is a URL or data URI: images must be assets.

## References

- `references/format.md`: the full format specification. Read section 8 for every field of an element type, and section 12 for what the app repairs on load.
- `references/board.schema.json`: the JSON Schema the validator uses.
- `references/example.board`: a two-page board that uses every element type. Copy patterns from it when unsure.
- `scripts/validate.py`: `python3 scripts/validate.py file.board [--json]` checks the schema, references and layout.
- `scripts/boardkit.py`: the Python helper used above; read its docstrings for the remaining options.
