#!/usr/bin/env python3
# Devboard page "Architecture/Devboard/Saves, versions, ink, door": one save, a page of last week, handwriting, who may come in
# redraw: ~/.agents/skills/excalidraw-skill/scripts/redraw.sh designs/book/saves_versions.py "Architecture/Devboard/Saves, versions, ink, door"
import sys
from pathlib import Path
sys.path.insert(0, str(Path.home() / '.agents/skills/excalidraw-skill/scripts'))
from board import arrow, box, choice, done, dot, edges, entity, gate, head, mark, patterns, shape, table, text, top

here = 'Architecture/Devboard/Saves, versions, ink, door'
top(here, 'devboard: saves, versions, ink, door', '$name=5 is a number you can change in the code, with its value now. A black dot is a pattern, listed at the end.')

# 1. one save
Y = 150
head(Y, '1. One save: on the disk, or it did not happen', 'Once the Mac confirms an edit, the iPad stops sending it. So the Mac may only say yes when the disk has it.')
A = Y + 150
entity('pg', -8, A - 20, 'A page is a folder', 'canvas-state-v1.json   its shapes', 'page.json              id, order', 'blobs/                 its images', 'canvas-state.lock      whose it is', width=490)
text(0, A + 185, 'Its name is the name of the folder.\nSo Finder, git and an agent see the\nsame notebooks as I do.', 18)
r1, b1 = box('co', 560, A - 20, 'commit(change)', 'the page is fenced?   then 500\ncopy its shapes in memory\nmake the change in memory\nwrite a .tmp file, flush it to the disk\nrename it over the page file\nflush the folder\nthen tell: each open page,\n           and the timer of the versions\n\nit fails before the rename:\n    the copy comes back, 500\nit fails after the rename:\n    fenced, no more writes until a restart', width=500); arrow('pg', 'co'); dot(1, r1 - 30, A - 44); mark('A', 536, A - 44)
text(560, b1 + 22, 'There is no "await" in it. So Node runs one save\nat a time, and no other request sees half of it.', 18)
gate('lk', 1230, A + 60, 'whose page?', 'at the first use:\n1. the lock is free: take it\n2. its owner is dead: take it\n3. else: 500 for this page', 18); arrow('lk', 'co')
t1 = table(1480, A - 20, [330, 380], [
 ('while it writes .tmp', 'the old page. The iPad\nsends the edit again'),
 ('after the rename', 'the new page. The iPad\nsends it again: no change'),
 ('the file is broken', 'this page says 500, the\nothers work. Also after\na restart')], ('the Mac stops', 'then'))
ya = choice('A', 2260, A - 20, 'Write the whole page for each dot?', 'yes, one file, each time', 'one rename is the whole trick. The file is always complete', 'the largest page takes 84 ms, and every other request waits', ['a row for each shape in SQLite: fast, but git and agents see one closed file', 'add each change to a log: it needs a reader, and a job that cuts it'], 'the log often says "Slow save", which it does above $slow=250 ms. So far: never')

# 2. versions
Y = max(b1 + 90, t1, ya, A + 330) + 60
head(Y, '2. A page as it was last week', 'The pages were in git already, for the backup. So a version is a commit.')
B = Y + 150
shape('sa', 'service', 0, B, 'a save', width=190, height=90)
shape('ti', 'clock', 330, B - 5, 'wait', width=90, height=110); arrow('sa', 'ti'); text(255, B + 160, '$quiet=3 min with no edit,\nor $steady=20 min of work', 18)
shape('gi', 'database', 640, B - 10, 'git commit'); arrow('ti', 'gi'); text(590, B + 160, 'Page: its id. A new name\ndoes not break the trail.\nBy: tab, agent, or both.', 18); mark('B', 780, B - 34); dot(2, 600, B - 34)
shape('gu', 'cloud', 1020, B - 10, 'GitHub'); arrow('gi', 'gu', 'each hour'); text(1010, B + 160, 'If the Mac dies: GitHub lacks\n80 min of work at most. The\niPad has all that it pulled.', 18)
r2, b2 = box('re', 1400, B - 20, 'restore(page, version)', 'make a version of today. No? Then stop\nfor each shape of the old version:\n    its version = the higher of both, + 1\nfor each shape that is new since then:\n    deleted, its version + 1\none save, tell each open page', width=500); arrow('gi', 're', via=(1000, B - 50)); dot(3, r2 - 30, B - 44)
text(1400, b2 + 22, 'A restore is a set of new edits. It wins the merge,\nbut not over a drag made on a device that is away.', 18)
text(0, B + 260, 'A hole that this page found. Until Dec 31 the timer was only in memory. A restart in those 3 minutes, and\nthat page got no version until its next edit, or 3:30 at night, when a job commits what is left.\nNow each start makes the ones that are missing.', 18)
yb = choice('B', 2260, B - 20, 'Where are the old versions?', 'in git: a commit for each page', 'no second store, and the backup has the history too', 'each version holds the whole page. The list of a page takes 0.2 s, and more with each commit', ['a table of copies: one more thing to back up', 'a log of all edits: it needs another way to merge'], 'the list takes 1 s, or the repo has 1 GB. Today 41 MB')

# 3. ink
Y = max(B + 330, b2 + 90, yb) + 60
head(Y, '3. Handwriting to words', 'A web page gets the strokes of the Pencil, but nothing in it can read them. The Mac can.')
C = Y + 160
shape('st', 'notebook', 20, C, 'strokes'); text(0, C + 170, 'with Text in hand.\nA tap opens a text\nbox instead', 18)
gate('re1', 400, C + 60, 'read now?', '1. the pen rests $rest=0.9 s\n2. nothing else moves\n3. it is more than a dot\n   or a line', 18); arrow('st', 're1')
shape('li', 'service', 640, C, 'sort into lines,\non the iPad', width=260, height=100); arrow('re1', 'li')
shape('in', 'chip', 1010, C - 10, 'read-ink'); arrow('li', 'in'); text(960, C + 170, 'A small program on the Mac,\nwith a reader that Apple\nkeeps private. 50 ms a line,\nkilled after $max=4 s', 18); mark('C', 1126, C - 34); dot(4, 966, C - 34)
gate('sa2', 1430, C + 60, 'still the same?', '1. no new stroke since\n2. no ink moved or erased\n3. the pen is up', 18); arrow('in', 'sa2')
shape('wo', 'service', 1690, C, 'words in, ink out,\none step to undo', width=300, height=100); arrow('sa2', 'wo')
text(0, C + 300, 'A "no" at any place leaves the ink where it is. A new stroke while the Mac reads: the answer is thrown away, and all of it is asked again.', 18)
yc = choice('C', 2260, C - 20, 'Who reads my handwriting?', 'a private part of macOS, in a program of its own', 'it reads strokes, in their order, not a picture. Nothing leaves the Mac', 'an update of macOS can take it away. English only, and not without the Mac', ['Vision, which Apple does document: it sees a picture, and got more words wrong', 'a small model in the page: 63 MB, and it made up words', 'a model in the cloud: not tried, my notes would leave the Mac'], 'Apple removes it, or I want it with no Mac')

# 4. door
Y = max(C + 340, yc) + 60
head(Y, '4. The door', 'The server has two ports. One is for this Mac. The other one is all that the internet can reach.')
D = Y + 170
shape('ne', 'internet', 20, D - 10, 'the internet'); shape('tu', 'cloud', 300, D - 20, 'tunnel'); arrow('ne', 'tu')
gate('g1', 660, D + 50, 'port 3102', '1. the right host name\n2. a change comes from\n   my own page\n3. a session that is live\nelse 421, 403, 401', 18); arrow('tu', 'g1')
shape('sv', 'service', 960, D - 10, 'the server', width=260, height=110); arrow('g1', 'sv'); mark('D', 1190, D - 34)
gate('g2', 1450, D + 50, 'port 3100', 'only from this Mac,\nand not from a web\npage of somebody else.\nNo sign-in', 18); shape('dr', 'terminal', 1680, D - 10, 'draw, agents'); arrow('dr', 'g2'); arrow('g2', 'sv')
t4 = table(0, D + 250, [430, 1300], [
 ('A new device', '"draw invite" on the Mac gives a code: one use, $valid=10 min. The device makes a passkey with it'),
 ('Later', 'Face ID, then a session. It ends after 365 days with no use. The Mac keeps only a hash of it'),
 ('The iPad is lost', '"draw devices rm --all" ends each session and each passkey. The pages on it stay on it'),
 ('Somebody guesses codes', '20 tries a minute from one address, then 429. A code has 11 letters')], ('when', 'then'))
yd = choice('D', 2260, D - 20, 'Who may come in from outside?', 'who has a passkey, checked by our own server', 'no page of somebody else to sign in on. An ended session does not stop the pen', 'our own code to keep right. A stolen, open iPad is in until I remove it', ['Tailscale: a VPN that must stay on', 'the sign-in of Cloudflare: it was so until Dec 22. A month at most, and the app came up blank'], 'a second person needs in')

Y = max(t4, yd) + 60
head(Y, '5. Patterns')
P = [('Write aside, then rename', 'A reader finds the old file or the new one, never half.', 'commitCanvasMutation, src/core/canvas-persistence.ts'),
 ('Wait for quiet', 'Each edit starts the clock again. A second clock stops it\nfrom waiting for ever.', 'src/server/history.ts'),
 ('Undo by a new edit', 'The past is not changed. What was is written again, on top.', 'restore, src/server/history.ts'),
 ('A wall around the weak part', 'What can crash runs in its own process. We lose one answer.', 'src/server/handwriting.ts')]
Y = patterns(Y + 80, P) + 20
head(Y, '6. Edge case breakdown')
edges(Y + 80, [
 ('Why flush the .tmp file before the rename? The rename is what counts.',
  'The disk may do the rename first and the bytes later. When the power goes in between, the name points at an empty file. The flush makes sure that the bytes are there before the name is.'),
 ('Ten agents draw at once. What gets slow first?',
  'All of them wait for one process. A save of 11 ms is about 90 a second, so saves are fine. Pictures of large pages are not: up to 0.4 s each, and nothing else runs. The fix is to make the whole picture in the second process.'),
 ('I restore a page while the iPad is away with edits on it. What is on the page then?',
  'The old page, and my edits where they have a higher version. The restore adds only 1 to each version, so one drag offline is enough and mine wins. New shapes I drew offline are there too. So is a shape that the restore took away, if my version of it is higher.'),
 ('The reader takes 4 s, and I write on. Which words do I get?',
  'None from the first answer: it is thrown away. When I rest for 0.9 s, all of the ink is asked again, old and new together. But a rest of 0.9 s in the middle of a word does split it: "hel lo".'),
 ('I draw a box at 10:00. An agent clears the page at 10:01. Can I get the box back from the versions?',
  'No. A version is made after 3 min with no edit, so the first one is from 10:04, and the box is not in it. A change by an agent over my shape goes to conflicts.jsonl, but a delete does not. The list of deletes keeps only the id and the stamp, not the drawing. While the page is still open in the app I drew it with, undo and then redo bring it back. After that, it is gone.\nFix: Before an agent deletes, clears or replaces shapes that a device wrote last, put them in conflicts.jsonl, as an edit does.'),
 ('In Finder I rename the folder of a page that is open on the iPad. Does the next stroke get saved?',
  'No, each save of that page fails with a 500. The server finds the page by its id, and the list shows the new name. But the open page in memory still writes to the old folder, and that is gone. The app says "Not saved to the Mac", and the strokes wait on the iPad. A restart of the server cures it. A rename in the app has no such problem: it changes the path of the open page too.\nFix: In storeOf, compare the folder of the open page with the folder in the tree, and move it along when they differ.'),
 ('My 91 pages become 910. An agent adds one box to a small page. What gets slower?',
  'The search for the page, not the save. Each request that names a page walks through all folders and reads the small file page.json of every page. Nothing of it is kept in memory. On a test machine with empty pages, one box took 7 ms with 91 pages, 22 ms with 910 and 211 ms with 9,100. All requests wait for each other, so my pen waits too. The size of a page counts for its save, the number of pages counts for everything.\nFix: Keep the tree in memory, and read it again when a page action or a change in the folder says so.'),
 ('I install devboard on a new Mac with no backup and draw for a week. Which versions do I have?',
  'None. Versions need a git repo in the folder of the pages, and nothing in the install makes one. The server sees that there is none, and does nothing, with no line in its log. The list of versions is empty and says "A version is kept a few minutes after you stop drawing.", which is not true here. The push each hour has no repo to send either. Only the clone of a backup brings the repo along.\nFix: Make the repo at the first start, or say on the list and in the log that no versions are kept.'),
 ('I write a word with the Pencil and turn the page before 0.9 s are over. Does it become text?',
  'Not by itself. The timer runs out on the other page, finds none of that ink there, and asks the Mac nothing. When I come back, the word is still ink. The app remembers the strokes, and my next stroke there makes it read old and new ink together. But that memory is only in the open app. If the iPad closes the app in between, the word stays ink for good. No stroke is lost in either case.')])
done()
