---
name: adonisgm-board
description: Create and edit whiteboards as .board files for AdonisGM Board, a self-hosted whiteboard app that opens .board files. Covers sticky notes, shapes, flowcharts, process and architecture diagrams, mind maps, sections, arrows, tables, link cards, emoji votes, math formulas in LaTeX and BPMN diagrams. Use this skill whenever the user asks for a whiteboard, board, canvas, diagram, flowchart, mind map, user journey, retro or brainstorming board, kanban-style board, sticky notes or a ".board" file, or uploads a .board file to change it, even if they never name the app. Also use it for Vietnamese requests such as "vẽ sơ đồ", "tạo board", "bảng trắng", "giấy nhớ", "sơ đồ luồng". The result is always a validated .board file the user opens in Board.
---

# AdonisGM Board files

A `.board` file is a JSON document that the Board app opens as an infinite whiteboard. Your job is to turn the user's request into a file that opens cleanly and looks deliberate: aligned to the grid, nothing overlapping, text that fits its shapes, and arrows that connect the right things.

The user opens the result in Board with **File › Open** (⌘O) or by dropping the file onto the page.

## Workflow

1. **Work out the content before the layout.** List the items, how they group, and what connects to what. Pick a structure that fits: a left-to-right flow, columns (retro, kanban), a grid of notes, a tree (mind map, org chart), or a top-to-bottom process.
2. **Write a Python script with `scripts/boardkit.py`** rather than typing JSON by hand. Compute coordinates in loops from a few constants (column width, row height, gap), so spacing is consistent and nothing overlaps. Every helper returns the element id, which you pass to arrows and as `parent`. Set `sys.dont_write_bytecode = True` before importing it, so Python does not write a `__pycache__` folder into the skill.
3. **Save and validate.** `Board.save()` writes the file and runs the validator itself, printing the same report as `python3 scripts/validate.py file.board`, so there is no need to run it again. Fix every error. Fix warnings too unless you meant it (an overlap you intended, say): they flag overlapping boxes, text that will not fit, arrows that run through other boxes, and elements sticking out of their section. Re-run until it prints `OK`.
4. **Deliver the file** with a short kebab-case name (`login-flow.board`) and tell the user in a sentence or two what is on the board, any assumption you made, and how to open it. When the user gives no title, name the board after its content, in the user's language.

```python
import sys
sys.dont_write_bytecode = True
sys.path.insert(0, "<path to this skill>/scripts")
from boardkit import Board

roadmap = {"Now": ["Search"], "Next": ["Offline mode", "Comments"], "Later": ["Plugins"]}
colors = {"Now": "green", "Next": "blue", "Later": "purple"}

b = Board("Product roadmap")
p = b.pages[0]
p.text("Product roadmap", 0, 0, size="title")
sections = []
for i, column in enumerate(roadmap):
    x = i * 264
    sec = p.section(column, x, 120, 240, 240)   # sized properly by fit_sections below
    for j, item in enumerate(roadmap[column]):
        p.note(item, x + 24, 144 + j * 192, color=colors[column], parent=sec)
    sections.append(sec)
p.fit_sections(sections)          # same top and height for every column
b.save("product-roadmap.board")
```

To **edit an uploaded board**, open it with `Board.load(path)`. It keeps every element, id, field and the drawing order exactly as they were, adds what you create (new boxes just below the board's first arrow, new arrows and stickers on top), and updates `meta.updated`. Use `b.find("api gateway")` to get the ids of existing elements by their text (case and accents are ignored); call it before adding elements whose text repeats the query. Change only what the user asked for, place new things in free space next to what is there, and deliver the file under its original name. If the validator reports problems in parts of the uploaded board you did not touch (a field from a newer app version, say), leave them as they are and mention them to the user; only what you added has to be free of errors and warnings.

A `.board` file that starts with the bytes `BOARDENC` is **locked with a password** in Board: it is encrypted, and neither you nor the scripts can read or edit it (the validator says so). Don't try to guess the password or rebuild the board from its name. Ask the user to remove the password in Board (File › Password… › Remove password), save, and upload it again. They can set it again after your changes.

```python
b = Board.load("architecture.board")
p = b.pages[0]
gateway = b.find("API Gateway", type="shape")[0]
risks = p.section("Rủi ro", 1104, 72, 600, 216)
...
b.save("architecture.board")
```

## Layout

Positions and sizes are in world units: at 100 % zoom one unit is one pixel. The background grid has a step of **24**, so keep `x` and `y`, and the size of boxes, on multiples of 24 (12 at a pinch). Text elements may be any height. All coordinates are absolute, including those of elements inside a section.

| Thing | Good default size |
| --- | --- |
| Sticky note | 168 × 168 (144 × 144 when there are many) |
| Process step (`rounded`, `rect`) | 192 × 96, or 168 × 72 for short labels |
| Decision (`diamond`) | 192 × 144 |
| Database, queue, document, cloud | 168 × 144 |
| Person | 96 × 144 |
| Title text | `size: "title"` (48), 72 tall |
| Paragraph text | `size: "body"` with `wrap` 360–480 |
| Link card | 240 × 72 |
| Sticker | 28 × 28 to 40 × 40 |

- **Spacing:** at least 24 between boxes, 48–96 between groups. In a flow, put steps about 240 apart horizontally or 144 apart vertically so arrows have room for their labels.
- **Rows that line up:** put the centres of a row of shapes on one line. A shape of height `h` centred on `cy` has `y = cy - h / 2`; heights that are multiples of 48 (96, 144) keep that `y` on the grid, so a 96-tall step and a 144-tall diamond share a centre line.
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
| `table` | `cols` `{id: {at, w}}`, `rows` `{id: {at, h?, cells: {colId: text}}}`, first row is the header; a row's `h` is its least height, and longer text still grows it; `fills`, `heat`, `spans` |
| `html` | `html` (a full page run in a sandbox, no network), `state`. Formulas and BPMN diagrams are `html` elements too: write them with `formula()` and `bpmn()` (below) |
| `link` | Card: `title`, `href` (URL or `#element-id`), `kind` (`website`, `board`, `video`, `doc`) |
| `sticker` | `emoji`, `on` (element it sticks to). Two or more of the same emoji on one element show a vote count |

Text in shapes, text elements and table cells supports `**bold**`, `*italic*`, `***both***`, `` `code` ``, `[label](url)`, lines starting with `- ` or `1. `, and `\n` for line breaks. Nothing else is interpreted.

**Arrows:** connect them by element id so they follow the boxes. An end on a box attaches at the middle of a side; `auto` picks the side facing the next point (the first bend, or the other end). An `elbow` route leaves that side straight out for 24 units, passes through every point in `bends` in order, and turns only at right angles; `straight` draws straight lines through the bends; `curve` draws a smooth curve. Use `straight` between neighbours on one line, `elbow` for diagrams, `curve` for loose mind-map links. Each bend is a corner the route passes through, so a detour needs one bend per corner: to loop back under a row, leave from the bottom, add a bend below the source and another below the target, then come up into it. `auto` only looks at the next point, so set both sides yourself on loop-backs and on arrows that go backwards. The validator warns when a route or its label crosses another box or a section's title. Keep labels to a word or two; the label sits at the middle of the route.

**Links:** any element's `href`, a link card or a Markdown link can be `https://…`, `mailto:…` or `#element-id`. An `#id` link flies the camera to that element, even on another page, so use link cards to tie pages together.

**Images:** call `b.add_image(path)` to embed a file as an asset and get its id, then add `{"type": "image", "src": asset_id, …}` with the image's aspect ratio.

**Formulas:** for real mathematics (fractions, sums, integrals, roots, matrices, equations lined up) call `p.formula(r"\int_0^1 x^2\,dx = \frac{1}{3}", x, y)`. Always pass a raw string (see the mistakes below). Write the LaTeX as you would between `$$` and `$$`, without them; `\\` starts a new line and `\begin{aligned} … \end{aligned}` lines equations up at `&`. The app draws it with KaTeX, which covers math only: no `\documentclass`, `\usepackage`, TikZ or chemistry (`\ce`). The formula is scaled to fill its frame, so the helper sizes the frame from the formula; to show it larger, scale `w` and `h` together. Keep simple things such as x², 50 % or O(n) as ordinary text, and put explanations in a text element beside the formula rather than in `\text{}`. For a column of formulas in a table, leave those cells empty, give their rows room with `row_heights` (72 suits a one-line formula), and call `p.formula_in_cell(latex, table, row, col)`, which centres the formula in its cell and shrinks it if the cell is smaller. Keep the other cells of those rows short: text that wraps past the row's height makes the row taller and leaves the formula behind.

**BPMN diagrams:** to show a BPMN 2.0 file from Flowable, Camunda or bpmn.io as it is drawn there, call `p.bpmn(xml, x, y)`; the frame takes the drawing's shape. A file with no drawing (no `BPMNDiagram`, as code often writes them) cannot be shown this way, and the helper says so: draw the process with shapes and arrows instead.

## Colours

Use colour tokens, not hex, so the board looks right in both dark and light mode. Hex `#rrggbb` works but stays the same in both themes.

- **Fill** (shapes, notes, sections, table cells): `yellow`, `peach`, `pink`, `green`, `blue`, `purple`, `white`, `grey`. Notes default to yellow, other shapes to white, sections to grey.
- **Ink** (text, outlines, arrows, strokes): `ink` (default), `terracotta`, `blue`, `green`, `purple`.

Give colour a meaning and keep to two or three fills per board, for example one colour per column, per actor, or per status. Colour either a section or the notes inside it, not both; grey sections with coloured notes read well. When editing, reuse the colours the board already has, and add a new one only for something different in kind, such as risks on an architecture board.

## Mistakes to avoid

These come from older descriptions of the format and are rejected by the validator:

- `page` on elements: page membership comes only from `pages[].order`, and every element must appear in exactly one `order`.
- `children` on a section: set `parent` on each child instead.
- `target` on a link card: use `href: "#element-id"`.
- `note: true` on a shape: use `kind: "note"`.
- Table cells directly on a row: put them in `rows[rowId].cells`.
- `state` as a JSON string on an `html` element: store the value itself.
- An image `src` that is a URL or data URI: images must be assets.

**Single backslashes in LaTeX** break a formula without any error. In JSON and in ordinary Python strings `\f`, `\t`, `\n`, `\r` and `\b` are escapes, so `\frac`, `\theta`, `\times`, `\text`, `\nabla`, `\neq`, `\rho`, `\right` and `\beta` turn into control characters, tabs or line breaks, and the file is still valid JSON. Pass LaTeX to `formula()` as a raw string (`r"\frac{a}{b}"`), and in JSON written by hand double every backslash (`"\\frac{a}{b}"`). `formula()` refuses a formula holding control characters, and the validator warns about these and about `$$` left around a formula.

## References

- `references/format.md`: the full format specification. Read section 8 for every field of an element type, and section 12 for what the app repairs on load.
- `references/board.schema.json`: the JSON Schema the validator uses.
- `references/example.board`: a two-page board that uses every element type. Copy patterns from it when unsure.
- `scripts/validate.py`: `python3 scripts/validate.py file.board [--json]` checks the schema, references and layout.
- `scripts/boardkit.py`: the Python helper used above (`Board`, `Board.load`, `find`, and per page `note`, `shape`, `text`, `section`, `arrow`, `table`, `link`, `image`, `sticker`, `formula`, `formula_in_cell`, `bpmn`, `fit_section`, `fit_sections`); read its docstrings for the remaining options. Pass `id="…"` to any helper to choose an id yourself.
