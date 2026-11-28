"""Small helper for writing .board files from Python.

    import sys; sys.path.insert(0, "<skill>/scripts")
    from boardkit import Board

    b = Board("Login flow")
    p = b.pages[0]
    sec = p.section("Happy path", 0, 48, 744, 192, color="blue")
    a = p.shape("rounded", "Open app", 24, 96, parent=sec)
    c = p.shape("rounded", "Sign in", 264, 96, parent=sec)
    p.arrow(a, c, label="tap")
    b.save("login-flow.board")   # writes the file and runs validate.py

Every call returns the element's id. Elements are drawn in the order they are
created (first = bottom); save() moves children after their section and
arrows/stickers to the top, so you can create things in any order.
"""

import json
import re
from datetime import datetime, timezone
from pathlib import Path

import validate

GRID = 24
_SLUG = re.compile(r"[^a-z0-9]+")


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def snap(v):
    """Round to the nearest grid line (24 units)."""
    return int(round(v / GRID) * GRID)


class Page:
    def __init__(self, board, page_id, title):
        self.board = board
        self.id = page_id
        self.title = title
        self.order = []

    def _add(self, prefix, label, el):
        el["id"] = self.board._new_id(prefix, label)
        clean = {k: v for k, v in el.items() if v is not None}
        self.board.elements[el["id"]] = clean
        self.order.append(el["id"])
        return el["id"]

    def note(self, text, x, y, w=168, h=168, color=None, size=None, parent=None, **extra):
        return self._add("n", text, dict(type="shape", kind="note", x=x, y=y, w=w, h=h, text=text, color=color, size=size, parent=parent, **extra))

    def shape(self, kind, text, x, y, w=192, h=96, color=None, stroke=None, size=None, parent=None, **extra):
        return self._add("s", text or kind, dict(type="shape", kind=kind, x=x, y=y, w=w, h=h, text=text or None, color=color, stroke=stroke, size=size, parent=parent, **extra))

    def text(self, text, x, y, w=None, h=None, size="body", wrap=None, color=None, align=None, parent=None, **extra):
        px = validate.TEXT_SIZES.get(size, size) if isinstance(size, str) else size
        width = w or wrap or max(48, int(max(len(validate.plain(l)) for l in text.split("\n")) * px * 0.55))
        lines = validate.estimated_lines(text, px, width) if wrap else len(text.split("\n"))
        height = h or int(lines * px * 1.4)
        return self._add("t", text, dict(type="text", x=x, y=y, w=width, h=height, text=text, size=size, wrap=wrap, color=color, textAlign=align, parent=parent, **extra))

    def section(self, title, x, y, w, h, color=None, parent=None, **extra):
        return self._add("c", title, dict(type="container", x=x, y=y, w=w, h=h, title=title, color=color, parent=parent, **extra))

    def arrow(self, frm, to, label=None, from_side=None, to_side=None, route=None, bends=None, dash=None, heads=None, color=None, **extra):
        name = label or "%s-%s" % (frm if isinstance(frm, str) else "pt", to if isinstance(to, str) else "pt")
        return self._add("a", name, dict(type="arrow", **{"from": list(frm) if isinstance(frm, tuple) else frm}, to=list(to) if isinstance(to, tuple) else to, label=label, fromSide=from_side, toSide=to_side, route=route, bends=[list(b) for b in bends] if bends else None, dash=dash, heads=list(heads) if heads else None, color=color, **extra))

    def table(self, rows, x, y, col_widths=None, size=None, heat=None, fills=None, parent=None, **extra):
        """rows: list of lists of cell text; the first row is the header."""
        ncols = max(len(r) for r in rows)
        widths = col_widths or [144] * ncols
        cols = {"c%d" % i: {"at": i, "w": widths[i]} for i in range(ncols)}
        table_rows = {"r%d" % r: {"at": r, "cells": {"c%d" % c: str(v) for c, v in enumerate(row) if v not in (None, "")}} for r, row in enumerate(rows)}
        return self._add("tbl", str(rows[0][0]), dict(type="table", x=x, y=y, w=sum(widths), h=36 * len(rows), cols=cols, rows=table_rows, size=size, heat=heat, fills=fills, parent=parent, **extra))

    def link(self, title, href, x, y, w=240, h=72, kind=None, parent=None, **extra):
        return self._add("l", title, dict(type="link", x=x, y=y, w=w, h=h, title=title, href=href, kind=kind, parent=parent, **extra))

    def sticker(self, emoji, on=None, x=None, y=None, size=28, **extra):
        if on is not None and (x is None or y is None):
            target = self.board.elements[on]
            x, y = target["x"] + target["w"] - size + 8, target["y"] - 12
        return self._add("sk", "sticker", dict(type="sticker", x=x, y=y, w=size, h=size, emoji=emoji, on=on, **extra))

    def fit_section(self, section_id, padding=24):
        """Grow or shrink a section so it wraps its children with the given padding."""
        sec = self.board.elements[section_id]
        kids = [e for e in self.board.elements.values() if e.get("parent") == section_id and e["type"] != "arrow"]
        if not kids:
            return
        x0 = min(e["x"] for e in kids) - padding
        y0 = min(e["y"] for e in kids) - padding
        x1 = max(e["x"] + e["w"] for e in kids) + padding
        y1 = max(e["y"] + e["h"] for e in kids) + padding
        sec.update(x=x0, y=y0, w=x1 - x0, h=y1 - y0)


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
        self.add_page(page_title)

    def add_page(self, title):
        page = Page(self, self._new_id("p", title), title)
        self.pages.append(page)
        return page

    def _new_id(self, prefix, label):
        base = "%s-%s" % (prefix, _SLUG.sub("-", str(label).lower()).strip("-")[:24] or prefix)
        base = base.strip("-")
        candidate, n = base, 2
        while candidate in self._ids:
            candidate, n = "%s-%d" % (base, n), n + 1
        self._ids.add(candidate)
        return candidate

    def add_image(self, path, mime=None):
        """Embed an image file as an asset and return its id (for page.element(type='image', src=...))."""
        import base64
        import hashlib

        data = Path(path).read_bytes()
        asset_id = hashlib.sha256(data).hexdigest()[:16]
        suffix = Path(path).suffix.lower().lstrip(".")
        mime = mime or {"svg": "image/svg+xml", "jpg": "image/jpeg"}.get(suffix, "image/" + suffix)
        self.assets[asset_id] = {"mime": mime, "name": Path(path).name, "data": base64.b64encode(data).decode()}
        return asset_id

    def _ordered(self, page):
        # Sections before their children, arrows and stickers last, otherwise creation order.
        rank = {"arrow": 2, "sticker": 3}
        ids = sorted(page.order, key=lambda i: (rank.get(self.elements[i]["type"], 0), page.order.index(i)))
        placed, out = set(), []

        def place(i):
            if i in placed:
                return
            parent = self.elements[i].get("parent")
            if parent in page.order:
                place(parent)
            placed.add(i)
            out.append(i)

        for i in ids:
            place(i)
        return out

    def to_dict(self):
        doc = {
            "format": "board",
            "version": 1,
            "meta": dict(self.meta, updated=_now()),
            "pages": [{"id": p.id, "title": p.title, "order": self._ordered(p)} for p in self.pages],
            "elements": self.elements,
        }
        if self.assets:
            doc["assets"] = self.assets
        return doc

    def save(self, path, check=True):
        doc = self.to_dict()
        Path(path).write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        if not check:
            return True
        schema = json.loads(validate.SCHEMA_PATH.read_text(encoding="utf-8"))
        errors, warnings = validate.check_board(doc, schema)
        for p, msg in errors:
            print("error   %s: %s" % (p, msg))
        for p, msg in warnings:
            print("warning %s: %s" % (p, msg))
        print("%s %s: %d elements, %d errors, %d warnings" % ("OK" if not errors else "FAILED", path, len(self.elements), len(errors), len(warnings)))
        return not errors
