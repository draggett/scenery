# Pose steps: clips from words

Dave, 20 Dec: "To make clips even easier for novices, please critique the suggestion of giving you prompts that you map to
the sequence of poses for a new clip"; then "Build it".

A language model is good at what a description means and poor at joint angles that put a hand 2 cm from a rook. So the
words go through a middle layer: a short list of steps, one a line, which the pose tool carries out with its own reach
(the hand dragged as a person drags it, so the body helps; the elbow swung; the pinch of thumb and finger put on a point
of the scene). The steps can be read and changed, and work without any model: a person can type them.

In the pose tool: open a clip (or make one from the pose to start from), press **steps…**, write the steps, and press
**add these poses**. Each step adds a pose after the last; all of them are one undo. The answer says, line by line, the
pose made, its time, and anything that did not work ("the left hand stops 2 cm short").

## What steps say

L or R (or left, right) is the hand. A place is one of the scene's points, by name: for the chess table a square (a1 …
h8, 3 cm over the board, where the fingers close on a piece), `takenW`, `takenB`; for any scene `the target`. A time at
the end of a line (`0.4 s`) sets how long the step takes; otherwise it comes from how far the hand goes (0.15 s plus the
distance at 0.8 m/s, at least 0.25 s).

| step | what it does |
| --- | --- |
| `look at a1` · `look ahead` | the head on a place, or straight ahead |
| `lift L hand 12 cm` (also `lower`, `bring L hand back 10 cm`, `forward`, `left`, `right`) | the pinch moved by so much |
| `reach L above a1, clear the pieces by 4 cm` | the pinch over the place, higher than the pieces on the way (within 5 cm of it, seen from above) by that much (4 cm if not said); a piece the hand carries (taken by a grasp, not yet released) is allowed for: its depth below the pinch is added, and its own square no longer counts |
| `lower L to a1` · `move L to a1` | the pinch at the place |
| `grasp L` | thumb and finger close as a pinch, the others curled; an event (`grasp`) that takes hold of the piece there |
| `release L` | the hand opens; an event (`release`) that lets go |
| `pinch L` · `open L` · `rest L` | the hand's shape only (rest: a relaxed hand) |
| `back L` | the arm and hand as in the first pose |
| `lean 10` · `turn left 20` | the body, in degrees |
| `wait 0.5 s` | the pose held |

After any step, separated by commas: `elbow high`, `elbow low`, `elbow back`, `elbow out`, `elbow in` (each swings the
elbow 8 cm that way round the line from shoulder to hand, the hand staying), `lean 10`, `turn left 20`.

When a hand goes to a place, the pose is solved from that goal (stage 2, below). Before stage 2 the wrist was fixed as in
Dave's grasp a1 (bent 49° toward the palm); that tilted the pieces, as the wrist is set relative to the forearm.

## Example (grasp a1 from the hands-in-lap pose: 2.15 s, pinch 1.7 cm from the rook)

```
look at a1
lift L hand 12 cm, elbow back
reach L above a1, clear the pieces by 4 cm, elbow high, elbow out, turn left 25, lean 10
lower L to a1
grasp L
rest R
```

and taking the h1 rook to the row for taken pieces:

```
look at h1
reach R above h1, clear the pieces by 4 cm, elbow high
lower R to h1
grasp R
lift R hand 6 cm
reach R above takenW, clear the pieces by 3 cm
lower R to takenW
release R
back R
look ahead
```

## From a description

Dave describes a movement in words here; Claude writes the steps (adding what a description leaves out: the eyes on the
place first, the body helping, the other hand at rest, how it ends), Dave pastes them in and adjusts. Later, if this works
well, a "describe it" box in the pose tool could ask a model through the server (a key held on the server, a cost a request).

## Asking the tool (20 Dec)

Dave: "Can you run the pose tool and ask it questions, so that you don't need to look at screen shots?"; "Build the
question interface". The page puts read-only functions on `window.poseAsk` for a script in it (Claude's, through the
browser pane's JavaScript tool); `poseAsk.help()` lists them. Nothing asked changes the clip. Points are in metres: `at`
in the avatar's frame (x its left, y up, z forward), `world` in the scene's; a time `t` is the clip's (s), or left out
for the figure as it is now.

| question | answer |
| --- | --- |
| `clip()` | name, duration, figure, poses (t, base, hand), events |
| `state(t)` | the sliders' values at t |
| `joints()`, `joint(name, t)` | joint names; a joint's point |
| `hand('L', t)` | wrist, pinch, along (wrist to middle knuckle), palm normal, both in words ("forward 0.94, its right 0.32"), grip, curls |
| `places()`, `place(name)` | the scene's points |
| `pieces()`, `piece(name, t)` | the loose things; a piece's base, height above the board, tilt (°), the hand holding it |
| `nearest('L', t)` | the loose thing nearest the pinch, in cm |

First use, on the a1 → a3 steps above: the rook is set down tilted 59.8° (1.6 cm above the board), and at the grasp the
left palm faces forward rather than to the right or down: what Dave saw, now found without a picture. Next: the checker
(collisions with the table, board, pieces, stool and the body; joint limits; habits such as the palm's), using these.

## The checker (stage 1, 20 Dec)

Dave: "Start on the stage 1 checker". **check** (by steps…) goes through the clip every 1/30 s and lists what it finds,
with marks on a lane under the events (red: something goes through something; orange: a joint past its limit; violet: a
piece taken, carried or set down wrongly; blue: a habit broken). A finding is a run of frames, given at its worst;
clicking one goes there. After any change the marks fade until the clip is checked again. `poseAsk.check(step)` gives
the same list to a script.

- **Going through things:** the upper arm (its outer two thirds), forearm, hand, each finger, thigh and shin, as rounded
  rods, against the table top, its post, the board and each piece (a cylinder a little inside its widest); the arms and
  hands against the body (spine to neck) and the head. More than 5 mm in counts. The fingers may touch the piece within
  3 cm of their pinch (the one being taken or let go); legs are not tried against pieces; the stool is not tried.
- **A carried piece:** its base against the board and table, its sides against the other pieces; tilted more than 20°.
- **Limits:** the wrist bent back more than 60°, forward more than 80°, sideways more than 35°; the elbow more than 150°.
- **At a take:** the fingers open (grip under 0.5), or no piece within 8 cm. **At a let go:** the piece tilted more than
  5°, or more than 1 cm above the board.
- **Habit (Dave's):** within 10 cm of a piece, or carrying one, the left palm faces to its right or down (the right
  palm, to its left or down).

First run: Dave's grasp a1 has one finding (the thumb 1 cm into the rook, 4.97–5.47 s, before the fingers close). The
a1 → a3 steps have 25: the hand 8.6 cm into the body and the upper arm 11 cm, the hand through the table edge and the
board, fingers through the knight and pawns, the palm facing forward, the rook flipping over in the carry (121° at 2.9 s,
its base 3 cm into the board at 2.75 s), set down tilted 60° and let go 1.6 cm up: everything Dave saw.

## Poses solved from goals (stage 2, 20 Dec)

Dave: "Start on stage 2". Each step that moves a hand (reach, lower/put, lift/move by cm, grasp, release) now:

1. reaches as a drag would, so the body leans and twists to help;
2. with the body held, tries the elbow's swing round the line from shoulder to wrist (−90° to 90°, then finer) and,
   for `reach` and `lower` with an empty hand, the hand's turn: heading toward the place (±30°), palm turned in toward
   the body by β and down by the rest, fingers pitched down by α (15°/45°/75° each, then ±10°, ±5°);
3. keeps the candidate that costs least, scoring with the checker's own geometry at that moment. The weights are in `SV`:
   - the pinch's miss: 400 a metre;
   - going through the table, board, pieces, body or head: 300 a metre, and anything within 1 cm of them: 20 a metre;
   - joint limits: 0.12 a degree past the limit;
   - the palm habit: 3 times its shortfall;
   - the elbow moving from where it was: 8 a metre;
   - the swing away from where an elbow goes: 0.2 for (swing/90°)²;
   - the hand's change of turn: 0.15 a radian.

Other rules:

- **A carried piece** keeps the hand turned exactly as when it was taken, so it stays upright. `put L on a3` sets its base
  on the square (2 mm up); off the board it goes on the table (takenW, takenB). The let go is timed for when the fingers
  begin to part, so the piece stays where the closed hand put it.
- **Hand shape:** `reach` and `lower` shape the hand ready on the way (the middle, ring and little fingers curled, thumb
  and finger apart), so closing doesn't sweep the fingers down into the board. `release` parts thumb and finger and lifts
  the hand 1 cm. `grasp` puts the pinch on the grip of the piece nearest it, within 6 cm.
- **Measuring the hand's turn:** the hand's turn as set (orientHand) and as read (handAxes) differed by a constant
  8.5°. This compounded step by step, so each solve measures the offset first and allows for it. Each candidate is also
  scored as it will play back: the upper arm takes a share of the forearm's turn when the pose is replayed.

First runs, from the hands-in-lap pose, with no elbow or lean hints, about 2.7 s for 10 lines:

```
look at a1
reach L above a1
lower L to a1
grasp L
lift L hand 6 cm
reach L above a3
put L on a3
release L
lift L hand 8 cm
back L
```

- Every pose is clean: nothing through anything, no joint past its limit, the palm in or down.
- The rook is carried within 2° of upright and set on a3 tilted 0.2°, 2 mm up. Before stage 2 it was 60° and 1.6 cm up.
- 12 findings are left (25 before), all between poses:
  - the first move from the lap to above a1 goes through the table edge and the board;
  - `back L` sweeps through the board and table;
  - the descent onto a1 brushes the a2 pawn and b1 knight by 0.6 cm.

The same with R, the h1 rook taken to takenW, gives 8 findings, of the same kinds; the rook is set upright on the table.

These are for stage 3: paths checked between poses, with via-points added where the way goes through something (out
of the lap: up and back first; back to the lap: up, then down beside the table).

## The way between poses (stage 3, 20 Dec)

Dave: "Start on stage 3". After each step's pose is made, the way to it from the pose before is checked every 1/30 s as
the clip plays it. Only what the moving arm (or the piece it carries) goes into counts: the table, board, pieces, body
or head. Where it goes through something, a pose is added at the worst moment. The candidates, tried smallest detour
first, are:

- the hand there, raised 3 to 22 cm, or raised and drawn back toward the body;
- points a fifth, half and four fifths of the way along, raised 4, 10 or 18 cm, with or without drawing 8 cm nearer the
  body ("up first", "over", "over, then down").

Each candidate is solved like any other pose, but with fewer tries (the hand turned as it was there, or as the habit has
it). A candidate is skipped if the hand falls short or a joint goes past its limit. The first candidate that clears both
halves is kept; otherwise the one that comes nearest, if it is better than nothing. While choosing, every other frame is
looked at, plus the added pose itself. Each half is then checked again, down to three levels. The time from the step on
is lengthened by the detour at 0.8 m/s (unless the line gave a time).

The way between two poses also depends on the poses around them, since the playback curve is shaped by its neighbours.
So when all the steps are done, the whole clip is gone over once more. Each move is checked with what the hands carry
then (from the clip's own holds), and more poses are added where needed. A grasp now marks its take after the way to it
is fixed, and a release marks its let go before.

A run takes some seconds (13 to 18 s for 10 lines on this Mac), so the box says it is working.

Results, from the hands-in-lap pose, with the same short steps as for stage 2:

| prompt | findings before (stage 2) | now | poses added | time |
| --- | --- | --- | --- | --- |
| a1 → a3 (L), 10 lines, no hints | 12 | **0** | 8 | 17 s |
| h1 → takenW (R) | 8 | 1 (a via 0.5 cm into the table, on the limit) | 5 | 13 s |
| Dave's long prompt, with elbow and lean hints | 6, including the forearm 9.6 cm into the body | 5, the worst the index finger 2.8 cm into the table at the reach | 9 | 18 s |

The hints are applied after the solver, so they can undo what it chose. With the solver and the paths, they are rarely
needed.

Not covered yet: the stool and the legs; scenes other than the chess table (the candles and the horse's bay have no
solids, so only the body is checked there).

## What is done, the habits, and the library's clips as models (stage 4, 21 Dec)

Dave: "Start on stage 4. Do you need further clips first or can they come later?" They can come later: one clip in the
library takes hold of a piece (Dave's grasp a1), and it is used from now; each clip added there that takes hold of a piece
(a right hand, a far square, the table beside the board) is used too, with nothing to change.

**Task verbs.** A line may say what is done instead of how; it is written out as steps, by the habits, and the answer
says what each became (line 1.3 is the third step of line 1), so the steps can be copied and changed:

| line | written out as |
| --- | --- |
| `move the rook from a1 to a3` (or `move a1 to a3`, `take h1 to takenW`) | rest the other hand; look at a1; reach above a1; lower to a1; grasp; lift 6 cm; look at a3; reach above a3; put on a3; release; lift 8 cm; back; look ahead |
| `capture b7 with b2` | the taken piece to the row beside the board for the side that took it, then the other onto its square |
| `pick up a1` · `put it on a3` · `sit back` | the halves of a move, and both arms back |
| … `with the right hand` | that hand, whatever the habits say |

A piece named is checked against the square ("a1 has the white rook, not a knight"). Pieces are known by the square they
start on, but where they are is now followed through the clip: one set down earlier is found, cleared and gone round
where it was put, and a hand can take it up again there.

**Habits** (habits… in the steps bar): lines of words, each with numbers that can be changed, or taken out to drop it.
The checker, the solver and the verbs all go by them; they are kept in the browser ("as it was" brings back these):

```
the left palm faces its right or down near the pieces
the right palm faces its left or down near the pieces
the wrist bends back at most 60°, forward at most 80°, sideways at most 35°
the elbow bends at most 150°
keep 1 cm from the table, the board and the pieces
a carried piece stays within 20° of upright
a piece is set down within 5° of upright, at most 1 cm above the board
clear the pieces by 4 cm
the hand moves at 0.8 m/s
lift a taken piece 6 cm
the hand nearer the piece takes it
look at a piece before the hand goes to it
look ahead when done
the other hand rests
the hand turns as in the library's clips, weight 0.4
```

The palm's habit can name any ways (its right, its left, down, up, forward, back) and a distance ("within 12 cm of the
pieces"); "the right hand takes the pieces" sets one hand for all.

**The library's clips as models.** Before the steps run, the library is read; each clip in it with a chess scene that
takes hold of a piece gives a model: at the take, the body's lean, bend and turn, and, seen from the shoulder toward the
piece, the hand's turn, the elbow's way and where the place is (a right hand's is the left's mirrored). A hand going
empty to a piece then:

- has the body leaned and turned as in the nearest model, as far as the place is like its place (all the way within a few
  cm, none beyond 25 cm; not when the line gives a lean or turn);
- tries the model's turn of the hand first, and the elbow's swing further out (±120° instead of ±90°);
- is scored also by how far it is from the model (the weight in the habit: 0.4 to a radian).

On the a1 → a3 move this now leans 9°, turns 27° and bends 16° at the waist, as Dave's grasp a1 does (before: upright,
which is why Dave's own prompt needed "turn left 25, lean 10"). The hand's own turn stays a little flatter than Dave's
(his fingers rise from the wrist, 49° bent, with the pinch 1.8 cm higher): at the grip point, his turn puts the forearm
2 cm into the table's edge, which the checker's rules weigh more. Arms back at the end bring the body back too, unless
the other hand still carries something.

**Carrying across.** A carried piece stays upright however the hand turns about the vertical, so that turn is now free
while carrying (tried ±15° to ±90°), with the piece's tilt in the score. Before, the hand kept the whole of the turn it
took the piece with, and a piece carried from b7 to the row beside the board took the wrist 116° past what it does.

Results, from the hands-in-lap pose (`poseAsk.check()` after each):

| line | findings | set down | body at the take (lean, turn, waist) | time |
| --- | --- | --- | --- | --- |
| `move the rook from a1 to a3` | 1: the left index finger 1.6 cm into the table on the way back | 0.1° tilt, 3 mm up | 9°, 27° left, 16° | 19 s |
| `move h1 to takenW` | 1: the right wrist 2° past its sideways limit | upright, on the table | 9°, 27° right, 16° | 17 s |
| `capture b7 with b2` | 14 (the worst: the left wrist 21° past its sideways limit) | the black pawn 13° tilted | 2°, 3° right, 19° | 53 s |

The capture is a stress test: b7 is the far side of the board, 35 cm past a1, out of a seated reach without rising. Of
its 18 findings before the last two changes, 6 were the resting right arm going into the body as the body bent; keeping
that hand where it lies on the lap (the arm going with the shoulder) brought those to one of 1.5 cm.

## Rising from the stool, and the hands at rest (21 Dec)

Dave: "Let the figure rise from the stool to reach far pieces"; "I agree that the chess player's rest position is seated
with hands on their lap, palm down, flat on top of their thighs"; "The sitting: breathing clip looks good".

**Rising.** Seated, a figure can now rise part way off its seat (a **Rise from the seat** slider in Body, 0 to 100%, and
`st.rise` in a pose): the hips go up to 20 cm and 8 cm forward, the feet are drawn 12 cm back under the knees and kept
flat, the knees bend to suit, and the seat stays where it is. It is a half-rise, not a stand: at the chess table the
knees are under it, so the hips stay behind its edge and the body leans out over the board from there. Between poses
the rise is blended like any other number, so the figure gets up and sits down smoothly.

The steps rise by a habit, `rise from the seat for a piece more than 55 cm in front of the shoulders`: a hand going to a
place that far ahead (measured from the shoulders sitting upright, so that leaning does not change it) has the figure rise
first, more the further, fully at 70 cm; for a nearer place it sits down again. If
a pose is still reached badly (short, a joint past its limit, something gone through, or the arm nearly straight), the
figure is tried risen further and kept so if that does clearly better. `back`, `sit back` and the arms back at the end
of a move sit it down again. The answer says "risen N% from the seat" where it does.

The body itself (spine to neck) and the head are now tried against the table, the board and the pieces, by the checker
and the solver, since a figure leaning out over the board can put its chest into the pieces; and, risen, the legs
against the table's underside.

**At rest.** A new habit, `the hands rest flat on the thighs, palms down, as in sitting: breathing`: `rest L` puts the
hand on its thigh, and `back L` and `sit back` bring it there. Where on the thigh, how it is turned and where its elbow
goes are taken from the Rocketbox recording "Sitting: breathing" (on a chair), measured in each thigh's own frame (along
it toward the knee, up, across), so that they fit this figure on this stool: the wrist about 60% of the way to the knee,
the palm down, the fingers forward and a little in, the elbows out. At the chess table it is held 10 cm above the thigh's
bone line (the recording's 13 cm met the table's underside), and risen it slides back along the thigh, clear of the
table, the fingers turned in across it. When the body turns, bends or rises, a few places are tried for the resting hand
(where it lies with its elbow out, on the thigh again) and the one least into the body or the table is kept. A move ends
with both hands at rest. On the way from the lap to the board and back the hand goes over the table's near edge first
(`bring L up over the edge`, `draw L back over the edge`, steps in their own right).

Before, "back" brought the arm to the clip's first pose, which in the test clip had the arms hanging beside the thighs
and the right hand in a fist.

| prompt | findings | set down | time |
| --- | --- | --- | --- |
| `move the rook from a1 to a3` | 2: the left index finger 1.0 cm and the forearm 1.2 cm into the table on the way back to the lap | upright | 20 s |
| `move a8 to a6` (fully risen) | 5: the left hand up to 1.7 cm into b8 and a7 as it takes the rook, the rook 0.5 cm into b8, a finger 2.9 cm into the body as it sits down | upright | 55 s |
| `capture b7 with b2` (risen 94%) | 14, as many as before rising: the left wrist up to 20° and the resting right wrist up to 25° past the sideways limit, the left arm into the king and queen (2.7 cm) | the black pawn 18° tilted | 136 s |

So far squares can now be reached, one move at a time; the capture is still not good enough to use, and takes longer.
What is left there is mostly the captured pawn carried across the body to the right of the board with the left hand.

## Events from a pose, and names that mean something (21 Dec)

Dave: "clicking on the pose on the timeline should show editable details for the event associated with it. It would be
helpful to have a drop down for event names along with the means to type one. I typed "release" but it didn't have the
release semantics and the chess piece stayed with the fingers when I raised the hand in a following pose."

- Clicking a pose shows the event at its time for editing (clicked again, the next one there, if there are several).
- Beside the name is a list: grasp, release, the names the approved activities' scripts wait for, and those in the clip.
- Where the scene has pieces to take, an event named grasp or release (chosen or typed; also "let go", "put down", "pick
  up", and "release 2") marks the hand taking hold or letting go. For release it is the hand holding a piece then; for
  grasp, the one whose pinch is nearest a piece. The menu beside it still says which, and can change it. Renamed to
  something else, it is a plain moment again.
- An event called release that lets nothing go (in a clip made before this) says so under the lane.

Not covered yet: the stool and the legs against each other; a full stand (stepping back from the stool).

## A piece let go is set right (21 Dec)

Dave: "When releasing a piece, it should be placed upright in the centre of the square it is over and facing the expected
direction (away from the player)".

At a "lets go" the piece goes to the middle of the square its foot is over, upright, facing as its side's pieces do at the
start (white's toward black, black's toward white, a taken piece too). Beside the board it stays where it is over the
table, upright and on the table. Away from the table it stays in the air where the hand left it. It comes right over the
last 0.2 s in the hand, so that it is in place at the moment it is let go and does not jump.

The hint under the lane says where it is set down, and which piece is there already if one is. "check" still says how far
it was tilted in the hand and how high above its place, since the hand's movement is what needs mending then.

## Looking with the whole body (21 Dec)

Dave: "Natural movements to look at a piece on the board when about to move it, include a combination of twisting the body,
leaning forward and bending at the waist, whilst tilting the head. The idea is to keep the movements in balance rather than
exaggerating a single change".

`look at a1` turned only the head and neck. Now, from rest, each part takes a small share, by how far round the place is
(yaw, degrees, up to 40) and how far off it is (far, 0 near the player to 1 at the far side of the board):

| part | share | a1 | h8 |
| --- | --- | --- | --- |
| twist | 0.35 × yaw | 11° left | 5° right |
| lean | 3° + 4° × far | 3° | 6° |
| bend at the waist | 4° + 6° × far | 4° | 9° |
| bend sideways | 0.08 × yaw | 2° left | 1° right |
| tilt of the head | 0.2 × yaw + 2° | 8° left | 5° right |

The neck and head do the rest, stopping 4 to 6° above the place, as the eyes would go down the last of it. The hands at
rest are put back on the thighs as the body moves, and `look ahead` brings the body upright again. It takes half a second;
the reach that follows carries the lean on from there.

A figure already reaching, risen or carrying a piece has a lean of its own: then only the head turns and tilts.

The habit is `look with the whole body: a little twist, lean, bend at the waist and tilt of the head, 100%`: change the
percentage for more or less of it, or take the line out for the head alone.

| prompt | findings, the head alone | with the whole body | time |
| --- | --- | --- | --- |
| `move the rook from a1 to a3` | 2 | 1: the left forearm 1.2 cm into the table on the way back | 32 s |
| `move d2 to d4` | 9 | 5: mostly the left wrist 10° past its sideways limit | 65 s |
| `move g8 to f6` | 7 | 7: the right wrist up to 27° past its sideways limit, the thumb 7 cm into the body sitting down | 98 s |

## The wrists (21 Dec)

Dave: "Fix the wrists". With the palm well down the forearm comes to the end of its turn (-65°), and what was left of the
hand's turn bent the wrist sideways, up to 62°. Now:

- bending past a limit costs more the further it goes, and a wrist more than 20° to the side costs a little;
- where a joint is past its limit, the hand is let turn to what the wrist does there, at a few swings of the elbow, and that
  way of holding it is tried. A carried piece may tip a little with it, which its own cost weighs;
- the resting hand's wrist is kept within its limit as the body turns;
- the body comes most of the way back as the hand is drawn back from the board (leaning out still, the hand came back into it).

| prompt | widest sideways bend before | after |
| --- | --- | --- |
| `move d2 to d4` | 46° | 33° |
| `move g8 to f6` | 62° | 38° |

## The chess player's clips (21 Dec)

Dave: "please prepare a suite of clips for the chess player, using the approach we've just developed, i.e. starting with the
prompt, then generating the steps, checking in the pose tool and refining, then when satisfied, adding to the library with a
suitable license. I will then review the clips and suggest changes."

In the library's new group "Playing chess" (`data/pose-clips/chess-*.json`, `data/clips/made/`), CC0 1.0 like Dave's own
clips; they start from the 100STYLE stance (CC BY 4.0, credited by the page) and rest the hands as Rocketbox's "Sitting:
breathing" (MIT). Each starts and ends seated with the hands on the thighs, so they follow one another. All are from
White's side with the pieces as at the start of a game. Where two hands could do it both were tried, and the one with
least gone through kept.

| clip | prompt | hand | s | findings |
| --- | --- | --- | --- | --- |
| study the board | look at e4, c6, g7, b2, with waits, look ahead | | 6.1 | none |
| pawn a2 to a4 | move the pawn from a2 to a4 | L | 5.3 | wrist 0.2° past its limit |
| rook a1 to a3 | move the rook from a1 to a3 | L | 5.2 | none |
| rook h1 to h3 | move the rook from h1 to h3 | R | 5.1 | wrist 0.2° past its limit |
| knight g1 to f3 | move the knight from g1 to f3 | R | 5.1 | finger 0.5 cm into the table's edge |
| bishop f1 to c4 | move the bishop from f1 to c4 | R | 5.4 | finger 0.6 cm into the g1 knight |
| pawn e2 to e4 | move the pawn from e2 to e4 | R | 5.3 | thumb 1.6 cm into the e1 king |
| pawn d2 to d4 | move the pawn from d2 to d4 | L | 5.2 | fingers 1.0 cm into the d1 queen and c2 pawn |
| knight b1 to c3 | … with the right hand | R | 5.4 | finger 0.8 cm into the c1 bishop, 1.7 cm into the table's edge |
| queen d1 to h5 | … with the right hand | R | 5.6 | finger 1.8 cm into the e1 king |

Left out: `capture e7 with e2`, 19 findings (the resting arm up to 10 cm into the body as the figure rises and turns).

Found on the way and put right: as the figure stops looking at a piece its spine straightens a little, and the resting
hands were not put back after it, which left a forearm 1 to 2 cm in the table at the end of every move.

The solver follows library clips as models. Those by "the scenery project" were made by the solver itself, so they are not
followed; one that someone has changed and that is accepted as theirs is.

## Movements joined (21 Dec)

Dave, of the chess player's clips: "The clips could be improved in how the hand is moved back to the lap. By leaning back at
the waist and body at the same time as the hand is brought back, there is no need to move the elbow a long way as the hand is
brought towards the chest before moving down to the lap. More generally, try to combine movements where practical for smooth
motion that shows anticipation of the goal states."

A new habit, "join the movements: the eyes lead, the body moves with the hand, and leans back as the hand returns". It works
on the lines that say what is done ("move a1 to a3"); steps written out by hand stay as written. Taken out, all is as before.

- **The return.** `draw L back over the edge, leaning back`: the body goes all the way back, and 4° past upright at both the
  lean and the waist, as the hand comes. The elbow stays near where it is with the hand on the thigh, and the forearm
  swings in across the front of the body, so the fingers clear the table's edge without the arm being drawn back (`stHome`).
  The way up from the lap is the same.
- **The body.** Its goals are where a piece is taken, where it is set down, leaning back with the hand over the edge, and the clip's
  ends. Between them it goes in one movement, starting as the hand does (`stFlowBody`); before, it went in jumps and waited.
- **The eyes.** They go on to the next square as the piece is lifted, and up as the body leans back: `, look at a3` and
  `, look ahead` after a hand step.
- **The hand** is turned above a piece as it will be when it takes hold, and goes straight down.
- No pose for a hand already at rest, and no waiting for the eyes.
- Poses added on the way are worked out once the body's movement is known.

Put right on the way: a pose added on the way took the elbow's place from whatever was drawn last, not from the clip at that
moment, so the elbow swung out and back; the idle hand slid off its thigh as the body twisted; and among other pieces the
solver looks at the elbow's swing again once the hand's turn is chosen.

The nine moves of the library's "Playing chess" made again this way (version 2; "study the board" is as it was). The elbow, from
letting go of the piece to rest: how far it goes in all, and how far behind the shoulder it gets.

| clip | s, before → now | elbow's way, cm | behind the shoulder, cm | findings now (the deepest) |
| --- | --- | --- | --- | --- |
| rook a1 to a3 | 5.2 → 4.35 | 98 → 43 | 15 → 0 | 4: finger 1.4 cm into the a2 pawn |
| rook h1 to h3 | 5.05 → 3.85 | 79 → 49 | 15 → 6 | none |
| pawn a2 to a4 | 5.25 → 4.3 | 100 → 48 | 14 → 0 | wrist 0.1° past its limit |
| pawn d2 to d4 | 5.15 → 4.05 | 86 → 47 | 13 → 0 | 5: finger 1.0 cm into the table, wrist 3.3° past its limit |
| pawn e2 to e4 | 5.3 → 3.95 | 67 → 53 | 8 → 3 | 2: thumb 1.6 cm into the king |
| knight b1 to c3 | 5.35 → 3.95 | 56 → 50 | 5 → 3 | finger 1.3 cm into the c1 bishop |
| knight g1 to f3 | 5.05 → 3.8 | 65 → 52 | 8 → 4 | 2: finger 0.7 cm into the g2 pawn |
| bishop f1 to c4 | 5.35 → 4.1 | 66 → 52 | 12 → 2 | finger 1.1 cm into the g1 knight |
| queen d1 to h5 | 5.6 → 4.3 | 80 → 58 | 14 → 5 | 2: finger 0.7 cm into the board |

The castle's chess (js/activities/chess/objects.js) has each clip's hand written in, so a clip made again keeps its hand (d2 to
d4 scored a little better with the right, 2.5 against 2.9, but stays with the left). Its times come from the library;
the ones written there, for a page without the library, are brought up to date.

## Fingers spread, and the hands checked against each other (23 Dec)

Dave, of the monk waiting at chess: "The monks hands aren't quite right as they sometimes brush through one another or the
monk's sleeves. I will create poses for hands together with interlinked fingers, and one hand curled supporting a tilted
head." For those (Dave: "Yes, add both"):

- **spread the fingers** (Hand section; `st.hands[k].spread`, degrees): the angle from each finger to the next, at the
  knuckles, the middle finger staying. Below it, each finger **to the side** by itself (`s1` to `s4`, + toward the thumb).
  Turned after the curl, about the finger's own side, so that a curled finger moves over just as far, its joints with it.
  They blend from pose to pose as the other sliders, and are baked into the clip.
- **check** also finds the hands through each other, a hand through a sleeve or the other forearm, and the sleeves through
  each other (`js/hand-check.js`; findings of kind `hands`). The hands are rods as thick as the figure's own mesh has them,
  the palm's moved to the middle of its thickness; a forearm is its surface as skinned in that pose, sleeve and all. Hands
  pressed together may give 5 mm, cloth 1 cm. The steps' solver doesn't go by these findings.
- The monk's sleeves reach up to 13 cm from the bone, so with the hands together they do go into each other, by some
  6 cm: the cloth doesn't give way. Black on black it hardly shows.

Checked on the monk: the angles as set, straight and curled; hands brought together, crossed and apart; ten library clips
with nothing found at their poses; `node js/hand-check.test.mjs`.

## Copy, paste, delete, the first pose; groups (23 Dec)

- **copy** and **paste** by the pose buttons (⌘C, ⌘V; Ctrl too), also between clips and tabs. The time and the scene stay as they are where
  it is pasted; pasted between two poses, it is a new pose there. **Delete** or Backspace takes out the picked pose.
- **The first pose** has a time like the others: by "pose at", the arrow keys, or dragging its marker; the timeline is redrawn when the
  drag ends. Moved past the next pose, that one becomes the first. Events move along.
- **group…** on a library row lets a reviewer move any pose or clip, the app's own and the recordings too, to another group
  (`POST /clips/regroup`; `placed` in `clip-store/groups.json`). A group left empty stays in the list.
