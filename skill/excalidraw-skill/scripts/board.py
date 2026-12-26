#!/usr/bin/env python3
"""The parts of a system-design page, so each page gets the same look. The rules: references/system-design-boards.md.
A page is a script that calls these and ends with done(). Run it, then add its output:  python3 page.py > s.json && draw clear --yes && draw add s.json
done() stops when words run over other words or over the edge of a box, and when two parts share an id."""
import json, re, sys
E, WIDE, BOXES = [], .56, []  # WIDE: one letter is this part of the font size wide
def keep(t): return re.sub(r'(?m)^ +|  +', lambda m: '\u00a0' * len(m[0]), t)  # a picture drops indents and double spaces, a fixed space stays
def text(x, y, t, size=20, room=None):  # room: the words must fit in this width
    w = round(max(map(len, t.split('\n'))) * size * WIDE)
    if room and w > room: sys.exit(f'too wide by {w - room}: {t[:70]!r}')
    E.append(dict(id=f't{len(E)}', type='text', x=x, y=y, width=w, height=round(size * 1.25 * (t.count('\n') + 1)), text=keep(t), fontSize=size))
def shape(id, name, x, y, t='', **k):
    E.append(dict(id=id, shape=name, x=x, y=y, text=keep(t), **k))
    if 'width' in k and 'height' in k: BOXES.append((id, x, y, k['width'], k['height']))
def arrow(a, b, t=None, via=None, both=False, dash=False):  # via: a place on the page the arrow bends through
    e = dict(id=f'{a}-{b}', type='arrow', x=0, y=0, startElementId=a, endElementId=b)
    if t: e |= dict(text=t, fontSize=16)
    if via: e['points'] = [[0, 0], *map(list, via if isinstance(via[0], (list, tuple)) else [via]), [0, 0]]
    if both: e['startArrowhead'] = 'arrow'
    if dash: e['strokeStyle'] = 'dashed'
    E.append(e)
def line(x, y, w): E.append(dict(id=f'l{len(E)}', type='line', x=x, y=y, points=[[0, 0], [w, 0]], roughness=0))
def dot(n, x, y): shape(f'n{n}-{len(E)}', 'badge', x, y, str(n))  # the number of a pattern, beside the place that uses it
def clock(x, y, t=''): shape(f'k{len(E)}', 'clock', x, y, '', width=44, height=56); t and text(x + 58, y + 11, t); return E[-2 if t else -1]['id']
def entity(id, x, y, name, *fields, width=300): shape(id, 'entity', x + 8, y + 8, '\n'.join((name, *fields)), width=width - 16)
def gate(id, cx, cy, name, conditions, size=20):  # a small gate with its middle at cx, cy, so arrows run through it. The conditions are plain text under its name
    shape(id, 'gate', cx - 42, cy - 44, name); w = max(map(len, conditions.split('\n'))) * size * WIDE; text(round(cx - w / 2), cy + 58, conditions, size)
def head(y, t, sub=''): text(0, y, t, 32); sub and text(0, y + 48, sub)
def table(x, y, cols, rows, top, step=34):  # cols: widths. returns the y below it
    for i, t in enumerate(top): text(x + sum(cols[:i]), y, t, 16)
    line(x, y + 28, sum(cols) - 30); y += 42
    for r in rows:
        for i, t in enumerate(r): t and text(x + sum(cols[:i]), y, t, room=cols[i] - 14)
        y += step + 25 * max(t.count('\n') for t in r)
    return y
def flow(k, y, name, why, steps, dots={}):  # one row of steps. dots: which step -> number of a pattern
    text(0, y + 8, name, 24); text(0, y + 44, why, 16, room=425)
    for i, t in enumerate(steps):
        x = 440 + i * 505
        if max(map(len, t.split('\n'))) * 20 * WIDE > 376: sys.exit(f'too wide for a step: {t!r}')
        shape(f'{k}{i}', 'service', x, y, t, width=390, height=100)
        if i: arrow(f'{k}{i - 1}', f'{k}{i}')
        if i in dots: dot(dots[i], x - 22, y - 24)
def done():
    ts = [e for e in E if e.get('type') == 'text']; bad = []
    for i, a in enumerate(ts):
        for b in ts[i + 1:]:
            if a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] - 4 and b['y'] < a['y'] + a['height'] - 4: bad.append(f'{a["text"][:40]!r} runs over {b["text"][:40]!r}')
        for id, x, y, w, h in BOXES:
            if a['x'] < x + w and x < a['x'] + a['width'] and a['y'] < y + h and y < a['y'] + a['height'] and not (x <= a['x'] and a['x'] + a['width'] <= x + w and y <= a['y'] and a['y'] + a['height'] <= y + h): bad.append(f'{a["text"][:40]!r} crosses the edge of {id}')
    ids = [e['id'] for e in E]; bad += [f'two parts have the id {i}: the second one replaces the first' for i in {*ids} if ids.count(i) > 1]
    if bad: sys.exit('\n'.join(bad))
    print(json.dumps(E))
