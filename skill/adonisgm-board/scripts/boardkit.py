"""Small helper for writing and editing .board files from Python.

    import sys
    sys.dont_write_bytecode = True          # keep the skill folder clean
    sys.path.insert(0, "<skill>/scripts")
    from boardkit import Board

    b = Board("Login flow")                  # or Board.load("uploaded.board")
    p = b.pages[0]
    sec = p.section("Happy path", 0, 48, 744, 192, color="blue")
    a = p.shape("rounded", "Open app", 24, 96, parent=sec)
    c = p.shape("rounded", "Sign in", 264, 96, parent=sec)
    p.arrow(a, c, label="tap")
    p.formula(r"\\int_0^1 x^2\\,dx = \\frac{1}{3}", 24, 288)   # LaTeX: always a raw string
    b.save("login-flow.board")              # writes the file and prints validate.py's report

Every helper returns the element's id; pass id="..." to choose it yourself.
New boards are drawn in creation order (first = bottom) with sections before
their children and arrows and stickers on top. A loaded board keeps its order;
new boxes go just below its first arrow and new arrows on top.
"""

import json
import re
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from xml.etree import ElementTree

import validate

GRID = 24
# A table row without a height, and the room kept around a formula in a cell.
ROW = 36
CELL_INSET = 8
_SLUG = re.compile(r"[^a-z0-9]+")
_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_TOP = ("arrow", "sticker")


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def snap(v):
    """Round to the nearest grid line (24 units)."""
    return int(round(v / GRID) * GRID)


def _up(v, step=12):
    return int(-(-v // step) * step)


# The pieces of a formula that make it taller than a line of text.
_TALL = re.compile(r"\\(d?frac|tfrac|sum|prod|coprod|int|iint|iiint|oint|sqrt|binom|lim|bigcup|bigcap|overbrace|underbrace|begin\{(?:[pbvBV]?matrix|cases)\})")
_FRAC = re.compile(r"\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}")


def _tex_width(tex):
    """About how many characters wide a line of LaTeX is drawn: a command is one symbol, a fraction as wide as its wider part."""
    while True:
        flat = _FRAC.sub(lambda m: "x" * max(_tex_width(m.group(1)), _tex_width(m.group(2)), 1), tex)
        if flat == tex:
            break
        tex = flat
    tex = re.sub(r"\\(?:text|mathrm|operatorname|textbf|mathbf)\s*\{([^{}]*)\}", r"\1", tex)
    tex = re.sub(r"\\(?:left|right|begin\{[^}]*\}|end\{[^}]*\}|displaystyle|limits|[,;:!])", "", tex)
    tex = re.sub(r"\\q?quad", "xx", tex)
    symbols = len(re.findall(r"\\[A-Za-z]+|\\.", tex))
    return symbols + len(re.sub(r"\\[A-Za-z]+|\\.|[\s{}^_&]", "", tex))


def _formula_size(latex, scale=1.25):
    """A frame for a formula, from an estimate of its size: the app fits the formula into whatever frame it gets."""
    lines = [l for l in re.split(r"\\\\", latex) if l.strip()] or [latex]
    w = max(_tex_width(l) for l in lines) * 11
    h = sum(42 if _TALL.search(l) else 24 for l in lines) + 6 * (len(lines) - 1)
    margin = 2 * validate.FORMULA_MARGIN
    return max(72, _up(w * scale + margin)), max(48, _up(h * scale + margin))


_BPMN = {
    "model": "http://www.omg.org/spec/BPMN/20100524/MODEL",
    "di": "http://www.omg.org/spec/BPMN/20100524/DI",
}


def _bpmn_extent(xml):
    """Width and height of the first drawing in a BPMN file, labels left out, as the app measures it."""
    try:
        root = ElementTree.fromstring(xml.encode("utf-8"))
    except ElementTree.ParseError as e:
        raise ValueError("the BPMN is not well-formed XML: %s" % e)
    if root.tag != "{%s}definitions" % _BPMN["model"]:
        raise ValueError("not a BPMN 2.0 file: its root must be <definitions> in the BPMN model namespace")
    diagram = root.find("{%s}BPMNDiagram" % _BPMN["di"])
    plane = diagram.find("{%s}BPMNPlane" % _BPMN["di"]) if diagram is not None else None
    xs, ys = [], []

    def walk(node):
        for child in node:
            if child.tag.endswith("}BPMNLabel"):
                continue
            if child.tag.endswith("}Bounds") or child.tag.endswith("}waypoint"):
                x, y = float(child.get("x", 0)), float(child.get("y", 0))
                xs.extend((x, x + float(child.get("width", 0))))
                ys.extend((y, y + float(child.get("height", 0))))
            walk(child)

    if plane is not None:
        walk(plane)
    if not xs or max(xs) <= min(xs) or max(ys) <= min(ys):
        raise ValueError("this BPMN file has no drawing of its diagram (no BPMNDiagram), so Board cannot show it; lay the process out with shapes and arrows instead")
    return max(xs) - min(xs), max(ys) - min(ys)


def fold(text):
    """Lowercase ASCII for ids and searching: 'Rủi ro' -> 'rui ro', 'Đà Nẵng' -> 'da nang'."""
    text = unicodedata.normalize("NFD", str(text)).replace("đ", "d").replace("Đ", "D")
    return "".join(c for c in text if unicodedata.category(c) != "Mn").lower()


class Page:
    def __init__(self, board, page_id, title, order=None, extra=None):
        self.board = board
        self.id = page_id
        self.title = title
        self.order = list(order or [])
        self._existing = set(self.order)
        self._extra = extra or {}

    def _add(self, prefix, label, el):
        chosen = el.pop("id", None)
        if chosen is not None:
            if not _ID.match(chosen) or chosen in self.board._ids:
                raise ValueError("id %r is invalid or already used" % chosen)
            self.board._ids.add(chosen)
        el = {"id": chosen or self.board._new_id(prefix, label), **{k: v for k, v in el.items() if v is not None}}
        self.board.elements[el["id"]] = el
        self.order.append(el["id"])
        return el["id"]

    def note(self, text, x, y, w=168, h=168, color=None, size=None, parent=None, **extra):
        return self._add("n", text, dict(type="shape", kind="note", x=x, y=y, w=w, h=h, text=text, color=color, size=size, parent=parent, **extra))

    def shape(self, kind, text, x, y, w=192, h=96, color=None, stroke=None, size=None, parent=None, **extra):
        return self._add("s", text or kind, dict(type="shape", kind=kind, x=x, y=y, w=w, h=h, text=text or None, color=color, stroke=stroke, size=size, parent=parent, **extra))

    def text(self, text, x, y, w=None, h=None, size="body", wrap=None, color=None, align=None, parent=None, **extra):
        """A text element. Without wrap each line stays on one line; w and h are estimated if omitted."""
        px = validate.TEXT_SIZES.get(size, 16) if isinstance(size, str) else size
        # A slightly wider estimate than validate.py's, so an unwrapped line is never cut short.
        width = w or wrap or _up(max(len(validate.plain(l)) for l in text.split("\n")) * px * 0.55)
        lines = validate.estimated_lines(text, px, width) if wrap else len(text.split("\n"))
        height = h or _up(lines * px * 1.4)
        return self._add("t", text, dict(type="text", x=x, y=y, w=width, h=height, text=text, size=size, wrap=wrap, color=color, textAlign=align, parent=parent, **extra))

    def section(self, title, x, y, w, h, color=None, parent=None, **extra):
        return self._add("c", title, dict(type="container", x=x, y=y, w=w, h=h, title=title, color=color, parent=parent, **extra))

    def arrow(self, frm, to, label=None, from_side=None, to_side=None, route=None, bends=None, dash=None, heads=None, color=None, **extra):
        """frm and to are element ids (the arrow follows them) or (x, y) points."""
        name = label or "%s-%s" % (frm if isinstance(frm, str) else "pt", to if isinstance(to, str) else "pt")
        ends = {"from": list(frm) if isinstance(frm, tuple) else frm, "to": list(to) if isinstance(to, tuple) else to}
        return self._add("a", name, dict(type="arrow", **ends, label=label, fromSide=from_side, toSide=to_side, route=route, bends=[list(b) for b in bends] if bends else None, dash=dash, heads=list(heads) if heads else None, color=color, **extra))

    def table(self, rows, x, y, col_widths=None, row_heights=None, size=None, heat=None, fills=None, parent=None, **extra):
        """rows: a list of lists of cell text; the first row is the header. Columns are c0, c1, ...; rows r0, r1, ...
        row_heights: one per row, None for a row that fits its text; a height is the row's least, and longer text
        still grows it. Give a row room for a formula or picture placed over one of its cells."""
        ncols = max(len(r) for r in rows)
        widths = col_widths or [144] * ncols
        heights = list(row_heights or []) + [None] * (len(rows) - len(row_heights or []))
        cols = {"c%d" % i: {"at": i, "w": widths[i]} for i in range(ncols)}
        table_rows = {}
        for r, row in enumerate(rows):
            table_rows["r%d" % r] = {"at": r, "cells": {"c%d" % c: str(v) for c, v in enumerate(row) if v not in (None, "")}}
            if heights[r]:
                table_rows["r%d" % r]["h"] = heights[r]
        h = sum(max(ROW, rh or ROW) for rh in heights[: len(rows)])
        return self._add("tbl", str(rows[0][0]), dict(type="table", x=x, y=y, w=sum(widths), h=h, cols=cols, rows=table_rows, size=size, heat=heat, fills=fills, parent=parent, **extra))

    def formula_in_cell(self, latex, table_id, row, col, **extra):
        """A formula centred in an empty cell of a table, shrunk to fit if the cell is smaller than it. row and col
        count from 0, the header being row 0. Give the row a height (table's row_heights) the formula fits in."""
        t = self.board.elements[table_id]
        cols = sorted(t["cols"].values(), key=lambda c: c["at"])
        rows = sorted(t["rows"].values(), key=lambda r: r["at"])
        height = lambda r: max(ROW, r.get("h") or ROW)
        x, y = t["x"] + sum(c["w"] for c in cols[:col]), t["y"] + sum(height(r) for r in rows[:row])
        cw, ch = cols[col]["w"], height(rows[row])
        w, h = _formula_size(validate.strip_delimiters(latex))
        k = min(1, (cw - 2 * CELL_INSET) / w, (ch - 2 * CELL_INSET) / h)
        w, h = round(w * k), round(h * k)
        return self.formula(latex, x + (cw - w) / 2, y + (ch - h) / 2, w, h, parent=t.get("parent"), **extra)

    def link(self, title, href, x, y, w=240, h=72, kind=None, parent=None, **extra):
        return self._add("l", title, dict(type="link", x=x, y=y, w=w, h=h, title=title, href=href, kind=kind, parent=parent, **extra))

    def image(self, asset_id, x, y, w, h, alt=None, parent=None, **extra):
        return self._add("img", alt or "image", dict(type="image", x=x, y=y, w=w, h=h, src=asset_id, alt=alt, parent=parent, **extra))

    def formula(self, latex, x, y, w=None, h=None, parent=None, **extra):
        """Mathematics in LaTeX, drawn by KaTeX and scaled to fill its frame. Pass a raw string, r"\\frac{a}{b}",
        without $$ around it; \\\\ starts a new line. Without w and h the frame is sized from an estimate of the
        formula; give both to set how large it shows, keeping about the same proportions."""
        # Checked before trimming, which would take a form feed at the start (a lost \f of \frac) for white space.
        if validate.LATEX_CONTROL.search(latex):
            raise ValueError("the formula " + validate.latex_escape_problem(latex))
        latex = validate.strip_delimiters(latex)
        if w is None or h is None:
            w, h = _formula_size(latex)
        return self._add("h", "formula", dict(type="html", x=x, y=y, w=w, h=h, html=validate.EMBED_HTML["latex"], state={"latex": latex}, parent=parent, **extra))

    def bpmn(self, xml, x, y, w=None, h=None, parent=None, **extra):
        """A BPMN 2.0 diagram's XML (Flowable, Camunda, bpmn.io), drawn as it is in a frame shaped like its drawing.
        Raises ValueError when the XML is not BPMN or has no drawing (BPMNDiagram) for the app to show."""
        dw, dh = _bpmn_extent(xml)
        if w is None or h is None:
            k = min(1.5, 1500 / dw, 1000 / dh)
            # Room below for the viewer's bpmn.io mark.
            w, h = max(336, _up(dw * k)), max(204, _up(dh * k + 40))
        return self._add("h", "bpmn", dict(type="html", x=x, y=y, w=w, h=h, html=validate.EMBED_HTML["bpmn"], state={"bpmn": xml}, parent=parent, **extra))

    def sticker(self, emoji, on=None, x=None, y=None, size=28, **extra):
        """Stuck to element `on`; placed at its top-right corner unless x and y are given."""
        if on is not None and (x is None or y is None):
            target = self.board.elements[on]
            x, y = target["x"] + target["w"] - size + 8, target["y"] - 12
        return self._add("sk", "sticker", dict(type="sticker", x=x, y=y, w=size, h=size, emoji=emoji, on=on, **extra))

    def fit_section(self, section_id, padding=24):
        """Resize a section so it wraps its children with the given padding."""
        sec = self.board.elements[section_id]
        kids = [e for e in self.board.elements.values() if e.get("parent") == section_id and e["type"] != "arrow"]
        if not kids:
            return
        x0 = min(e["x"] for e in kids) - padding
        y0 = min(e["y"] for e in kids) - padding
        x1 = max(e["x"] + e["w"] for e in kids) + padding
        y1 = max(e["y"] + e["h"] for e in kids) + padding
        sec.update(x=x0, y=y0, w=x1 - x0, h=y1 - y0)

    def fit_sections(self, section_ids, padding=24, same_height=True):
        """Fit several sections and align their tops; with same_height they also share one height (columns, swimlanes)."""
        for sid in section_ids:
            self.fit_section(sid, padding)
        secs = [self.board.elements[s] for s in section_ids]
        top = min(s["y"] for s in secs)
        bottom = max(s["y"] + s["h"] for s in secs)
        for s in secs:
            s.update(y=top, h=(bottom - top) if same_height else s["h"] + s["y"] - top)


class Board:
    def __init__(self, title, page_title="Main", theme=None):
        now = _now()
        self.meta = {"title": title, "created": now, "updated": now}
        if theme:
            self.meta["theme"] = theme
        self.elements = {}
        self.assets = {}
        self.pages = []
        self._ids = set()
        self._source = None
        self.add_page(page_title)

    @classmethod
    def load(cls, path):
        """Open an existing board for editing. Everything not touched is written back unchanged."""
        raw = Path(path).read_bytes()
        if raw[:8] == validate.ENCRYPTED_MAGIC:
            raise ValueError(validate.LOCKED)
        doc = json.loads(raw.decode("utf-8-sig"))
        board = cls.__new__(cls)
        board._source = doc
        board.meta = doc["meta"]
        board.elements = doc["elements"]
        board.assets = doc.get("assets", {})
        board._ids = set(board.elements) | {p["id"] for p in doc["pages"]}
        board.pages = [
            Page(board, p["id"], p["title"], p["order"], {k: v for k, v in p.items() if k not in ("id", "title", "order")})
            for p in doc["pages"]
        ]
        return board

    def add_page(self, title):
        page = Page(self, self._new_id("p", title), title)
        self.pages.append(page)
        return page

    def find(self, query, type=None):
        """Ids of elements whose text, title or label contains `query` (ignoring case and accents)."""
        needle = fold(query)
        return [
            el["id"]
            for el in self.elements.values()
            if (type is None or el["type"] == type)
            and needle in fold(el.get("text") or el.get("title") or el.get("label") or "")
        ]

    def page_of(self, element_id):
        return next(p for p in self.pages if element_id in p.order)

    def _new_id(self, prefix, label):
        base = "%s-%s" % (prefix, _SLUG.sub("-", fold(label)).strip("-")[:24].strip("-") or prefix)
        candidate, n = base, 2
        while candidate in self._ids:
            candidate, n = "%s-%d" % (base, n), n + 1
        self._ids.add(candidate)
        return candidate

    def add_image(self, path, mime=None):
        """Embed an image file as an asset and return its id, for Page.image()."""
        import base64
        import hashlib

        data = Path(path).read_bytes()
        asset_id = hashlib.sha256(data).hexdigest()[:16]
        suffix = Path(path).suffix.lower().lstrip(".")
        mime = mime or {"svg": "image/svg+xml", "jpg": "image/jpeg"}.get(suffix, "image/" + suffix)
        self.assets[asset_id] = {"mime": mime, "name": Path(path).name, "data": base64.b64encode(data).decode()}
        return asset_id

    def _ordered(self, page):
        is_top = lambda i: self.elements[i]["type"] in _TOP
        new = [i for i in page.order if i not in page._existing]
        if page._existing:
            old = [i for i in page.order if i in page._existing]
            cut = next((k for k, i in enumerate(old) if is_top(i)), len(old))
            ids = old[:cut] + [i for i in new if not is_top(i)] + old[cut:] + [i for i in new if is_top(i)]
        else:
            ids = [i for i in new if not is_top(i)] + [i for i in new if is_top(i)]
        # A child must come after its section.
        for _ in range(len(ids)):
            pos = {i: k for k, i in enumerate(ids)}
            late = next((i for i in ids if pos.get(self.elements[i].get("parent"), -1) > pos[i]), None)
            if late is None:
                break
            ids.remove(late)
            ids.insert(ids.index(self.elements[late]["parent"]) + 1, late)
        return ids

    def to_dict(self):
        doc = dict(self._source or {"format": "board", "version": 1})
        doc["meta"] = dict(self.meta, updated=_now())
        doc["pages"] = [{"id": p.id, "title": p.title, "order": self._ordered(p), **p._extra} for p in self.pages]
        doc["elements"] = self.elements
        if self.assets:
            doc["assets"] = self.assets
        return doc

    def save(self, path, check=True):
        """Write the file; with check=True print validate.py's report and return True when it has no errors."""
        doc = self.to_dict()
        Path(path).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        if not check:
            return True
        schema = json.loads(validate.SCHEMA_PATH.read_text(encoding="utf-8"))
        errors, warnings = validate.check_board(doc, schema)
        print(validate.report(doc, errors, warnings))
        return not errors
