# Changelog

## 1.13.0

- **Table rows keep their height.** A row's `h` in the file is now its least height on the board, as it already was in SVG, PNG and PDF exports: before, every row shrank to its text, so formulas or pictures placed in a tall row spilled out of the table. Longer text still makes a row taller. FORMAT.md §8.7 says what `h` means.
- **The Claude skill puts formulas in table cells.** Its table helper takes `row_heights`, and `formula_in_cell()` centres a formula in an empty cell, shrinking it if the cell is smaller. The validator no longer warns about a formula or picture lying inside an empty cell (as an overlap or off the grid), and still does when it covers a cell with text or reaches past its cell.

## 1.12.0

- **Auto-lock.** A board with a password locks itself after 30 minutes with nothing done in its tab: no click, key, scroll or mouse movement. Time spent away from the tab counts. File › Auto-Lock sets the wait to 5, 15 or 30 minutes or 1 hour, or turns it off; the choice is kept in the browser. Locking cancels any dialog left open, since what it shows may come from the board, and then works as Lock Board does. A board without a password is never locked by itself.

## 1.11.0

- **Lock a board for a while.** File › Lock Board, or the lock beside the title of a board with a password, locks it: the board is written to the tab's draft, encrypted, and taken off the page, and a screen covering the app asks for its password. The password brings the board back as it was, with its unsaved changes, page and view; undo starts afresh. Nothing gets past the lock screen except the password or Close board. Close board drops the draft of a saved board, whose file is on disk, and keeps unsaved changes, encrypted, for the next time Board starts. A reload while locked asks for the password as well. A board without a password gets one first. Since the lock beside the title now locks the board, the password is changed from File › Password….

## 1.10.1

- The README says that the draft of a board locked with a password can miss changes made in the second before the tab closes, since encrypting it takes a moment; the browser still warns about unsaved work.

## 1.10.0

- **Passwords for boards.** File › Password… locks a board with a password. From the next save on, its file is encrypted, and opening it asks for the password. The encryption is AES-256-GCM with a key drawn from the password by PBKDF2-SHA256 (600 000 iterations), all in the browser with WebCrypto. A lock beside the title shows that a board has a password; clicking it opens the same dialog, to change the password or remove it. The password itself is never kept: the open board holds only the key, so saving again does not ask. The tab's draft of a locked board is encrypted as well, so a reload or a crash asks for the password before bringing back unsaved changes, and a draft whose password is forgotten can be discarded. A locked file saved elsewhere with the same password is read again without asking; with another password, a notice waits until you choose to reload. A board whose password is lost cannot be opened again. The encrypted form wraps the JSON or zip file unchanged (FORMAT.md §1), so the format stays at version 1. Passwords need a secure page (https or localhost). The Claude skill reports a locked board as locked instead of as broken, and asks for the password to be removed first.

## 1.9.1

- **The Claude skill writes formulas and BPMN diagrams.** Its Python helper gains `formula()`, which writes a LaTeX formula in the frame the app draws it in, sized from an estimate of the formula, and `bpmn()`, which does the same for a BPMN file and turns down one with no drawing. The skill says when a formula is worth it (real mathematics, not x² or O(n)) and what KaTeX can draw, and warns that single backslashes break LaTeX without any error: in JSON and in ordinary Python strings `\frac`, `\theta`, `\nabla` or `\rho` turn into control characters, tabs or line breaks. `formula()` refuses such a formula, and the validator warns about it, about `$$` left around a formula, about LaTeX that KaTeX cannot draw (`\usepackage`, TikZ, `\ce`), and about an embed whose mark and state do not match.
## 1.9.0

- **LaTeX formulas in a frame.** The Embed tool now offers HTML, BPMN or LaTeX: type a formula as you would between `$$` and `$$` (`\\` starts a new line; `$$` or `\[ \]` pasted around it are left out) and a preview shows it as it will be drawn, or says what KaTeX can't read. On the board it sits in a frame shaped like it, scaled to fill the frame, sharp at any zoom. Edit formula in the properties bar, or a double-click, changes it; the frame keeps its corner and the formula its size, and undo takes the change back. KaTeX is carried by the app and loaded only when a formula is shown, so it works offline, and each frame gets only the fonts its formula uses. The file keeps only the LaTeX (FORMAT.md §8.8). Exported to JSON Canvas, a formula is a `$$` block that Obsidian draws; in PNG, SVG and PDF it is a card marked TeX.
## 1.8.1

- A BPMN diagram that cannot be drawn says why in its frame instead of showing an empty white card. A BPMN file that holds only the process, with no drawing of it (as code often writes them), is turned down in the Embed dialog with a pointer to File › Import, which lays it out as shapes; pasted or dropped, its frame says the same.
## 1.8.0

- **BPMN diagrams in a frame.** The Embed tool now offers HTML or BPMN: paste the XML of a BPMN 2.0 diagram (Flowable, Camunda, bpmn.io) or choose its file, and the diagram is drawn on the board as it is, in BPMN's own notation, filling a frame shaped like it. Pasting BPMN XML on a board, or dropping a `.bpmn` / `.bpmn20.xml` file on an open board, does the same where it lands (it no longer turns into shapes; File › Import still does that). Edit BPMN in the properties bar changes the diagram, and undo takes the change back. The viewer is bpmn-js, carried by the app and loaded only when a diagram is shown, so it works offline; the file keeps only the XML (FORMAT.md §8.8), and the bpmn.io mark sits below the diagram, clear of it. A subprocess drawn open is shown open, though Flowable's files may not say so.
- Moving or resizing an embed no longer reloads the page inside it.
## 1.7.1

- Pasting the XML of a BPMN file whose collapsed subprocess has its own diagram brings only the main diagram, instead of laying the subprocess's inside over it. A task or note named like "1. Check documents" keeps its number as part of the name instead of turning into a numbered list.
## 1.7.0

- **BPMN import.** File › Import (or dropping the file on the page) opens BPMN 2.0 process diagrams from Flowable, Camunda, bpmn.io and other modellers (`.bpmn`, `.bpmn20.xml`) as a new board, drawn where the file draws them. Tasks become shapes with their kind as a sticker in the corner (user, service, script, mail…), events circles with their symbol inside (timer, message, error…), gateways diamonds (×, +, ○), data stores and objects their own shapes, annotations sticky notes; pools, lanes and expanded subprocesses become sections, and sequence flows, message flows and associations become arrows, labelled with the flow's name or else its condition. Each diagram in the file is a page. A file with no diagram in it is laid out left to right. BPMN XML pasted on a board comes in as its shapes.
## 1.6.1

- A file changed on disk is not read again under a drag that the click bringing the tab back started, or while a title or text is being typed: the drag finishes and the notice offers the choice instead. Saving a copy from the question no longer brings up a notice that the file changed.

## 1.6.0

- A board opened from a file in Chrome or Edge notices when something else changes that file. Coming back to the tab, Board reads the file again, keeping the page and view, when nothing here is unsaved; with unsaved changes it says the file changed and offers to reload, and nothing is lost until you choose. Save checks first as well, and asks whether to save over the file, save a copy, or open the file as it is now.

## 1.5.1

- Keyboard Shortcuts no longer runs words into one another: where a description and its keys do not fit on one line, the keys go to a line of their own beneath it.
- Panels over the board dim less (to 60% instead of 35%), and the logo never dims, whether over the board or asleep.
- About links to the code on GitHub.

## 1.5.0

- After a link inside the board flies somewhere else, further along the page or to another page, a button above the toolbar leads back to where it was followed from (“Back to Overview” when that was another page). It goes away once the view is back there, by the button or by hand, when another page is picked, or when closed. Links followed one after another go back one at a time. Go Back in the navigation is unchanged.

## 1.4.1

- After the party (five quick clicks on the logo) the panels stop hopping: the properties bar no longer hops again each time something is selected.

## 1.4.0

- The page on screen shows in its own panel beside the board's title, in place of the tabs at the bottom left. It opens the list of pages: pick one to go there. On an editable board the list also adds a page, renames one (the pencil or F2), deletes one (× or Delete) and moves one (drag it, by its grip with a finger, or Alt+↑/↓). The panel follows the page on screen however it was reached: a link, a search result, undo.
- Where the title and the page would run into the menu bar (an iPad held upright, a long title), they go down a row. Window › Pages still shows and hides the page panel.

## 1.3.0

- Text is edited as it looks: in notes, shapes, text and table cells, bold, italic, code, links and lists stay drawn while typing instead of showing their Markdown. ⌘B and ⌘I (Ctrl elsewhere, or the iPad's format buttons) make words bold or italic, and Enter in a list adds an item. The text is still stored as the same Markdown, and opening and closing it untouched leaves it exactly as it was.
- Pasting into text puts in plain text only.

## 1.2.2

- A finger that Safari never reported lifting no longer stays counted on the board, so after a pinch the next single finger moves the board instead of zooming it.

## 1.2.1

- A menu taller than the screen (View on an iPad on its side, say) scrolls, by finger, wheel or trackpad, instead of running off the bottom, and an open menu stays in front of the toolbar. The board's own menu fits the screen the same way.

## 1.2.0

- Undo and Redo buttons on the left of the toolbar, always there and greyed out while there is nothing to take back or bring back.
- The bottom bar fits an iPad held either way: where it leaves no room beside it, the page tabs go up under the menu bar and the zoom buttons rise above it, and on a narrow screen the tools sit closer. Many page tabs no longer run under the toolbar.

## 1.1.1

- A finger dragged across the board moves the board, even over elements; it moves an element only once a tap has selected it.

## 1.1.0

Editing on an iPad.

- Fingers on a tablet: a tap selects, a drag moves what it starts on (or the board, from empty space), two fingers pinch, a held finger opens the menu (with Open Link), a double tap edits, and handles are easier to hit. Once an Apple Pencil has drawn, a finger with the Pen tool moves the board.
- Panels and menus are a little larger where a finger is the main pointer.
- Quick taps (on the logo, say) no longer zoom the page on an iPad, and holding a finger no longer brings up Safari's callout.

## 1.0.0

The first public release.

### Boards and files

- The `.board` format, version 1: JSON, or a zip when images pass 2 MB. Described in `FORMAT.md` with a JSON Schema; files are checked on load, and small problems are repaired and reported. Files are upgraded step by step as later versions of the format appear; a file from a newer version opens without being overwritten.
- Open, save and save as. Chrome and Edge save over the opened file; other browsers download a copy. Boards that lost broken entries on load ask before overwriting the original.
- A draft of every tab in the browser, restored after a reload, a crash or a closed tab. Closing a tab with unsaved work warns first.
- New board, rename, close board, and pages: add, rename, reorder, delete.

### Viewing

- Pan and zoom with mouse, trackpad, keyboard and touch; fit, zoom to selection, go back.
- Search that ignores Vietnamese accents, across pages.
- Links to web pages and to elements, flying the camera there; deep links with `#element-id`.
- Dark and light themes; English and Vietnamese, switched without reloading.
- Big boards: only what is on screen is drawn, words become soft bars when too small to read, and far out over many elements a single canvas stands in for them (60 frames a second on a 5,000-element board).

### Editing

- Sticky notes, twelve shapes, text with light Markdown, sections, arrows (straight, curved, elbow; attached or free; bends; labels), freehand pen with pressure, images, tables (cell picking, rows and columns, merged cells, colour scales, column widths), sandboxed HTML embeds, link cards, emoji stickers that count as votes.
- Select, marquee, move, resize, rotate, group, lock, layer order, undo and redo.
- Snapping to other elements' edges, centres and spacing as you move and resize; Shift for the grid, Alt for none, ⌘ (Ctrl) to keep proportions, Shift to draw squares.
- A click selects a whole group; a second click picks the one element inside it.
- Arrows on one side of an element spread out instead of meeting in one point.
- A properties bar for the selection or the tool in hand; a right-click menu; a shortcut for every tool; double-click a tool to keep it.
- Copy, cut, paste and duplicate; pasting lands where the pointer is, or beside the original right after copying; right-click › Paste lands where the menu opened.

### Import and export

- Import Excalidraw scenes, JSON Canvas (Obsidian) and the Claude whiteboard, from files, drops or the clipboard.
- Copying puts the elements on the clipboard in a form the Claude whiteboard can paste.
- Export PNG, SVG (vector, with fonts embedded), PDF (current page, selection or every page; fit, A4 or Letter) and JSON Canvas. Large exports are drawn in tiles in the background, with progress and Cancel.

### And

- Works offline once visited, installs as an app, and (installed in Chrome or Edge) opens `.board` files from the desktop.
- When something goes wrong unexpectedly, the board is kept in the tab's draft and a note offers to reload.
- A Claude skill that writes `.board` files, downloadable from Help › Use with Claude.
- A logo with a life of its own: surprises on click, idle play, tips when you pick a tool, festive days. View › Playful Logo turns it off.
