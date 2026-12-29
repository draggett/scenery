# Chess: how it is designed, and why

A game of chess in the castle's alehouse, by today's rules or by those of 1283, against another visitor or a monk. It is the largest activity here, and the first that needed more than the scripting language gives: long rules, two people who must not both win a race, and hands that pick up small things exactly. If you plan a game with rules, read this first; for anything smaller, `activity-guide.md` is enough.

The code is in `js/activities/chess/`. Comments there and in the server point to the sections below by number.

## 1. What visitors do

- Tap a stool, or **Play white / Play black** on the board's card, and you sit down there. One person may play both sides. Others stand by and watch.
- Tap any piece, on any turn, to see where it could go: gold for white's, blue for black's. On your own turn, tap one of the squares, or the piece to take. Your figure reaches out, lifts the piece and sets it down.
- A move that isn't allowed is refused with the reason in words. Few people know the medieval rules by heart, so this matters more than it would today.
- The card says how the game stands and offers a draw, resignation, a new game, the other rules (before the first move).
- Someone who arrives in the middle of a game finds the pieces where they are.

## 2. The rules, and the medieval ones

European chess kept the slow pieces of the Arabic game until about 1475, when today's queen and bishop appeared in Spain. "Medieval rules" are therefore a family. Ours are those of **Alfonso X of Castile's *Libro de los juegos* (1283)**, with the points on which places differed left as options.

| | today | Alfonso | options |
| --- | --- | --- | --- |
| queen, then the **fers** | any line, any distance | one square aslant; on its first move it may leap to the third square, but not to take | the leap: on / off |
| bishop, then the **aufin** | any distance aslant | leaps exactly two squares aslant, over anything | |
| king | one square; castling | one square, no castling | a first leap (later Spanish custom): off / on |
| pawn | one or two at first | one square | a double step until the first capture: off / on |
| promotion | any piece | to a fers, and only once one's own is lost; until then the pawn waits, stuck | |
| stalemate | a draw | he doesn't say | draw / win / loss |
| a bare king | no win | he doesn't say | loses, unless it can bare the other at once / no win |

**Check summaries against a source.** Our first table came from general articles and had the king's leap as Alfonso's. H. J. R. Murray's *A History of Chess* (1913, out of copyright; pp. 452–492) showed that it is two centuries younger, and that promotion depends on the lost fers. What a source doesn't say is written on the table's scroll as "the custom at this table", not as history.

## 3. How the package is split

| file | holds | why apart |
| --- | --- | --- |
| `chess-rules.js` | both games as pure functions of a state: moves, apply, outcome, `explain` (why not, in words) | can be tested by itself, against published counts |
| `box.js` | the **rules box**: what a script may ask of the rules, and what it may tell them to do | the only way from the script into the JavaScript |
| `chess.act` | who may sit, whose turn it is, what is said | readable by anyone |
| `objects.js` | the table, squares, pieces, seats, card | |
| `players.js`, `js/table-arms.js` | hands, waiting, glances | what is seen, never what is true |
| `engine.js`, `engine-worker.js` | the monk's play | in a thread of its own, so the page stays smooth |
| `pieces.js`, `lewis-mesh.js` | the sets and the scroll | |

**The shared state is only the list of moves and the rules chosen.** Every page replays the list and works out all the rest: where each piece stands, who is in check, whose hand moves. Nothing else is sent, so nothing can disagree, and a latecomer needs nothing special. This is the pattern to copy for any game.

## 4. What the language and the server had to learn

Each of these was made for chess but isn't about chess: any activity may use them.

**4.1 Changes that can't collide.** Two quick players could both move, each page seeing its own move as allowed. So a change carries the server's stamp of the value it was judged on. If that value has changed since, the server refuses, and sends back what is there now; the page puts that back and tells its visitor "Someone else moved first". The server compares stamps and knows nothing of chess. Tested by `py/test_acts.py` with two clients at the same instant.

**4.2 A rules box.** A kind of thing in `objects.js` may have `rules: { asks, verbs }`: questions (`board allows piece to square`, `board.turn`) and commands (`board: move piece to square`) that scripts use as if they were the language's own. They must give the same answer in every page: no clock, no chance, no network. The checker knows their types, and refuses a command where every page would run it.

**4.3 Choosing.** Buttons on a thing's card are events for the script (`when board resigned by visitor`). That made a separate "ask a question" step unnecessary.

**4.4 Sitting.** Tapping a stool sits you down; the things on the table are then within reach, or not, by the body's own measure.

**4.5 Held places.** Some properties belong to a person *while they are here*: a side at the board. The server clears them when that person leaves, so no board stays occupied by someone who has closed their laptop.

## 5. Where it stands, and the sets

At first on the kitchen's long table. That was too deep: the far row lay 73 cm from the table's edge, and no arm reaches that. So it has **a small table of its own**, 1.2 × 0.6 m, the far row 48 cm away, with three-legged stools. Measure what an arm must reach before you place anything.

The castle had no suitable room, so an **alehouse** was built in its west range: a storeroom, a buttery and the taproom, with a hearth, casks, and a chequerboard sign, as English inns had.

Two sets: **abstract** pieces, as most of Europe used before the 13th century, made in code; and **figures** in the manner of the Lewis chessmen: pictures generated front and back, the shapes made from the front pictures by TripoSG, brought down to 1,500 triangles each and painted from both pictures. The scroll with the rules unrolls: the renderer can't bend a mesh, so it is 24 strips that are laid flat one after another.

## 6. Hands

- **Nine opening moves were made in the pose tool**, not eight times sixty-four. A move is played with the recorded one nearest to it, and the hand's path is shifted so that finger and thumb meet on the right squares, as measured on the body that plays it.
- Where the arm is too short, **the back bends and the shoulder comes forward**. Shared out like that, 168 pairs of squares were tried on a woman's body, and all were reached.
- The piece goes with the fingers, upright, and comes to the middle of its square. If nobody sits on the mover's stool, it slides by itself.
- **Seen from your own eyes**, only your arms are drawn, and the view stays nearly still as you lean.
- **The feet stay on the floor.** Leaning turned the hips, and put them 8 cm into it until the legs were put back.

**Between moves** people don't sit like dolls: hands in the lap, then the head on a hand, or the hands clasped; eyes wander over the board, and now and then look up. If your opponent looks at you, you look back. All of it follows from the server's stamp of the last move, so every page shows the same, and nothing is sent. What took longest was small: the knuckles rest against the side of the jaw, not under the chin; the elbow goes down at the table's edge, clear of the pieces; wide sleeves need more room.

**Resigning** tips the king over with one finger, away from the others. It lies there until the next game.

## 7. The monk

If the other side is free, you can ask Brother Anselm: *gently*, or *at his best*. The engine is ours (alpha–beta search with both games' values for the pieces). The strong free engines are under the GPL, which would have bound the rest. At his best he looks about four moves ahead (two of his, two of yours) in a second and a half. Gently, he looks two ahead and chooses among the good ones by chance, but never misses a mate in one.

He thinks in the page of whoever asked him, and his moves go the same way as a player's. He leaves with that visitor. Offered a draw, he takes it if he isn't winning.

## 8. In which order it was made

| stage | what | proved by |
| --- | --- | --- |
| 1 | the rules, with a flat test page (`test.html`) | counting all positions a few moves deep, against published numbers; hand-made positions for each medieval rule |
| 2 | changes that can't collide; the rules box | two clients at once |
| 3 | table, card, seats, leaving, in the castle | a script with two visitors and a latecomer (`chess-package.test.mjs`) |
| 4 | sitting; hands that move the pieces | looking, on eight different figures |
| 5 | the monk | whole games of legal moves; the strong level beats the gentle one |

The order was right: each stage could be used and tested before the next, and the rules never changed once their tests stood.

## 9. Not done

- The hand doesn't carry off the piece it takes. A hand may brush tall pieces on moves unlike the recorded ones.
- An hourglass, and watchers who suggest moves by a faint arrow that all can see. Both were agreed on and wait for someone.
- The monk says nothing, and never resigns.
- A game remembered after everyone has left; a board carried to another world.
- The larger medieval games: Alfonso's own *Grant Acedrex*, and courier chess on twelve files.
