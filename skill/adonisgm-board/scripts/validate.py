#!/usr/bin/env python3
"""Check a .board file before handing it to the user.

Usage:
    python3 validate.py path/to/file.board [--json]

Exit code 0 means the file is valid (warnings may still be printed),
1 means it has errors the Board app would repair or drop.

Standard library only. The schema is read from ../references/board.schema.json,
so this script and the format never drift apart.
"""

import base64
import json
import math
import re
import sys
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCHEMA_PATH = HERE.parent / "references" / "board.schema.json"

SECTION_TITLE_BAND = 28
GRID = 24
TEXT_SIZES = {"small": 14, "body": 16, "large": 28, "title": 48, "huge": 96}
SAFE_HREF = re.compile(r"^(https?://|mailto:)", re.I)

# Embeds the app draws with a viewer it carries (format.md 8.8): the page is the
# mark and a line for other apps, and the state holds what the viewer shows.
_EMBED_NOTE = '<p style="font:14px system-ui,sans-serif;color:#6b6b6b;margin:12px">%s</p>'
EMBED_HTML = {
    "bpmn": '<meta name="board-embed" content="bpmn">\n' + _EMBED_NOTE % "A BPMN diagram, drawn by Board 1.8 and later.",
    "latex": '<meta name="board-embed" content="latex">\n' + _EMBED_NOTE % "A formula in LaTeX, drawn by Board 1.9 and later.",
}
# The margin a formula's frame keeps around it.
FORMULA_MARGIN = 12
EMBED_MARK = re.compile(r"""<meta\s+name=["']board-embed["']\s+content=["']([a-z]+)["']""", re.I)

# LaTeX whose backslashes were not doubled: in JSON and in ordinary Python strings
# \f, \t, \r, \n, \b (and \a, \v in Python) are escapes, so \frac, \beta, \alpha,
# \vec become control characters, \theta and \text a tab, \rho and \right a carriage
# return, \nabla and \neq a line break. Tabs and line breaks that are meant (indenting,
# lines of an aligned formula) are told apart by what follows them.
LATEX_CONTROL = re.compile(r"[\x07\x08\x0b\x0c]|\r(?!\n)")
LATEX_LOST = re.compile(
    r"\t(heta|ext[a-z]*|imes|au|o|an|anh|ilde|op|riangle[a-z]*|frac|binom|hinspace|extstyle|wo[a-z]*)(?![A-Za-z])"
    r"|\n(abla|eq|eg|ot|otin|u|i|e|ewline|leq|geq|mid|parallel|subseteq|supseteq|exists|ormalsize|atural|"
    r"leftarrow|rightarrow|Leftarrow|Rightarrow|leftrightarrow|cong|sim|vdash|prec|succ|less|gtr)(?![A-Za-z])"
)
LATEX_DOCUMENT = re.compile(r"\\(documentclass|usepackage|begin\{document\}|begin\{tikzpicture\}|ce\{)")


def strip_delimiters(latex):
    """The formula without the $$ … $$, \\[ … \\] or $ … $ that came along with it."""
    s = latex.strip()
    for pattern in (r"^\$\$([\s\S]*)\$\$$", r"^\\\[([\s\S]*)\\\]$", r"^\\\(([\s\S]*)\\\)$", r"^\$([^$]+)\$$"):
        m = re.match(pattern, s)
        if m:
            return m.group(1).strip()
    return s


def latex_escape_problem(latex):
    """Why this LaTeX looks broken by single backslashes, or None."""
    hint = 'double every backslash in JSON ("\\\\frac"), or pass a raw string in Python (r"\\frac")'
    if LATEX_CONTROL.search(latex):
        return "holds a control character where a LaTeX command was meant (\\frac, \\beta, \\rho, \\alpha…): " + hint
    for m in LATEX_LOST.finditer(latex):
        lost = "\\t" + m.group(1) if m.group(1) else "\\n" + m.group(2)
        # A line of an aligned formula may well start with u, i or e: after \\ or \begin{…} the break is meant.
        before = latex[: m.start()].rstrip(" \t")
        if m.group(2) and len(m.group(2)) == 1 and (before.endswith("\\\\") or re.search(r"\\begin\{[^}]*\}$", before)):
            continue
        return "has a %s where %s was meant: %s" % ("tab" if m.group(1) else "line break", lost, hint)
    return None


# --- A small JSON Schema (draft-07) validator for the keywords the board schema uses.


class SchemaValidator:
    def __init__(self, root):
        self.root = root

    def resolve(self, ref):
        if not ref.startswith("#/"):
            raise ValueError("only local $ref is supported: " + ref)
        node = self.root
        for part in ref[2:].split("/"):
            node = node[part]
        return node

    def errors(self, schema, value, path=""):
        out = []
        self._check(schema, value, path, out)
        return out

    def _type_ok(self, expected, value):
        if expected == "object":
            return isinstance(value, dict)
        if expected == "array":
            return isinstance(value, list)
        if expected == "string":
            return isinstance(value, str)
        if expected == "integer":
            return isinstance(value, int) and not isinstance(value, bool) or (
                isinstance(value, float) and value.is_integer()
            )
        if expected == "number":
            return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)
        if expected == "boolean":
            return isinstance(value, bool)
        if expected == "null":
            return value is None
        return True

    def _check(self, schema, value, path, out):
        if schema is True or schema == {}:
            return
        if schema is False:
            out.append((path or "/", "is not allowed here"))
            return
        if "$ref" in schema:
            self._check(self.resolve(schema["$ref"]), value, path, out)
            return
        where = path or "/"

        if "anyOf" in schema:
            if not any(not self.errors(s, value, path) for s in schema["anyOf"]):
                out.append((where, "does not match any allowed form" + _hint(schema["anyOf"])))
            return
        if "oneOf" in schema:
            matches = sum(1 for s in schema["oneOf"] if not self.errors(s, value, path))
            if matches != 1:
                out.append((where, "must match exactly one allowed form"))
            return

        expected = schema.get("type")
        if expected and not self._type_ok(expected, value):
            out.append((where, "must be %s, got %s" % (expected, _kind(value))))
            return
        if "const" in schema and value != schema["const"]:
            out.append((where, "must be %s" % json.dumps(schema["const"])))
        if "enum" in schema and value not in schema["enum"]:
            out.append((where, "must be one of %s" % ", ".join(json.dumps(v) for v in schema["enum"])))

        if isinstance(value, str):
            if "minLength" in schema and len(value) < schema["minLength"]:
                out.append((where, "must not be shorter than %d characters" % schema["minLength"]))
            if "maxLength" in schema and len(value) > schema["maxLength"]:
                out.append((where, "must not be longer than %d characters" % schema["maxLength"]))
            if "pattern" in schema and not re.search(schema["pattern"], value):
                out.append((where, "must match %s" % schema["pattern"]))
            if schema.get("format") == "date-time" and not _is_datetime(value):
                out.append((where, "must be an ISO 8601 date-time such as 2026-11-28T09:30:00.000Z"))

        if isinstance(value, (int, float)) and not isinstance(value, bool):
            if "minimum" in schema and value < schema["minimum"]:
                out.append((where, "must be >= %s" % schema["minimum"]))
            if "maximum" in schema and value > schema["maximum"]:
                out.append((where, "must be <= %s" % schema["maximum"]))
            if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
                out.append((where, "must be > %s" % schema["exclusiveMinimum"]))

        if isinstance(value, list):
            if "minItems" in schema and len(value) < schema["minItems"]:
                out.append((where, "must have at least %d items" % schema["minItems"]))
            items = schema.get("items")
            if isinstance(items, list):
                for i, (s, v) in enumerate(zip(items, value)):
                    self._check(s, v, "%s/%d" % (path, i), out)
                if schema.get("additionalItems") is False and len(value) > len(items):
                    out.append((where, "must have at most %d items" % len(items)))
            elif isinstance(items, dict):
                for i, v in enumerate(value):
                    self._check(items, v, "%s/%d" % (path, i), out)

        if isinstance(value, dict):
            for key in schema.get("required", []):
                if key not in value:
                    out.append((where, "is missing required field '%s'" % key))
            props = schema.get("properties", {})
            patterns = schema.get("patternProperties", {})
            for key, v in value.items():
                child = "%s/%s" % (path, key)
                if key in props:
                    self._check(props[key], v, child, out)
                    continue
                matched = False
                for pattern, s in patterns.items():
                    if re.search(pattern, key):
                        matched = True
                        self._check(s, v, child, out)
                if not matched and schema.get("additionalProperties") is False:
                    allowed = ", ".join(sorted(props)) if props else "ids matching " + ", ".join(patterns)
                    out.append((child, "is not a known field here (allowed: %s)" % allowed))


def _kind(value):
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)):
        return "number"
    if value is None:
        return "null"
    return {dict: "object", list: "array", str: "string"}.get(type(value), type(value).__name__)


def _hint(options):
    enums = [o["enum"] for o in options if "enum" in o]
    if not enums:
        return ""
    values = ", ".join(str(v) for v in enums[0])
    if any("pattern" in o for o in options):
        return " (use one of %s, or a hex colour such as #3a5f86)" % values
    return " (use one of %s, or a number)" % values


def _is_datetime(value):
    try:
        datetime.fromisoformat(value.replace("Z", "+00:00"))
        return "T" in value
    except ValueError:
        return False


# --- Board rules that JSON Schema cannot express, mirroring the app's loader.


def check_board(doc, schema):
    errors = []
    warnings = []
    err = lambda path, msg: errors.append((path, msg))
    warn = lambda path, msg: warnings.append((path, msg))
    validator = SchemaValidator(schema)

    if not isinstance(doc, dict):
        err("/", "the file must be a JSON object")
        return errors, warnings

    # Check the envelope without descending into elements, so element problems are reported one by one.
    envelope = dict(schema)
    envelope["properties"] = dict(schema["properties"])
    envelope["properties"]["elements"] = {"type": "object"}
    for path, msg in validator.errors(envelope, doc):
        err(path, msg)
    if errors:
        return errors, warnings

    elements = doc.get("elements", {})
    assets = doc.get("assets", {}) or {}
    comments = doc.get("comments", {}) or {}
    definitions = schema["definitions"]
    valid = {}
    for key, el in elements.items():
        path = "/elements/" + key
        if not re.match(r"^[A-Za-z0-9_-]{1,64}$", key):
            err(path, "id may only use letters, digits, '-' and '_' (max 64)")
            continue
        kind = el.get("type") if isinstance(el, dict) else None
        definition = definitions.get(str(kind).capitalize()) if kind else None
        if definition is None:
            err(path + "/type", "unknown element type %s (use one of %s)" % (json.dumps(kind), ", ".join(d.lower() for d in definitions)))
            continue
        problems = validator.errors(definition, el, path)
        for p, msg in problems:
            err(p, msg)
        if problems:
            continue
        if el["id"] != key:
            err(path + "/id", "must equal its key %s" % json.dumps(key))
        valid[key] = el

    page_of = {}
    for p, page in enumerate(doc["pages"]):
        seen = set()
        for i, id_ in enumerate(page["order"]):
            where = "/pages/%d/order/%d" % (p, i)
            if id_ not in elements:
                err(where, "%s is not in elements" % json.dumps(id_))
            elif id_ in page_of or id_ in seen:
                err(where, "%s is listed more than once; every element belongs to exactly one page" % json.dumps(id_))
            seen.add(id_)
            page_of.setdefault(id_, page["id"])
    for id_ in elements:
        if id_ not in page_of:
            err("/elements/" + id_, "is not listed in any page's order")
    page_ids = [p["id"] for p in doc["pages"]]
    if len(set(page_ids)) != len(page_ids):
        err("/pages", "page ids must be unique")

    for id_, a in assets.items():
        if isinstance(a, dict) and ("data" in a) == ("path" in a):
            err("/assets/" + id_, "needs exactly one of 'data' (base64) or 'path' (zip)")
        elif isinstance(a, dict) and "data" in a:
            try:
                base64.b64decode(a["data"], validate=True)
            except Exception:
                err("/assets/%s/data" % id_, "is not valid base64")

    index = {}
    for page in doc["pages"]:
        for i, id_ in enumerate(page["order"]):
            index.setdefault(id_, i)

    for id_, el in valid.items():
        path = "/elements/" + id_
        href = el.get("href")
        if href is not None:
            if href.startswith("#"):
                if href[1:] not in elements:
                    err(path + "/href", "links to %s, which is not an element" % href)
            elif not SAFE_HREF.match(href):
                err(path + "/href", "only http(s)://, mailto: or #element-id links are allowed")

        parent_id = el.get("parent")
        if parent_id is not None:
            parent = elements.get(parent_id)
            if not isinstance(parent, dict) or parent.get("type") != "container":
                err(path + "/parent", "%s is not a container (section)" % json.dumps(parent_id))
            elif page_of.get(parent_id) != page_of.get(id_):
                err(path + "/parent", "the section is on another page")
            elif index.get(parent_id, -1) > index.get(id_, -1):
                err(path, "comes before its section %s in the page order; children must come after their section" % json.dumps(parent_id))

        kind = el["type"]
        if kind == "arrow":
            for end in ("from", "to"):
                target = el[end]
                if isinstance(target, str):
                    if target not in elements:
                        err("%s/%s" % (path, end), "%s is not an element" % json.dumps(target))
                    elif page_of.get(target) != page_of.get(id_):
                        err("%s/%s" % (path, end), "%s is on another page" % json.dumps(target))
                    elif elements[target].get("type") == "arrow":
                        warn("%s/%s" % (path, end), "arrows should connect boxes, not other arrows")
        elif kind == "html":
            check_embed(el, path, warn)
        elif kind == "sticker" and el.get("on") is not None and el["on"] not in elements:
            err(path + "/on", "%s is not an element" % json.dumps(el["on"]))
        elif kind == "image" and el["src"] not in assets:
            err(path + "/src", "%s is not in assets" % json.dumps(el["src"]))
        elif kind == "stroke":
            if len(el["points"]) % 2:
                err(path + "/points", "needs an even number of values: x0, y0, x1, y1, ...")
            elif "pressure" in el and len(el["pressure"]) != len(el["points"]) // 2:
                err(path + "/pressure", "needs one value per point (%d)" % (len(el["points"]) // 2))
        elif kind == "table":
            rows, cols = el["rows"], el["cols"]
            for rid, row in rows.items():
                for cid in row["cells"]:
                    if cid not in cols:
                        err("%s/rows/%s/cells/%s" % (path, rid, cid), "is not a column id")
            for rid, fills in (el.get("fills") or {}).items():
                for cid in fills:
                    if rid not in rows or cid not in cols:
                        err("%s/fills/%s/%s" % (path, rid, cid), "names a row or column that does not exist")
            heat = el.get("heat")
            if heat and heat["id"] not in (rows if heat["axis"] == "row" else cols):
                err(path + "/heat/id", "is not a %s id" % heat["axis"])
            for i, span in enumerate(el.get("spans") or []):
                if span["row"] not in rows or span["col"] not in cols:
                    err("%s/spans/%d" % (path, i), "names a row or column that does not exist")

    for id_, el in valid.items():
        seen = {id_}
        current = el
        while current.get("parent") in valid:
            parent_id = current["parent"]
            if parent_id in seen:
                err("/elements/%s/parent" % id_, "sections contain each other in a loop")
                break
            seen.add(parent_id)
            current = valid[parent_id]

    for cid, c in comments.items():
        at = c.get("at", {})
        if "element" in at and at["element"] not in elements:
            err("/comments/%s/at" % cid, "%s is not an element" % json.dumps(at["element"]))
        if "page" in at and at["page"] not in page_ids:
            err("/comments/%s/at" % cid, "%s is not a page" % json.dumps(at["page"]))

    lint(valid, page_of, warn)
    return errors, warnings


def check_embed(el, path, warn):
    """An embed with a viewer: the mark and the state it shows agree, and a formula is LaTeX KaTeX can draw."""
    m = EMBED_MARK.search(el["html"])
    kind = m.group(1).lower() if m else None
    state = el.get("state") if isinstance(el.get("state"), dict) else {}
    if kind is None:
        for key in EMBED_HTML:
            if key in state:
                warn(path + "/html", "state.%s is shown only when html holds the %s mark; use boardkit's %s()" % (key, key, "formula" if key == "latex" else key))
        return
    if kind not in EMBED_HTML:
        warn(path + "/html", "Board has no viewer called %s (it has %s)" % (json.dumps(kind), ", ".join(EMBED_HTML)))
        return
    value = state.get(kind)
    if not isinstance(value, str) or not value.strip():
        warn(path + "/state", "a %s embed shows state.%s, which is missing or empty" % (kind, kind))
    elif kind == "latex":
        where = path + "/state/latex"
        problem = latex_escape_problem(value)
        if problem:
            warn(where, problem)
        if strip_delimiters(value) != value.strip():
            warn(where, "leave out the $$ (or \\[ \\]) around the formula")
        document = LATEX_DOCUMENT.search(value)
        if document:
            warn(where, "KaTeX draws math only, not \\%s; keep to what goes between $$ and $$" % document.group(1))
    elif "BPMNDiagram" not in value:
        warn(path + "/state/bpmn", "has no drawing (BPMNDiagram), so the app cannot show it; lay the process out with shapes and arrows instead")


# --- Layout hints: not errors, but things that make a board look broken.


def box(el):
    if el["type"] == "arrow":
        return None
    x, y, w, h = el["x"], el["y"], el["w"], el["h"]
    if el["type"] == "container":
        return (x, y - SECTION_TITLE_BAND, w, h + SECTION_TITLE_BAND)
    return (x, y, w, h)


def overlap(a, b):
    return a[0] < b[0] + b[2] and b[0] < a[0] + a[2] and a[1] < b[1] + b[3] and b[1] < a[1] + a[3]


TABLE_ROW = 36


def in_empty_cell(el, table):
    """Whether el lies inside one empty cell of table, as a formula or picture placed in it does. Rows without a
    height are taken at one line of text."""
    x, y, w, h = box(el)
    cols = sorted(table["cols"].items(), key=lambda c: c[1]["at"])
    rows = sorted(table["rows"].items(), key=lambda r: r[1]["at"])
    top = table["y"]
    for _, row in rows:
        rh = max(TABLE_ROW, row.get("h") or TABLE_ROW)
        left = table["x"]
        for cid, col in cols:
            if not row["cells"].get(cid) and left <= x and x + w <= left + col["w"] and top <= y and y + h <= top + rh:
                return True
            left += col["w"]
        top += rh
    return False


def ancestors(el, valid):
    out = set()
    while el.get("parent") in valid and el["parent"] not in out:
        out.add(el["parent"])
        el = valid[el["parent"]]
    return out


def text_size(el):
    size = el.get("size", "body")
    return size if isinstance(size, (int, float)) else TEXT_SIZES.get(size, 16)


def plain(text):
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    return re.sub(r"[*`]", "", text)


def label_area(kind, w, h):
    # Same insets as labelInsets() in src/geometry/shapes.ts, which places shape labels in the app.
    if kind == "diamond":
        return w * 0.56, h * 0.56
    if kind == "hexagon":
        return w * 0.64, h - 16
    if kind == "parallelogram":
        return w * 0.76, h - 16
    if kind in ("ellipse", "cloud"):
        return w * 0.72, h * 0.68
    if kind == "database":
        return w - 20, h - min(h * 0.28, w * 0.36) - 8
    if kind == "document":
        return w - 24, h - 8 - min(h * 0.18, 20)
    if kind == "person":
        r = min(w, h) * 0.2
        body = min(h - (2 * r + 8), h * 0.55)
        side = max(6, w / 2 - min(w * 0.42, body * 0.9) + 6)
        return w - 2 * side, body * 0.72 - 4
    if kind == "note":
        return w - 28, h - 28
    return w - 24, h - 20


def estimated_lines(text, size, width):
    # Inter averages about half an em per character.
    char_w = size * 0.5
    lines = 0
    for line in plain(text).split("\n"):
        line = re.sub(r"^(- |\d+\. )", "  ", line)
        lines += max(1, math.ceil(len(line) * char_w / max(width, 1)))
    return lines


# Arrow routes, the same way src/geometry/arrow-route.ts draws them: an end on a
# box attaches at the middle of a side, leaves straight out for 24 units, passes
# every bend in order and turns at right angles (elbow), or runs straight.
STUB = 24
NORMALS = {"top": (0, -1), "right": (1, 0), "bottom": (0, 1), "left": (-1, 0)}


def _center(r):
    return (r[0] + r[2] / 2, r[1] + r[3] / 2)


def side_anchor(r, side):
    x, y, w, h = r
    return {"top": (x + w / 2, y), "right": (x + w, y + h / 2), "bottom": (x + w / 2, y + h), "left": (x, y + h / 2)}[side]


def auto_side(r, toward):
    cx, cy = _center(r)
    dx = (toward[0] - cx) / max(r[2], 1)
    dy = (toward[1] - cy) / max(r[3], 1)
    if abs(dx) >= abs(dy):
        return "right" if dx >= 0 else "left"
    return "bottom" if dy >= 0 else "top"


def arrow_points(arrow, valid):
    def resolve(end):
        if isinstance(end, str):
            el = valid.get(end)
            return (el["x"], el["y"], el["w"], el["h"]) if el and el["type"] != "arrow" else None
        return (end[0], end[1])

    a, b = resolve(arrow["from"]), resolve(arrow["to"])
    if a is None or b is None:
        return None
    bends = [tuple(p) for p in arrow.get("bends") or []]
    ca = _center(a) if len(a) == 4 else a
    cb = _center(b) if len(b) == 4 else b

    def end_of(target, side, toward):
        if len(target) == 2:
            return target, None
        s = side if side and side != "auto" else auto_side(target, toward)
        return side_anchor(target, s), NORMALS[s]

    start, n0 = end_of(a, arrow.get("fromSide"), bends[0] if bends else cb)
    end, n1 = end_of(b, arrow.get("toSide"), bends[-1] if bends else ca)
    if arrow.get("route", "elbow") != "elbow":
        return [start] + bends + [end]
    way = [start]
    if n0:
        way.append((start[0] + n0[0] * STUB, start[1] + n0[1] * STUB))
    way += bends
    if n1:
        way.append((end[0] + n1[0] * STUB, end[1] + n1[1] * STUB))
    way.append(end)
    out = [way[0]]
    horizontal = n0[1] == 0 if n0 else abs(way[1][0] - way[0][0]) >= abs(way[1][1] - way[0][1])
    for p in way[1:]:
        prev = out[-1]
        if prev[0] != p[0] and prev[1] != p[1]:
            out.append((p[0], prev[1]) if horizontal else (prev[0], p[1]))
            horizontal = not horizontal
        else:
            horizontal = prev[1] == p[1]
        out.append(p)
    return out


def point_along(points, t):
    lengths = [math.hypot(q[0] - p[0], q[1] - p[1]) for p, q in zip(points, points[1:])]
    remaining = sum(lengths) * t
    for (p, q), length in zip(zip(points, points[1:]), lengths):
        if remaining <= length:
            k = remaining / length if length else 0
            return (p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k)
        remaining -= length
    return points[-1]


def segment_hits(p, q, r, inset=2):
    # Liang-Barsky clipping against the box shrunk by `inset`, so touching an edge does not count.
    x0, y0, x1, y1 = r[0] + inset, r[1] + inset, r[0] + r[2] - inset, r[1] + r[3] - inset
    if x1 <= x0 or y1 <= y0:
        return False
    dx, dy = q[0] - p[0], q[1] - p[1]
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, p[0] - x0), (dx, x1 - p[0]), (-dy, p[1] - y0), (dy, y1 - p[1])):
        if pk == 0:
            if qk < 0:
                return False
            continue
        t = qk / pk
        if pk < 0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return False
    return True


def lint(valid, page_of, warn):
    solid = ("shape", "text", "table", "image", "html", "link", "container")
    by_page = {}
    for id_, el in valid.items():
        if el["type"] in solid:
            by_page.setdefault(page_of.get(id_), []).append(id_)

    in_cells = set()
    for ids in by_page.values():
        for i, a in enumerate(ids):
            for b in ids[i + 1 :]:
                ea, eb = valid[a], valid[b]
                if a in ancestors(eb, valid) or b in ancestors(ea, valid):
                    continue
                # A formula or picture in an empty cell sits in the table on purpose, centred in the cell rather than on the grid.
                inside = (b if ea["type"] == "table" and in_empty_cell(eb, ea) else a if eb["type"] == "table" and in_empty_cell(ea, eb) else None)
                if inside:
                    in_cells.add(inside)
                    continue
                if overlap(box(ea), box(eb)):
                    warn("/elements/" + a, "overlaps %s; leave at least 24 units between boxes" % b)

    for id_, el in valid.items():
        path = "/elements/" + id_
        parent = valid.get(el.get("parent"))
        if parent and el["type"] != "arrow":
            px, py, pw, ph = parent["x"], parent["y"], parent["w"], parent["h"]
            x, y, w, h = box(el)
            if x < px or y < py or x + w > px + pw or y + h > py + ph:
                warn(path, "sticks out of its section %s; grow the section or move the element inside" % el["parent"])

        if el["type"] == "shape" and el.get("text"):
            size = text_size(el)
            avail_w, avail_h = label_area(el["kind"], el["w"], el["h"])
            need = estimated_lines(el["text"], size, avail_w) * size * 1.4
            if need > avail_h + 2:
                warn(path, "text probably does not fit (about %d units tall in a %d unit space); enlarge the shape or shorten the text" % (need, avail_h))
        if el["type"] == "text" and el.get("text") and text_size(el) <= 28:
            longest = max(len(plain(l)) for l in el["text"].split("\n"))
            if "wrap" not in el and longest * text_size(el) * 0.5 > 960:
                warn(path, "has very long lines but no 'wrap'; set wrap to a width so the text wraps")

        if el["type"] == "arrow" and el.get("route") != "curve":
            points = arrow_points(el, valid)
            if points:
                ends = {e for e in (el["from"], el["to"]) if isinstance(e, str)}
                around = set(ends)
                for e in ends:
                    around |= ancestors(valid[e], valid) if e in valid else set()
                same_page = [o for o in valid.values() if o["type"] in solid and page_of.get(o["id"]) == page_of.get(id_)]
                # Boxes block an arrow; for a section only its title band does, unless the arrow starts or ends inside it.
                blockers = [
                    (o["id"], (o["x"], o["y"], o["w"], o["h"]) if o["type"] != "container" else (o["x"], o["y"] - SECTION_TITLE_BAND, o["w"], SECTION_TITLE_BAND))
                    for o in same_page
                    if o["id"] not in around
                ]
                hit = []
                for p, q in zip(points, points[1:]):
                    for oid, r in blockers:
                        if oid not in hit and segment_hits(p, q, r):
                            hit.append(oid)
                if hit:
                    warn(path, "runs through %s; pick sides that face each other or add bends to go around" % ", ".join(hit))
                if el.get("label"):
                    mx, my = point_along(points, 0.5)
                    lw, lh = len(el["label"]) * 13 * 0.5 + 12, 20
                    label = (mx - lw / 2, my - lh / 2, lw, lh)
                    under = [o["id"] for o in same_page if o["type"] != "container" and o["id"] not in ends and overlap(label, box(o))]
                    if under:
                        warn(path, "label sits on top of %s; move the arrow, shorten the label or add a bend so the middle of the route is clear" % ", ".join(under))

        if el["type"] in solid and (el["x"] % 12 or el["y"] % 12) and id_ not in in_cells:
            warn(path, "is off the 24-unit grid (x=%s, y=%s); snapping to multiples of 24 keeps layouts tidy" % (el["x"], el["y"]))


# A board locked with a password in Board (FORMAT.md section 1): encrypted, so nothing here can read it.
ENCRYPTED_MAGIC = b"BOARDENC"
LOCKED = (
    "this board is locked with a password, so its content is encrypted and cannot be read here; "
    "ask the user to remove the password in Board (File > Password... > Remove password), save, and upload it again"
)


def main(argv):
    if len(argv) < 2 or argv[1] in ("-h", "--help"):
        print(__doc__.strip())
        return 2
    file = Path(argv[1])
    as_json = "--json" in argv
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    raw = file.read_bytes()
    if raw[:4] == b"PK\x03\x04":
        import io
        import zipfile

        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            raw = z.read("board.json")
    if raw[:8] == ENCRYPTED_MAGIC:
        doc, errors, warnings = {}, [("/", LOCKED)], []
    else:
        try:
            doc = json.loads(raw.decode("utf-8-sig"))
        except (UnicodeDecodeError, json.JSONDecodeError) as e:
            doc, errors, warnings = {}, [("/", "not valid JSON: %s" % e)], []
        else:
            errors, warnings = check_board(doc, schema)

    if as_json:
        print(json.dumps({"ok": not errors, "errors": errors, "warnings": warnings}, indent=2))
    else:
        print(report(doc if isinstance(doc, dict) else {}, errors, warnings))
    return 1 if errors else 0


def report(doc, errors, warnings):
    """The text the command line prints; boardkit's save() prints the same."""
    plural = lambda n, word: "%d %s%s" % (n, word, "" if n == 1 else "s")
    lines = ["error   %s: %s" % e for e in errors] + ["warning %s: %s" % w for w in warnings]
    if errors:
        lines.append("FAILED: %s, %s" % (plural(len(errors), "error"), plural(len(warnings), "warning")))
    else:
        count = len(doc.get("elements", {}))
        lines.append("OK: %s on %s%s" % (plural(count, "element"), plural(len(doc.get("pages", [])), "page"), ", " + plural(len(warnings), "warning") if warnings else ""))
    return "\n".join(lines)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
