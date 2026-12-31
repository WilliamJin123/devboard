#!/usr/bin/env python3
"""check_page.py <page.excalidraw>: what done() cannot see, since it needs the real arrows. An arrow that crosses words, or a part it does not belong to; a label on an edge."""
import json, sys
E = [e for e in json.load(open(sys.argv[1]))['elements'] if not e.get('isDeleted')]
by = {e['id']: e for e in E}
GROUND = {'zone', 'area', 'lane', 'brace'}  # an arrow may run into these: they hold other parts
kind = lambda e: (e.get('customData') or {}).get('shape')
def rect(e, by=0): return e['x'] - by, e['y'] - by, e['x'] + e['width'] + by, e['y'] + e['height'] + by
def holds(a, b): A, B = rect(a, 2), rect(b); return A[0] <= B[0] and A[1] <= B[1] and A[2] >= B[2] and A[3] >= B[3]
def line(e):
    P = [(e['x'] + p[0], e['y'] + p[1]) for p in e['points']]; out = []
    Q = [P[0], *P, P[-1]]
    for i in range(1, len(Q) - 2):
        a, b, c, d = Q[i - 1:i + 3]
        for n in range(41):
            t = n / 40
            out.append(tuple(.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3) for k in (0, 1)) if len(P) > 2 else tuple(b[k] + (c[k] - b[k]) * t for k in (0, 1)))
    return out
within = lambda p, r: r[0] < p[0] < r[2] and r[1] < p[1] < r[3]
bad = []
for t in E:  # the file keeps an old place for a label: it is drawn in the middle of its arrow
    a = by.get(t.get('containerId'))
    if a and a['type'] == 'arrow':
        n = len(a['points']); p, q = a['points'][(n - 1) // 2], a['points'][n // 2]
        t['x'], t['y'] = a['x'] + (p[0] + q[0]) / 2 - t['width'] / 2, a['y'] + (p[1] + q[1]) / 2 - t['height'] / 2
texts = [e for e in E if e['type'] == 'text']; bodies = [e for e in E if kind(e)]
for a in (e for e in E if e['type'] == 'arrow'):
    ends = [by.get((a.get(k) or {}).get('elementId')) for k in ('startBinding', 'endBinding')]; ends = [e for e in ends if e]
    pts = line(a); label = [t for t in texts if t.get('containerId') == a['id']]
    for t in texts:
        if t.get('containerId') == a['id']: continue
        if t.get('containerId') in {e['id'] for e in ends}: continue
        if any(within(p, rect(t, -3)) for p in pts): bad.append(f"arrow {a['id']} runs through {t['text'][:40]!r}")
        if label and (lambda A, B: A[0] < B[2] and B[0] < A[2] and A[1] < B[3] and B[1] < A[3])(rect(label[0]), rect(t)): bad.append(f"the label {label[0]['text'][:30]!r} of {a['id']} is on {t['text'][:40]!r}")
    for b in bodies:
        if b in ends or any(holds(b, e) for e in ends) or any(holds(e, b) for e in ends): continue
        if any(within(p, rect(b, -3)) for p in pts): bad.append(f"arrow {a['id']} runs through the {kind(b)} {b['id']}")
    for b in bodies:
        if label and kind(b) in GROUND | {'step', 'service'}:
            L, B = rect(label[0]), rect(b)
            if L[0] < B[2] and B[0] < L[2] and L[1] < B[3] and B[1] < L[3] and not holds(b, label[0]): bad.append(f"the label {label[0]['text'][:30]!r} of {a['id']} is on the edge of {b['id']}")
    if len(ends) == 2:
        (x0, y0), (x1, y1) = pts[0], pts[-1]
        if ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** .5 < 40: bad.append(f"arrow {a['id']} is very short")
hit = lambda A, B, d=3: A[0] < B[2] - d and B[0] < A[2] - d and A[1] < B[3] - d and B[1] < A[3] - d
for t in (t for t in texts if not t.get('containerId')):
    for b in bodies:
        if kind(b) not in GROUND and hit(rect(t), rect(b)) and not holds(b, t): bad.append(f"{t['text'][:40]!r} is on the {kind(b)} {b['id']}")
solid = [b for b in bodies if kind(b) not in GROUND | {'badge'}]
for i, a in enumerate(solid):
    for b in solid[i + 1:]:
        if hit(rect(a), rect(b)) and not holds(a, b) and not holds(b, a): bad.append(f"{a['id']} and {b['id']} are on each other")
print('\n'.join(dict.fromkeys(bad))) if bad else None
sys.exit(bool(bad))
