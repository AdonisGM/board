# AdonisGM | Board

A whiteboard that runs entirely in the browser. There is no server and no account: each board is a single `.board` file on your own device, which you open, edit and save again whenever you like. The app itself is a static site you can host anywhere.

![The example board in the dark theme](docs/images/board-dark.jpg)

![A selected note and its properties bar, in the light theme](docs/images/board-light.jpg)

## What it does

- **Elements:** sticky notes, twelve shapes, text with light Markdown (edited as it looks: bold, italic, code, links and lists stay drawn while typing), sections that carry what is inside them, arrows (straight, curved or elbow, attached to elements, with bends), freehand pen, images, tables (merged cells, colour scales), sandboxed HTML embeds, BPMN process diagrams drawn in a frame (pasted, dropped or picked in the Embed tool; drawn by bpmn-js), LaTeX formulas (typed in the Embed tool with a live preview; drawn by KaTeX), link cards to the web or to another spot on the board, and emoji stickers that count as votes.
- **Viewing:** several pages per board, picked from a list beside the title, search that ignores accents, links that fly to an element (with a button back to where you were), deep links (`#element-id`), dark and light themes. Big boards stay smooth: only what is on screen is drawn, and far out it switches to a single canvas.
- **Editing:** select, marquee, move with draw.io-style snapping to other elements, resize, rotate, group, lock, layer order, undo and redo, copy and paste (where the pointer is), and a shortcut for every tool. Help › Keyboard Shortcuts lists them all.
- **Files:** open and save `.board` files. In Chrome and Edge, Save writes over the file you opened; elsewhere it downloads a copy. If something else changes the file meanwhile, Board reads it again when you come back to the tab (or, with unsaved changes, says so and lets you choose), and Save asks before writing over it. Boards with more than 2 MB of images are saved as a zip. Every tab keeps a draft in the browser, so a reload or a crash loses nothing. A board can be locked with a password (File › Password…): its file and its draft are then encrypted and open only with the password. File › Lock Board (or the lock beside the title) takes an open board off the screen until its password is given. A board with a password also locks itself after 30 minutes with nothing done (File › Auto-Lock). Encrypting takes a moment, so the draft of a locked board can miss changes made in the second before the tab closes; the browser still warns about unsaved work.
- **Import:** Excalidraw, JSON Canvas (Obsidian) and the Claude whiteboard, from files or by pasting; BPMN 2.0 process diagrams (Flowable, Camunda, bpmn.io) as shapes, from File › Import.
- **Export:** PNG, SVG, PDF and JSON Canvas, of the current page, the selection, or (PDF) every page. Large exports run in the background with a progress bar and can be cancelled. Copying puts the elements on the clipboard in a form the Claude whiteboard can paste.
- **Offline and installable:** once visited, the app opens without a network, and it can be installed as an app; installed in Chrome or Edge, it opens `.board` files from the desktop.
- **Languages:** English and Vietnamese (View › Language).
- **Claude:** a skill that writes `.board` files ships with the app (Help › Use with Claude).

## Getting started

You need Node.js 24 (22.18 or later works too) and pnpm.

```sh
pnpm install
pnpm dev        # http://localhost:5173
```

## Build and host

```sh
pnpm build      # type-checks everything, then writes the site to dist/
pnpm preview    # serves dist/ locally
```

`dist/` is plain static files with relative paths, so it can be served from any web server, from a subfolder, or from a static host. Serve it over HTTPS (or `localhost`): browsers only allow writing back to an open file, reading the clipboard, and working offline on secure origins. Over plain HTTP, for example a LAN address, Save downloads a copy instead and the app needs the network.

The build includes a service worker (`sw.js`) that keeps every file of the release, so the app opens offline. A new release is picked up on the next visit with a network; tabs still open on the old one keep its files until they are closed. Serve `sw.js` and `index.html` without long caching so updates are seen.

## Tests

```sh
pnpm test       # unit tests (Vitest, in Node)
pnpm test:e2e   # browser tests (Playwright, in Chromium and WebKit)
```

Before the first browser test run, install the browsers Playwright needs:

```sh
pnpm exec playwright install --only-shell chromium
pnpm exec playwright install webkit
```

The browser tests start their own dev server on port 5199, beside any you have running, and drive the app through its development helpers (`window.boardDev`).

## Browser support

| Browser | Status |
| --- | --- |
| Chrome, Edge | Everything, including saving over the open file. |
| Safari | Everything; Save downloads a copy. Covered by the WebKit tests. |
| Firefox | Should work like Safari; not covered by the automated tests yet. |
| iPad, tablets | Editing by finger and Apple Pencil: drag to move around, tap to select and then drag to move, pinch to zoom, hold for the menu, double-tap to edit. |
| Phones | Viewing, panning and zooming; the panels are laid out for larger screens. |

## File format

[`FORMAT.md`](FORMAT.md) describes the `.board` format; [`schema/board.schema.json`](schema/board.schema.json) is its JSON Schema, generated from `src/format/schema.ts` (`pnpm schema`). [`examples/showcase.board`](examples/showcase.board) uses every element type. Files are checked on load: small problems are repaired and reported, and nothing unreadable breaks the page.

## Project layout

| Folder | What is there |
| --- | --- |
| `src/format` | Types, schema, loading and repair, migrations, importers, the PDF writer |
| `src/model` | The open document, the editor (transactions, undo), camera, tools, arrow routing on a board |
| `src/render` | Viewport, the scene (elements, culling, the far canvas), SVG, PNG and PDF export |
| `src/edit` | Tools, selection, snapping, clipboard, commands, the properties bar |
| `src/storage` | Opening, saving, drafts, file size |
| `src/ui` | Panels, menus, dialogs, strings in both languages, the logo |
| `skill/` | The Claude skill; `pnpm skill` copies the format, schema and example into it |
| `test/`, `e2e/` | Unit tests and browser tests |
| `docs/images/` | The screenshots in this README |

## Development helpers

`pnpm dev` exposes `window.boardDev` in the console: `stress(count, withArrows)` opens a large generated board, `camera`, `document`, `selection` and `editor` reach the app's state, `seasonDate('2027-02-07')` tries a festive day, `buddy.play('wave')` plays one of the logo's acts, and `far('always' | 'never' | 'auto')` forces the far canvas.

## License

[MIT](LICENSE)
