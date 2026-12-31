#!/usr/bin/env python3
# Devboard page "Architecture/Devboard/Main diagram": each part shows only what it promises. The hard parts are on the other pages
# redraw: ~/.agents/skills/excalidraw-skill/scripts/redraw.sh designs/book/main.py "Architecture/Devboard/Main diagram"
import sys
from pathlib import Path
sys.path.insert(0, str(Path.home() / '.agents/skills/excalidraw-skill/scripts'))
from board import arrow, choices, done, mark, promises, shape, text, top

here = 'Architecture/Devboard/Main diagram'
T = top(here, 'devboard: my agents and I draw on the same pages', 'This canvas. I draw on an iPad, with or without a network. Agents on my Mac draw on the same pages. Each part shows only what it promises.',
 ('It must', '1. open, draw and turn pages with no network\n2. let an agent draw on a page I do not look at\n3. bring both sides together, by itself\n4. bring back a page as it was last week\n5. turn handwriting into words\n6. take a note to a running agent'),
 ('It must hold', '- a confirmed stroke is on the disk of the Mac\n- a wrong page name never lands on another page\n- a page file is the old one or the new one\n- the same change sent twice counts once\n- of two edits that clash, both are kept\n- from outside, no page without a sign-in'),
 ('Entities', 'Page      a folder with a file of shapes\nNotebook  a folder of pages, or of notebooks\nShape     one stroke, box, text or image\nAction    make, move, rename, delete a page\nVersion   a git commit of one page\nNote      words for an agent, and shapes'),
 ('Size and speed, Dec 2026', '91 pages, 26 MB. The largest: 4.7 MB\na save: 11 ms. The largest page: 84 ms\nall page names: 14 ms\nmy edit on the Mac: about 2 s\nthat of an agent on the iPad: 0.4 s\n495 versions since Oct, 41 MB')) + 60

H = 950
shape('ip', 'zone', 330, T, 'The iPad: an app on the home screen', width=1000, height=H)
shape('mc', 'zone', 1720, T, 'The Mac, at home', width=1560, height=H)
W = T + 60
shape('me', 'user', 110, W + 170, 'me'); text(20, W + 320, 'I draw, turn pages,\nwrite a note.', 18); arrow('me', 'app')
e1 = promises('app', 380, W, 'The app', 'Excalidraw, with pages around it', [
 ('dr', 'draw', 'a stroke', 'in the copy here, 0.4 s after the pen lifts'),
 ('tu', 'turn', 'a page', 'on screen from the copy. The rest follows'),
 ('ac', 'act', 'make, move, delete', 'done here. It waits in a list for the Mac'),
 ('wr', 'write', 'ink, with Text in hand', 'words in its place. Else the ink stays'),
 ('nt', 'note', 'words, some shapes', 'each session that listens has them')], w=900, a=150, b=420); mark('D', 1256, W - 24)
shape('db', 'database', 700, e1 + 130, 'its copy'); arrow('app', 'db', both=True); mark('B', 850, e1 + 116)
text(380, e1 + 135, 'Every page, every image.\nWhat the Mac has not\nconfirmed. The actions\nthat still wait.', 18); text(930, e1 + 135, 'The app opens from here,\nnever from the network.\nIts code is kept here too.', 18)

shape('cf', 'cloud', 1440, W + 100, 'Cloudflare'); arrow('app', 'cf', both=True); text(1375, W + 245, 'A tunnel. It sees the\ntraffic, holds no page.', 18)
shape('dk', 'lock', 1770, W + 110, 'the door'); arrow('cf', 'dk', both=True); text(1755, W + 270, 'A passkey. Out\nafter 365 days\nwith no use.', 18)

S = 2010
e2 = promises('sv', S, W, 'The server', 'one Node program, a store in memory for each open page', [
 ('pu', 'push', 'the shapes I changed', 'one wins, the other is kept in a file'),
 ('pl', 'pull', 'what the iPad holds', 'only what is different'),
 ('op', 'act', 'a list of page actions', 'each one runs once, also after a crash'),
 ('ad', 'draw', 'the name of a page, shapes', 'on that page. No such page: 404'),
 ('te', 'tell', 'a save', 'each open page has it')], w=880, a=130, b=420)
arrow('dk', 'sv', both=True)
shape('fi', 'files', 2270, e2 + 130, 'page files'); arrow('sv', 'fi', both=True); mark('A', 2420, e2 + 116); text(2180, e2 + 290, 'A folder for each page,\na JSON file for its shapes.\nWritten whole, each time.', 18)
shape('gt', 'database', 1790, e2 + 130, 'git'); arrow('fi', 'gt', 'a version, 3 min after the last edit'); text(1770, e2 + 290, 'Every version\nof every page.', 18)
shape('gh', 'cloud', 1420, e2 + 125, 'GitHub'); arrow('gt', 'gh'); text(1400, e2 + 290, 'Private, each hour.\nThe way back if the\nMac dies. The iPad has\nwhat is newer.', 18)
shape('ag', 'agent', 3110, W + 230, 'agents'); arrow('ag', 'sv', both=True); text(2930, W + 385, 'Sessions of Claude, by the\ncommand "draw". This page\nwas drawn that way.', 18); mark('C', 3224, W + 220)
shape('ri', 'chip', 2740, e2 + 135, 'read-ink'); arrow('sv', 'ri'); text(2690, e2 + 290, 'Reads handwriting.\nA program apart, so\na crash stays there.', 18)

y = T + H + 60
text(0, y, 'Choices', 32)
choices(y + 70, [
 ('Where is the true page?', 'in a JSON file on the Mac, one for each page', 'an agent reads it, git keeps it, a broken one breaks its own page only', 'each save writes the whole page. No Mac, no agents', ['a database: one more format to back up and read', 'a hosted board: my notes at a vendor, and agents get only its API'], 'two servers need the same page, or saves pass 250 ms'),
 ('How does the iPad work with no Mac?', 'it keeps a copy of every page and does all by itself', 'no stroke waits for a network', 'two copies can part, so a merge is needed. A lost iPad holds all pages', ['only the pages I opened: it was so until Dec 22, and a new page needed the Mac', 'always ask the server: a dead board on a train'], 'the pages do not fit on the iPad. Today 26 MB'),
 ('How does an agent draw?', 'with the shapes I draw with, through the same server, on a page it names', 'I can move what it drew. It works on any page while I am on another', 'it must see a picture to know that it looks right', ['a page of HTML or an image: I cannot draw in it', 'on the page I look at: it was so. A turn of the page stopped the agent'], 'agents and I often change the same shapes'),
 ('Write a canvas, or take one?', 'take Excalidraw, and a small open server around it', 'a pen, shapes and a file format on the first day', 'some of its parts are patched by us in the build. A new version can break a patch, and then the build stops', ['tldraw: it needs a license key once the page is live', 'our own canvas: months, for a worse pen'], 'the patches cost more than a canvas', True)])
done()
