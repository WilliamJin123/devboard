# /// script
# dependencies = ["fonttools", "brotli"]
# ///
"""The checkboxes of a list, ☐ and ☑, as a font of two letters: none of Excalidraw's fonts has them, so each device
would draw its own, of its own width. Both have one width: a tick moves no words.
Also the fixed space (U+00A0) of Comic Shanns, whose files leave it out: WebKit took one half as wide from another font,
and no column of an agent's text lined up on the iPad.
Out: assets/fonts/Checks.ttf (the server's pictures) and frontend/src/checks.woff2 (the page).
Usage: uv run scripts/build-check-font.py"""

import math
from pathlib import Path

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen

APP = Path(__file__).resolve().parent.parent
WIDTH = 760  # of 1000 to the em
SPACE = 550  # every letter of Comic Shanns
LEFT, FOOT, SIDE = 70, -30, 620  # the box
LINE = 62  # how thick its lines are
ROUND = 110


def box(pen, inset, back):
    a, b = LEFT + inset, LEFT + SIDE - inset
    c, d = FOOT + inset, FOOT + SIDE - inset
    r = ROUND - inset
    k = r * 0.45
    path = [
        ("lineTo", (b - r, c)), ("curveTo", (b - k, c), (b, c + k), (b, c + r)),
        ("lineTo", (b, d - r)), ("curveTo", (b, d - k), (b - k, d), (b - r, d)),
        ("lineTo", (a + r, d)), ("curveTo", (a + k, d), (a, d - k), (a, d - r)),
        ("lineTo", (a, c + r)), ("curveTo", (a, c + k), (a + k, c), (a + r, c)),
    ]
    pen.moveTo((a + r, c))
    if not back:
        for name, *points in path:
            getattr(pen, name)(*points)
    else:
        at = (a + r, c)
        steps = []
        for name, *points in path:
            steps.append((name, [at, *points[:-1]]))
            at = points[-1]
        for name, points in reversed(steps):
            getattr(pen, name)(*reversed(points))
    pen.closePath()


def tick(pen):
    # one stroke of a pen: down, then up and out of the box
    line = [(195, 300), (345, 130), (650, 610)]
    half = 48
    side = []
    for (x1, y1), (x2, y2) in zip(line, line[1:]):
        far = math.hypot(x2 - x1, y2 - y1)
        side.append(((y1 - y2) / far * half, (x2 - x1) / far * half))
    (n1x, n1y), (n2x, n2y) = side
    (ax, ay), (bx, by), (cx, cy) = line
    mx, my = n1x + n2x, n1y + n2y
    k = 2 * half * half / (mx * mx + my * my)
    points = [
        (ax + n1x, ay + n1y), (bx + mx * k, by + my * k), (cx + n2x, cy + n2y),
        (cx - n2x, cy - n2y), (bx - mx * k, by - my * k), (ax - n1x, ay - n1y),
    ]
    pen.moveTo(points[0])
    for p in points[1:]:
        pen.lineTo(p)
    pen.closePath()


def drawn(ticked):
    glyph = TTGlyphPen(None)
    pen = Cu2QuPen(glyph, 1.0, reverse_direction=True)
    box(pen, 0, False)
    box(pen, LINE, True)
    if ticked:
        tick(pen)
    return glyph.glyph()


empty = TTGlyphPen(None).glyph()
names = [".notdef", "space", "open", "ticked"]
font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder(names)
# WebKit gives a fixed space the width of the font's own space, so that one is here too
font.setupCharacterMap({0x20: "space", 0xA0: "space", 0x2610: "open", 0x2611: "ticked"})
font.setupGlyf({".notdef": empty, "space": empty, "open": drawn(False), "ticked": drawn(True)})
glyf = font.font["glyf"]
font.setupHorizontalMetrics({n: (SPACE if n == "space" else WIDTH, getattr(glyf[n], "xMin", 0)) for n in names})
font.setupHorizontalHeader(ascent=886, descent=-374)
font.setupNameTable(
    {
        "familyName": "Devboard Checks",
        "styleName": "Regular",
        "fullName": "Devboard Checks Regular",
        "psName": "DevboardChecks-Regular",  # resvg leaves out a font with no such name
    }
)
font.setupOS2(sTypoAscender=886, sTypoDescender=-374, usWinAscent=886, usWinDescent=374)
font.setupPost()
font.save(APP / "assets/fonts/Checks.ttf")
font.font.flavor = "woff2"
font.font.save(APP / "frontend/src/checks.woff2")
