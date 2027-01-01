#!/usr/bin/env python3
# Devboard page "Architecture/Devboard/Two writers, no network": how two edits of a shape settle, how a device catches up, how a page action runs once
# redraw: ~/.agents/skills/excalidraw-skill/scripts/redraw.sh designs/book/two_writers.py "Architecture/Devboard/Two writers, no network"
import sys
from pathlib import Path
sys.path.insert(0, str(Path.home() / '.agents/skills/excalidraw-skill/scripts'))
from board import arrow, box, choice, done, dot, edges, entity, gate, head, mark, patterns, shape, table, text, top

here = 'Architecture/Devboard/Two writers, no network'
top(here, 'devboard: two writers, no network', '$name=5 is a number you can change in the code, with its value now. A black dot is a pattern, listed at the end.')

# 1. one shape
Y = 150
head(Y, '1. One shape, changed on two sides', 'I draw on the iPad while an agent draws on the Mac. No side can ask the other first, so a rule decides. No clock is in it.')
A = Y + 150
entity('el', -8, A - 20, 'Shape', 'id        r12', 'version   7, +1 at each small step', 'nonce     random, new at each step', 'deleted   yes: the Mac drops it', 'and where, how large, what color', width=470)
text(0, A + 185, 'version and nonce together\nare its stamp: 7:4401.\nTwo sides with the same\nstamp have the same shape.', 18)
r1, b1 = box('pu', 540, A - 20, 'push, on the iPad', 'acked = the stamp the Mac confirmed,\n        for each shape\n\n$wait=1.2 s after the last change:\n    sent = shapes with a stamp not in acked\n    first the images the Mac does not have\n    then sent, in parts of $part=5 MB, and\n      for each: seen, the stamps I know of\nthe answer:\n    applied    write its stamp in acked\n    rejected   take the shape of the Mac', width=520); arrow('el', 'pu')
r2, b2 = box('me', 1220, A - 20, 'merge, on the Mac', 'for each shape that came:\n    the same stamp as mine?      applied\n    I do not have it?            take it. Or it was\n      deleted here, no newer?    say: deleted\n    a higher version?            take it\n    the same version,\n      and a lower nonce?         take it\n    else:                        send mine back\none edit beat another that it had not seen?\n    both go to conflicts.jsonl\nnothing taken?  no write\nelse one write, then tell each open page', width=560); arrow('pu', 'me', both=True); dot(1, r2 - 30, A - 44); mark('A', 1196, A - 44)
t1 = table(0, max(b1, b2) + 50, [620, 1200], [
 ('I move a box, an agent colors it', 'One of the two edits is gone from the page: a shape is one value.\nBoth are in conflicts.jsonl, whoever won'),
 ('I color it once, an agent changed it twice', 'The one of the agent. But a drag is many steps, so a drag of mine beats ten edits of an agent'),
 ('An agent deletes it, or clears the page', 'I changed it and did not send it yet? It goes up. A higher version than the\ndeleted one: the shape is back. Else it stays away, and mine is in conflicts.jsonl'),
 ('The answer to a push is lost', 'The iPad sends it again. Same stamps, so nothing is written'),
 ('It is lost, and an agent deletes the shape', 'The same push comes again, and the shape stays away. The Mac knows\nfor 90 days what was deleted, with its stamp'),
 ('Both change the same text', 'One text wins as a whole. Words are not mixed'),
 ('The clock of the iPad is wrong', 'It does not matter')], ('what happens', 'what I see'))
ya = choice('A', 2260, A - 20, 'Two edits of one shape. Who wins?', 'the higher version, then the lower nonce. It is the rule of Excalidraw', 'no clock, no log. The files stay plain JSON that agents read', 'more steps beat later ones. The other edit is only in a file', ['Yjs or Automerge: they merge words in a text. Each agent would have to write through them, and a shape is still one value', 'the last one to save the page: an old tab wipes out the day'], 'two people write in one text at the same time')
text(2320, ya + 30, 'There is no conflicts.jsonl yet. But until\nDec 31 an edit that lost to mine was in\nno file, so nobody knows if some clashed.', 18)

# 2. catch up
Y = max(t1, ya + 100) + 60
head(Y, '2. The iPad was away for a week', 'The order matters: a page must be on the Mac before its shapes come.')
B = Y + 170
S = ['The app opens\nfrom its copy', 'Page actions go up,\nin their order', 'The page on screen:\npull, merge, push', 'Other pages I changed:\npush', 'All pages with another\nrev: pull, 4 at a time']
for i, t in enumerate(S):
    shape(f's{i}', 'service', i * 455, B, t, width=370, height=100)
    if i: arrow(f's{i - 1}', f's{i}')
mark('B', 890, B - 24)
C = B + 180
r3, b3 = box('pl', 0, C, 'pull(page, have)', 'have = the stamp of each shape I hold,\n       if the Mac confirmed it\n\nthe Mac gives back:\n    the id of every shape it has\n    only the shapes with another stamp\n    rev, the time of its file\n\nan id is missing: it was deleted there,\n  so it goes here too\n  unless I changed it and did not send it\nchanged on both sides: the rule of part 1', width=520); dot(2, r3 - 30, C - 24)
text(640, C, 'What can go wrong', 24)
t2 = table(640, C + 44, [430, 1080], [
 ('The Mac does not answer', 'The pen goes on. It asks again after 0.5 s, then twice as long, up to $max=15 s'),
 ('A push finds a full disk', 'It goes again after 3 s, doubling to 30 s. The app says "Not saved to the Mac"'),
 ('The Mac refuses one page', 'That page waits $again=10 s. The others do not wait for it'),
 ('One download fails', 'The sync stops, and runs again after $again=10 s. What came is kept'),
 ('The page was deleted', 'My push brings it back out of the trash. Its notebook too, if that was deleted'),
 ('The app is closed by the iPad', 'All but the last 0.4 s is in the copy. Hiding the app saves at once'),
 ('The iPad has no room', 'The app says that new edits are not kept'),
 ('The Mac comes back from its backup', 'It has another id. So the iPad drops nothing, sends all that it holds, makes\nthe pages that the Mac lacks, and only then keeps the new id'),
 ('Signed out', 'I draw on. A card asks me to sign in')], ('when', 'then')); dot(6, 2094, C - 14); dot(7, 2148, C - 14); mark('C', 2202, C - 14)
text(640, t2 + 24, 'Holes that these pages found, closed on Dec 31: one page that the Mac refused stopped the sync of all the\nothers. An agent that cleared a page took the edit I had not sent. A page I left while it was loading did not\ngo up by itself. A page in a deleted notebook could not come back. An edit that lost to mine was in no file.\nA Mac that came back from its backup made the iPad delete the last hour of work, the only copy there was.', 18)
yb = choice('B', 2260, B - 10, 'How does a device catch up?', 'it says what it holds, the Mac sends the difference', 'no log to keep or to cut. It works after a year', 'each pull names every shape: 30 KB for 700 of them', ['a log of changes and a place in it: somebody must cut the log, and an old device falls off its end', 'send the whole page: 4.7 MB for one new dot'], 'a page has more than 10,000 shapes', True)
yd = choice('C', 2260, yb + 40, 'A shape is on the iPad and not on the Mac. Was it deleted, or did the Mac forget?', 'the Mac has an id, outside of its backup. A new id: it forgot', 'one word in each answer, and I need to do nothing', 'a page deleted in the last hour before the crash comes back', ['I keep the iPad offline after a crash: it was so until Dec 31. One forgotten switch, and the work is gone', 'a list of all deletes, for ever: then nothing is a guess, and the list only grows'], 'two Macs serve the same pages')

# 3. page actions
Y = max(b3, t2 + 130, yd) + 60
head(Y, '3. I move a page while the Mac sleeps', 'A folder cannot merge as shapes do. So the actions wait in a list, and each one has an id.')
D = Y + 150
r4, b4 = box('ac', 0, D - 20, 'act, on the iPad', 'op = a new random id\ndo it in the list of pages here, at once\nput it at the end of the outbox\nwrite the outbox to the disk here\n\nthen, when the Mac answers:\n    send them in order, 200 at a time\n    done, or refused: out of the outbox\n    show why it was refused', width=500); dot(3, r4 - 30, D - 44); mark('D', -24, D - 44)
gate('hb', 640, D + 60, 'a delete?', 'it, and all after it,\nwait for the edits of\nits pages. So the\ntrash has them too', 18); arrow('ac', 'hb')
r5, b5 = box('ao', 860, D - 20, 'run(list), on the Mac', 'fresh = those not in ops.jsonl\nwrite fresh to begun.json\nfor each, in order:\n    do it on the folders\n    add its id to ops.jsonl\nflush, delete begun.json\n\nat each start:\n    is there a begun.json?  run it', width=480); arrow('hb', 'ao'); dot(4, r5 - 30, D - 44); dot(5, r5 + 14, D + 200)
text(1420, D - 20, 'The Mac is killed', 24)
t3 = table(1420, D + 24, [330, 460], [
 ('before begun.json', 'nothing ran. The iPad\nsends the list again'),
 ('between two of them', 'the next start does the rest'),
 ('in the middle of a line', 'the line is skipped, and\nthe action runs again. It\nwas the last: no harm'),
 ('before the answer', 'it comes again. What ran\nis known, and skipped')], ('when', 'then'))
text(860, b5 + 24, 'A test kills the server 244 times, before each step on the disk,\nand looks: all of the list or none of it.', 18)
yc = choice('D', 2260, D - 20, 'I move a page, and there is no Mac', 'do it here, and keep the action in a list', 'nothing waits for a network. The ids of new pages are made here, so I can draw in them at once', 'the Mac may still refuse. Then it jumps back, and the app says why', ['only with the Mac: it was so until Dec 22', 'merge the whole tree by a rule, as the shapes: hard to say who wins when two folders go into each other'], 'two people sort the same notebooks')

Y = max(b5 + 100, t3, yc, D + 300) + 60
head(Y, '4. Patterns')
P = [('Last writer wins, for each shape', 'Here "last" means the most steps, not the latest time.\nA random number settles a tie.', 'push, src/server/elements.ts'),
 ('Difference by stamps', 'Say what you hold, get the rest. As rsync does with files.', 'src/server/scene.ts'),
 ('Outbox', 'What must be sent is on the disk before it is sent.', 'outbox, frontend/src/pages.ts'),
 ('Write down first what you begin', 'A list on the disk, before the first step. A crash finds it.', 'begun.json, src/server/tree.ts'),
 ('An id for each action', 'The same action twice runs once. The last 5,000 ids are kept.', 'ops.jsonl, src/server/tree.ts'),
 ('An id for the store', 'The same name, but not the same memory. A new id says so, and\nall that was "confirmed" is not.', 'store-id, frontend/src/macStore.ts'),
 ('Remember the delete', '"I do not have it" can mean two things. A small line for each\ndelete says which. It is called a tombstone.', 'deleted.jsonl, src/server/deleted.ts')]
Y = patterns(Y + 80, P) + 20
head(Y, '5. Edge case breakdown')
edges(Y + 80, [
 ('I color a shape once at 10:00. An agent changed it twice at 9:00. Whose edit stays? Is that right?',
  'The agent\'s, with two steps. The rule counts steps, it does not know the time. Had I dragged it, mine: a drag is many steps. The other one is in conflicts.jsonl. It is not "right", but every device comes to the same answer with no clock, and that is what the rule is for.'),
 ('The iPad was away for a year. What does it cost to catch up?',
  'One question for each page that changed, with a stamp for each shape. Then only the shapes that differ. Nothing gets longer with time, since there is no log to replay.'),
 ('I delete a page, and another device draws on it with no network. What is left?',
  'The page, with the new drawing. The push finds it in the trash and brings it back, with its notebook if that was deleted. Work is worth more than a delete.'),
 ('Why does a page action need an id, when a shape does not?',
  'A shape carries its state: to take the same state twice changes nothing. An action is a step. I move a page to A, then to B. If the first one comes again, the page is back in A. So the step needs an id, and the Mac a memory of ids.'),
 ('The Mac dies at 10:00, and comes back from its backup of 9:00. The iPad has all of it. What must it not believe?',
  '"It is not on the Mac, so it was deleted", and "it is confirmed, so it is safe there". Both were true until 9:00. The Mac says another id, so the iPad knows that it talks to a Mac with less memory. It counts nothing as confirmed, sends all it has, and the higher version of each shape wins. It keeps the new id at the end, so a round that is cut off starts again. The price: a page I deleted at 9:30 is back.'),
 ('I delete a notebook on the iPad with no network. Meanwhile an agent adds a page to it. Is the new page safe?',
  'No, it goes to the trash too, and I never saw it. The action in the outbox says only "delete this notebook", not which pages I saw in it. Days later the Mac moves the whole folder away, with all that is in it by then. The app first sends my own unsent edits, but it cannot know of a page that came later. "Undo" or the trash brings the notebook back with both pages. Nothing tells me to look there.\nFix: Send the ids of the pages the device knew with a delete, and refuse it or keep the notebook when it holds others.'),
 ('I paste a photo on the iPad. The app is killed after it saves the shapes and before it saves the photo. What now?',
  'All edits of that page are stuck on the iPad. The shape of the photo is in the copy, but its image is not. The Mac refuses a shape with no image, and it takes a push whole or not at all. So the boxes I drew next to it wait too. The app says "Not saved to the Mac" and asks again, at most every 30 s, for ever. The way out is to delete the photo.\nFix: When the device lacks the image, hold back that one shape, send the others, and say which photo is lost.'),
 ('My push beats an edit of an agent. The Mac dies after the save and before it writes conflicts.jsonl. Who has that edit?',
  'Nobody, unless a version in git has it. The page is saved first, and the lost edit is written down after that. The iPad got no answer, so it sends the push again. Now both stamps are the same, and the Mac sees no clash. The other way round is safe: when my edit loses, nothing was saved, so the second push loses again and is written down. The gap is very short, but it breaks the promise that both are kept.\nFix: Write the clash to conflicts.jsonl before the page is saved; a line too many does no harm.'),
 ('An agent moves a box, and the arrow to it follows. On the iPad, offline, I had colored that arrow twice. What do I see?',
  'The box at its new place, and a red arrow that ends where the box was. A move of a box changes two shapes: the box, and the arrow with 1 more step. My two steps on the arrow win, and they bring its old points along. The merge looks at each shape alone. It does not know that the two belong together, and nobody draws the arrow again after it. The next move of the box puts it right.\nFix: After a push, route the arrows again that are tied to a shape and do not end at it.'),
 ('An agent adds a box. The Mac saves it, but the answer is lost, so the agent adds it again. One box or two?',
  'Two, one exactly on top of the other, if the agent gave no id. The Mac then makes a new id for each request, so it cannot see that they are the same. With an id of its own, "box1", the second request is an edit of the first box: one box, version 2. The iPad makes each id before it sends, so it is safe. For an agent it is only a habit: the server does not ask for an id.\nFix: Let the draw command make the ids before it sends, so that the same command sent again is the same shape.'),
 ('I install a new build on the Mac. The iPad still has the old app open. Can the two still merge?',
  'Yes, the rule is the same, but the old app may say less. One from before Dec 31 does not send "seen", the stamps it knows of. The Mac takes its push, and cannot tell if it beat an edit that I never saw. So that edit is not put in conflicts.jsonl. The iPad looks for a new build each hour. It changes to it at a start, or when I come back after 10 min away, and never while I draw.')])
done()
