#!/usr/bin/env python3
# Devboard page "Architecture/Devboard/Tables": states, numbers, addresses, code, failures, choices, weak spots, answers. Look things up here
# redraw: ~/.agents/skills/excalidraw-skill/scripts/redraw.sh designs/book/tables.py "Architecture/Devboard/Tables"
import sys
from pathlib import Path
sys.path.insert(0, str(Path.home() / '.agents/skills/excalidraw-skill/scripts'))
from board import answers, choices, done, head, table, top

here = 'Architecture/Devboard/Tables'
top(here, 'devboard: tables', 'To look things up. The pictures are on the other pages.')

Y = 150
head(Y, 'States')
a = table(0, Y + 70, [330, 250, 640], [
 ('a shape: confirmed', 'waiting', 'any edit on this device. The version goes up'),
 ('waiting', 'confirmed', 'the Mac lists it in "applied"'),
 ('waiting', 'replaced', 'the Mac has a higher version. Both are kept in a file'),
 ('confirmed', 'waiting', 'the Mac has another id: it came back from its backup'),
 ('confirmed', 'gone', 'the Mac does not have it. A waiting one goes up first'),
 ('a page: live', 'in the trash', 'a delete'),
 ('in the trash', 'live', 'Undo, or a push from a device that drew on it.\nAlso when its whole notebook was deleted')], ('from', 'to', 'when'))
b = table(1340, Y + 70, [360, 250, 670], [
 ('the page on screen: loading', 'ready', 'pulled and merged. Now a push may go'),
 ('loading', 'failed', 'the Mac said no. It asks again after 5 s'),
 ('ready', 'loading', 'I turn the page, or the line is gone'),
 ('a page on the Mac: open', 'closed', '24 are open, no screen shows it, and 10 min with no use'),
 ('open', 'fenced', 'the disk failed after the rename. Until a restart'),
 ('a page action: waits', 'done', 'it ran, or it was refused with a reason')], ('from', 'to', 'when'))

Y = max(a, b) + 60
head(Y, 'Numbers', 'All are in the code. The time before a version can also be set from outside: DEVBOARD_HISTORY_QUIET_MS.')
a = table(0, Y + 100, [430, 270, 520], [
 ('an edit, to the copy here', '0.4 s', 'After the pen lifts, or the app hides'),
 ('an edit, to the Mac', '1.2 s', 'After the last change'),
 ('a push, the disk of the Mac is full', '3 to 30 s', 'Doubles each time'),
 ('a page that the Mac refuses', '10 s', 'Then again. The page on screen: 5 s'),
 ('a sync that stopped half way', '10 s', 'Then the whole run again. What came is kept'),
 ('connect again', '0.5 to 15 s', 'Doubles. At once when the network is back'),
 ('one request', '10 s', 'And 1 s more for each 100 KB that goes up'),
 ('pages, images, small pictures', '4, 6, 8', 'At the same time, in a sync'),
 ('pages in memory', '12', 'On the iPad. A turn is then instant')], ('what', 'now', ''))
b = table(1340, Y + 100, [430, 330, 540], [
 ('one request, at most', '10 MB', 'Else 413. A push: parts of 5 MB. A video: 1 GB'),
 ('a slow save', '250 ms', 'A line in the log'),
 ('a version', '3 min, 20 min', 'Quiet, or steady work'),
 ('notebooks in notebooks', '4 deep', 'And a page in the last one'),
 ('a page name', '48 letters', 'What a folder can be called'),
 ('page actions it remembers', '5,000', 'The last lines of ops.jsonl'),
 ('deleted shapes it remembers', '90 days', 'One line for each, in deleted.jsonl'),
 ('notes it keeps', '200', 'For a session that was not listening')], ('what', 'now', ''))

Y = max(a, b) + 60
head(Y, 'Addresses, and code')
a = table(0, Y + 70, [530, 690], [
 ('POST /api/elements/push', 'Shapes a device changed. Only a canvas may call it'),
 ('POST /api/projects/scene', 'What is different on a page'),
 ('POST /api/tree/ops', 'A list of page actions'),
 ('POST /api/elements, /batch', 'An agent draws. PUT and DELETE change one'),
 ('POST /api/export/image', 'A picture of a page, made with no browser'),
 ('POST /api/history/restore', 'A version comes back'),
 ('POST /api/notify, GET /api/events', 'A note goes in, a session has it'),
 ('POST /api/handwriting', 'Strokes in, words out'),
 ('the socket: /?scene=pull&page=', 'What changes on one page, as it happens')], ('address', 'what it does'))
b = table(1340, Y + 70, [430, 850], [
 ('app/src/server.ts', 'Start, both ports, which page a request is about'),
 ('app/src/server/elements.ts', 'The merge, and all that an agent may do to a shape'),
 ('app/src/server/tree.ts, boards.ts', 'Page actions. Folders, ids, open pages'),
 ('app/src/server/history.ts', 'Versions and restore'),
 ('app/src/server/deleted.ts', 'What was deleted, with its stamp'),
 ('app/src/server/door.ts', 'Both ports, passkeys, sessions'),
 ('app/src/core/canvas-persistence.ts', 'One save. The lock'),
 ('app/frontend/src/useScene.ts', 'The page on screen, and its sync'),
 ('app/frontend/src/device.ts', 'All other pages, and their sync'),
 ('app/frontend/src/macStore.ts', 'Is it still the same Mac?'),
 ('bin/draw, agent.mjs', 'The command of the agents. What launchd runs on the Mac:\nthe server, the tunnel, a push each hour, a commit at 3:30')], ('file', 'what it holds'))

Y = max(a, b) + 60
head(Y, 'When something fails')
a = table(0, Y + 70, [430, 780], [
 ('The Mac sleeps', 'I draw on. No agents, no handwriting, no old versions'),
 ('The server stops', 'launchd starts it again. The iPad connects, and pulls'),
 ('The file of one page is broken', 'That page says 500, the others work. The commit at 3:30\nleaves it out: git keeps its last good version. The log says so'),
 ('The disk of the Mac is full', 'No save, no yes. The edits wait on the iPad')], ('what', 'then'))
b = table(1340, Y + 70, [430, 850], [
 ('The Mac is gone', 'Clone the pages from GitHub. The iPad sends the last hour,\nwhich the backup lacks. A test reads each page back'),
 ('The iPad is gone', 'What was not sent yet is gone. A new one pulls every page'),
 ('A picture crashes', 'The step to PNG is a process of its own. One error'),
 ('A bad build', 'git revert, npm run build, ./install.sh')], ('what', 'then'))

Y = max(a, b) + 60
head(Y, 'More choices')
a = choices(Y + 70, [
 ('How does a note reach an agent?', 'the session listens to a stream, and the Mac keeps the last 200', 'a session that was away gets what it missed. Nobody asks in a loop', 'a session that never listens never gets it', 'the plugin enters it as a prompt, as peers does: it starts a turn', 'a note must wake a session'),
 ('How is a page shown to an agent?', 'the exporter of Excalidraw runs in the server, and a second process makes the PNG', 'it works with no browser open, and looks like the page', 'the first half holds up the server: 30 ms, or 0.4 s for the largest page', 'ask an open tab: slow, and there may be none', 'pictures hold up my pen'),
 ('Where are the videos?', 'one file for each, named by the hash of what is in it. The page has a link', 'the same video is stored once. A page opens without it', 'nothing deletes a video that no page uses. 43 so far, 16 MB', ['inside the page: each open loads all of it', 'YouTube or S3: they leave the Mac'], 'the pages and videos come near 1 GB in git', True),
 ('Lists, bold words, links', 'plain letters in the text. Bold and links are places in it', 'the merge and the search needed no change', 'another program shows the words without the look', 'a real text editor inside a shape: a second kind of text for all parts', 'I want headings or tables in a text'),
 ('A chapter of a notebook', 'a notebook in a notebook', 'one kind of folder, and an agent sees the place in the name', 'a loose page cannot stand between two chapters', ['a third kind of thing: each action needs it too', 'marks on pages: a move breaks them'], 'I miss loose pages between chapters'),
 ('My rough work, and agents', 'a frame called "Scratch". The server leaves out what is in it', 'I decide on the canvas, with a name', 'it stops an honest agent only. The file is on the same Mac', 'a page that agents cannot read: too large for one rough corner', 'something in it must stay secret')])

Y = a
head(Y, 'Weak today', 'What I would work on next.')
a = table(0, Y + 100, [650, 1500], [
 ('A backup that fails is quiet', 'It is a line in a log. A git that was killed can leave its lock file, and then no page gets a version.\nThe list of sessions on the iPad could say "no backup since Monday"'),
 ('A shape is one value', 'I move it, an agent colors it: one is lost from the page, though both fit. A version for each field would keep both'),
 ('conflicts.jsonl has no reader', 'The lost edit is safe, but nobody tells me that there is one'),
 ('A restore on the same Mac', 'Its id is still there, so the iPad takes the old pages for the new ones. I must delete the file store-id first.\nREADME says so, but a rule that a person must know is a weak one'),
 ('A page action that meets a full disk', 'No room for the list: all of it waits. Room for the list but not for the step: dropped, with a message'),
 ('Two tabs of one browser share one outbox', 'The last one to write wins, so an action of the other is gone if that tab is killed before it is sent.\nI read this in the code, and did not test it'),
 ('One process does all', 'Ten agents that draw and look at large pages hold each other up, and my pen\'s saves too')], ('what', 'why it matters'))

answers(a + 60,
 ('Two writers, no network', [
  ('One edit at 10:00, two at 9:00', 'The agent\'s, with two steps. The rule counts steps, it does not know the time. Had I dragged it, mine: a drag is many steps. The other one is in conflicts.jsonl. It is not "right", but every device comes to the same answer with no clock, and that is what the rule is for.'),
  ('Away for a year', 'One question for each page that changed, with a stamp for each shape. Then only the shapes that differ. Nothing gets longer with time, since there is no log to replay.'),
  ('Deleted, and drawn on', 'The page, with the new drawing. The push finds it in the trash and brings it back, with its notebook if that was deleted. Work is worth more than a delete.'),
  ('Why an id for an action', 'A shape carries its state: to take the same state twice changes nothing. An action is a step. I move a page to A, then to B. If the first one comes again, the page is back in A. So the step needs an id, and the Mac a memory of ids.'),
  ('Back from the backup', '"It is not on the Mac, so it was deleted", and "it is confirmed, so it is safe there". Both were true until 9:00. The Mac says another id, so the iPad knows that it talks to a Mac with less memory. It counts nothing as confirmed, sends all it has, and the higher version of each shape wins. It keeps the new id at the end, so a round that is cut off starts again. The price: a page I deleted at 9:30 is back.')]),
 ('Saves, versions, ink, door', [
  ('Flush before the rename', 'The disk may do the rename first and the bytes later. When the power goes in between, the name points at an empty file. The flush makes sure that the bytes are there before the name is.'),
  ('Ten agents at once', 'All of them wait for one process. A save of 11 ms is about 90 a second, so saves are fine. Pictures of large pages are not: up to 0.4 s each, and nothing else runs. The fix is to make the whole picture in the second process.'),
  ('A restore, and an iPad with edits', 'The old page, and my edits where they have a higher version. The restore adds only 1 to each version, so one drag offline is enough and mine wins. New shapes I drew offline are there too. So is a shape that the restore took away, if my version of it is higher.'),
  ('I write on while it reads', 'None from the first answer: it is thrown away. When I rest for 0.9 s, all of the ink is asked again, old and new together. So a word is never read in two halves.')]))
done()
