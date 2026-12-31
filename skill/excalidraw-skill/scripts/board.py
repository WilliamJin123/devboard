#!/usr/bin/env python3
"""The parts of a system-design page, so each page gets the same look. The rules: references/system-design-boards.md.
A page is a script that calls these and ends with done(). Run it, then add its output:  python3 page.py > s.json && draw clear --yes && draw add s.json
done() stops when words run over other words or over the edge of a box, and when two parts share an id."""
import json, re, sys, textwrap, urllib.request
VIOLET = '#6741d9'  # only for choices: what was picked, its price, and what else there was
E, WIDE, BOXES, BAD = [], .56, [], []  # WIDE: one letter is this part of the font size wide. BAD: what done() stops on
def keep(t): return re.sub(r'(?m)^ +|  +', lambda m: '\u00a0' * len(m[0]), t)  # a picture drops indents and double spaces, a fixed space stays
def text(x, y, t, size=20, room=None, **k):  # room: the words must fit in this width. returns the y below it
    w = round(max(map(len, t.split('\n'))) * size * WIDE)
    if room and w > room: BAD.append(f'too wide by {w - room}: {t[:70]!r}')
    E.append(dict(id=f't{len(E)}', type='text', x=x, y=y, width=w, height=round(size * 1.25 * (t.count('\n') + 1)), text=keep(t), fontSize=size, **k))
    return y + E[-1]['height']
def wrap(t, width, size=18, hang=0):  # breaks the lines to this width. hang: the later lines start this many letters in
    n = int(width / size / WIDE)
    return '\n'.join('\n'.join(textwrap.wrap(l, n, subsequent_indent=' ' * hang, break_on_hyphens=False) or ['']) for l in t.split('\n'))
def para(x, y, t, width, size=18): return text(x, y, wrap(t, width, size), size)
def box(id, x, y, title, body='', size=18, width=0, height=0, name='area'):  # a part with its pseudocode in it, as large as its words. returns its right edge and the y below it
    longest = lambda t, s: max(map(len, t.split('\n'))) * s * WIDE
    w = max(width, round(max(longest(title, 24), longest(body, size)) + 52)); h = max(height, 62 + (round(size * 1.25 * (body.count('\n') + 1)) + 22 if body else 0))
    shape(id, name, x, y, '', width=w, height=h); text(x + 24, y + 16, title, 24); body and text(x + 24, y + 60, body, size)
    return x + w, y + h
def shape(id, name, x, y, t='', **k):
    E.append(dict(id=id, shape=name, x=x, y=y, text=keep(t), **k))
    if 'width' in k and 'height' in k: BOXES.append((id, x, y, k['width'], k['height']))
def arrow(a, b, t=None, via=None, both=False, dash=False):  # via: a place on the page the arrow bends through
    e = dict(id=f'{a}-{b}', type='arrow', x=0, y=0, startElementId=a, endElementId=b)
    if t: e |= dict(text=t, fontSize=16)
    row = next((b_ for b_ in BOXES if b_[0] == a and b_[3] > 600 and b_[4] < 100), None); to = next((q for q in E if q['id'] == b), None)  # a wide row: leave by its side, not through the rows above it
    if row and to and not via and to['x'] > row[1] + row[3]: via = ((row[1] + row[3] + 24 + to['x']) / 2, row[2] + row[4] / 2)
    if via: e['points'] = [[0, 0], *map(list, via if isinstance(via[0], (list, tuple)) else [via]), [0, 0]]
    if both: e['startArrowhead'] = 'arrow'
    if dash: e['strokeStyle'] = 'dashed'
    E.append(e)
def line(x, y, w): E.append(dict(id=f'l{len(E)}', type='line', x=x, y=y, points=[[0, 0], [w, 0]], roughness=0))
def dot(n, x, y): shape(f'n{n}-{len(E)}', 'badge', x, y, str(n))  # the number of a pattern, beside the place that uses it
def clock(x, y, t=''): shape(f'k{len(E)}', 'clock', x, y, '', width=44, height=56); t and text(x + 58, y + 11, t); return E[-2 if t else -1]['id']
def entity(id, x, y, name, *fields, width=300):
    for f in (name, *fields): len(f) * 20 * WIDE > width - 30 and BAD.append(f'{f!r} breaks in the entity {id}: width={round(len(f) * 20 * WIDE + 32)}')
    shape(id, 'entity', x + 8, y + 8, '\n'.join((name, *fields)), width=width - 16)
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
def promises(id, x, y, title, sub, items, w=1060, a=230, b=640, heads=('PRE', 'AFTER')):  # the main job, opened: a row for each step, (id, name, pre, after). returns the y below it
    h = 92 + 76 * len(items); shape(id, 'area', x, y, '', width=w, height=h); text(x + 24, y + 16, title, 26); text(x + 40 + len(title) * 15, y + 22, sub, 18, room=w - 60 - len(title) * 15)
    text(x + a, y + 60, heads[0], 16); text(x + b, y + 60, heads[1], 16)
    for i, (k, name, pre, post) in enumerate(items):
        r = y + 88 + i * 76; shape(k, 'step', x + 24, r, '', width=w - 48, height=64)
        text(x + 48, r + 18, name, 22, room=a - 58); text(x + a, r + 20, pre, 18, room=b - a - 10); text(x + b, r + 20, post, 18, room=w - b - 30)
    return y + h
def mark(letter, x, y): shape(f'm{letter}-{len(E)}', 'badge', x, y, letter, strokeColor=VIOLET)  # the letter of a choice, on the part it is about
def choice(letter, x, y, question, picked, plus, minus, instead, switch='', mine=False, width=640, size=18):
    """A choice, in violet, beside the part it is about: mark(letter) goes on the part. instead: one other way, or a list. mine: no decision card, so it is my own view."""
    rows = [('PICKED', picked), ('+', plus), ('-', minus), *(('INSTEAD', i) for i in ([instead] if isinstance(instead, str) else instead)), ('SWITCH', switch)]
    q = textwrap.fill(question + (' (my view)' if mine else ''), int((width - 60) / 20 / WIDE)); mark(letter, x, y - 6)
    y = text(x + 60, y, q, 20, strokeColor=VIOLET, customData=dict(look=dict(bold=[[0, len(q)]]))) + 8
    body = '\n'.join(wrap(f'{k:<9}{v}', width - 60, size, 9) for k, v in rows if v)
    return text(x + 60, y, body, size, strokeColor=VIOLET)
def patterns(y, items, across=4, step=760):  # what the black dots stand for: (name, how it is used here, where). returns the y below them
    for i in range(0, len(items), across):
        low = y
        for n, (name, how, where) in enumerate(items[i:i + across]):
            x = n * step; dot(i + n + 1, x, y - 8); text(x + 62, y, name, 22, room=step - 80); low = max(low, text(x + 62, text(x + 62, y + 34, how, 18, room=step - 80) + 2, where, 16, room=step - 80))
        y = low + 50
    return y
def choices(y, items, across=4, width=660, gap=70, x=0, first='A'):
    """Several choices side by side, lettered in order. items: the arguments of choice() after x and y, as a tuple, or (tuple, dict). returns the y below them"""
    for i in range(0, len(items), across):
        y = max(choice(chr(ord(first) + i + n), x + n * (width + gap), y, *(it[0] if isinstance(it[0], tuple) else it), **(it[1] if isinstance(it[0], tuple) else {}), width=width) for n, it in enumerate(items[i:i + across])) + 50
    return y
def top(here, title, sub, *cols, gap=80):  # the top of a page: links, title, one line, then columns of (title, lines). returns the y below
    nav(here); text(0, 0, title, 40); text(0, 64, sub, 22); x, end = 0, 110
    for t, body in cols:
        text(x, 140, t, 28); end = max(end, text(x, 188, body)); x += round(max(max(map(len, body.split('\n'))) * 20, len(t) * 28) * WIDE) + gap
    return end
def nav(here, start='Architecture', y=-60):
    """The links above the title: the pages of this chapter, the chapters beside it, and the chapter that compares them. They come from the pages there are (an empty page is left out), so draw a page again when a page is added."""
    N = json.load(urllib.request.urlopen('http://127.0.0.1:3100/api/tree'))['nodes']; by = {n['path']: n for n in N}; ids = {n['id']: n for n in N}
    if here not in by: sys.exit(f'no page {here!r}: draw project open makes it')
    kids = lambda n: sorted((k for k in N if k['parent'] == n['id']), key=lambda k: k['order'])
    def pages(n): return [n] * (n is me or n['rev'] > n['created'] + 1000) if n['kind'] == 'page' else [p for k in kids(n) for p in pages(k)]
    me = by[here]; up = ids[me['parent']]; t, look, bold = '', [], []
    def add(words, to=None, gap='     '):
        nonlocal t
        t += gap * bool(t); (bold if to is None else look).append([len(t), len(t) + len(words)] + ([] if to is None else ['#page=' + to['id']])); t += words
    if up['path'] != start: add(up['name'] + ':'); [add(p['name'], None if p is me else p) for p in kids(up) if p['kind'] == 'page']
    every = pages(by[start]); book = lambda p: p['path'].rsplit('/', 1)[0]; at = every.index(me)
    chapters = [p for i, p in enumerate(every) if i == 0 or book(p) != book(every[i - 1]) or book(p) == start]; mine = [p for p in chapters if every.index(p) <= at][-1]; k = chapters.index(mine)
    title = lambda p: p['name'] if book(p) == start else book(p)[len(start) + 1:].replace('/', ', ')
    for words, i in (('Before: ', k - 1), ('Next: ', k + 1)):
        if 0 <= i < len(chapters): add(words + title(chapters[i]), chapters[i], '          ' if words == 'Before: ' or k == 0 else '     ')
    text(0, y, t, 18, customData=dict(look=dict(links=look, bold=bold)))
def edges(y, cases, width=2850, gap=80, first=1):
    """The edge case breakdown at the end of a page: each case as a question, with its answer right under it. It tells, it does not quiz. cases: [(question, answer), ...]. first: the number of the first one. returns the y below them"""
    across = 4 if len(cases) == 4 else min(3, max(2, len(cases))); w = (width - gap * (across - 1)) // across if len(cases) > 2 else 1100
    for i in range(0, len(cases), across):
        low = y
        for n, (q, a) in enumerate(cases[i:i + across]):
            x = n * (w + gap); t = wrap(f'{first + i + n}. {q}', w, 20, 3)
            low = max(low, para(x, text(x, y, t, 20, customData=dict(look=dict(bold=[[0, len(t)]]))) + 8, a, w))
        y = low + 40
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
    ts = [e for e in E if e.get('type') == 'text']; bad = BAD[:]
    for i, a in enumerate(ts):
        for b in ts[i + 1:]:
            if a['x'] < b['x'] + b['width'] and b['x'] < a['x'] + a['width'] and a['y'] < b['y'] + b['height'] - 4 and b['y'] < a['y'] + a['height'] - 4: bad.append(f'{a["text"][:40]!r} runs over {b["text"][:40]!r}')
        for id, x, y, w, h in BOXES:
            if a['x'] < x + w and x < a['x'] + a['width'] and a['y'] < y + h and y < a['y'] + a['height'] and not (x <= a['x'] and a['x'] + a['width'] <= x + w and y <= a['y'] and a['y'] + a['height'] <= y + h): bad.append(f'{a["text"][:40]!r} crosses the edge of {id}')
    ids = [e['id'] for e in E]; bad += [f'two parts have the id {i}: the second one replaces the first' for i in {*ids} if ids.count(i) > 1]
    if bad: sys.exit('\n'.join(bad))
    print(json.dumps(E))
