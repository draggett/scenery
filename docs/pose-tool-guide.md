# The pose tool: making movements, by hand and with an AI

Draft, 28 Dec 2026. `pose-tool.html` poses one figure, joins poses into a movement (a **clip**), checks it, and shares it through a library. A person can work by dragging; an AI can work by writing steps and asking questions with numbers for answers. They work best together. How the parts were built and measured: `pose-steps.md`.

![A figure at the chess table lifting a rook, with its joints as dots, a side view, and the clip's poses along the foot](pictures/pose-tool-rook.jpg)

*Made from one line, "move the rook from a1 to a3". Numbered dots along the foot are the poses; the orange ones mark when the hand takes hold and lets go.*

## For a person

**Open** `http://localhost:8770/scenery/pose-tool.html`. Choose a **Figure**, what it is **starting from** (standing, reaching, crouching…), and under *Scene* what it is beside, such as the chess table. *Body* seats it.

**Pose it**
- **Drag a dot**: hand, elbow, hips, chest, head, knee or foot. The body helps when the arm runs out. What has a white square stays put: the feet at first; pin others with the button above the picture, or P.
- **Drag an arrow's tip** to turn a hand, the head or a foot. The small side window is for nearer and farther.
- **Tap a thing in the scene** (the jug, a mug, a chess piece) to turn, tip or move it: the green ring turns it, the red and blue rings tip it, the pink dot slides it along, the white arrow's tip lifts it. Tap away from it to hide them. Then bring the hands to it. In a clip it goes there smoothly from the pose before, and stays so in the poses after. No event is needed. While a hand has hold of it (*grasp*, *turn*), it goes with the hand instead. *Scene* has the same as sliders.
- **Say who holds it**: tap the thing, then tick *right hand*, *left hand* or both, above the view. A hand that already touches it holds it just there, and nothing moves: so you can place the hands yourself first. Another hand goes to it by itself (to its handle if that faces the hand, or else to its side), and the figure leans if it must. If something cannot be done, it says why beside the ticks, with a button that puts it right.
  - **One hand**: the thing goes with the hand. Drag the hand, or the thing's rings and handles.
  - **Both hands**: the thing leads. Drag its rings or handles, and both hands go with it until an arm or a wrist goes no further.
  - **Two things**: tap the second one and tick the other hand. A hand that held something else lets that go.
  - **To let go**: untick the hand. When you have tapped away, the view still says what each hand holds: ✕ lets go with that hand, *both let go* with both, and a press on its name brings the rings back.
  - *What the hands hold*, in the panel, has the same ticks, and a menu for each hand of things that are not in the scene (a staff, a broom). It also has where each hand holds the thing: by its handle, at its side, under it (lift it first), or where the hand is now, with sliders to move the hand round it and up it. A chess piece is held where the hand is, so bring the hand to it first.
  - In a clip this is set for each pose. The hands stay on the thing between two poses that both say so in the same way. *grasp* and *release* events are made for you where that begins and ends.
  - **To turn a jug until its handle is easily grasped**: put the hands on its sides and tick both; **+ pose**, and drag the green ring as far as the wrists allow (about 45°); **+ pose**, untick both, and take the hands off; **+ pose**, put them on again further back and tick both; and so on. Then tick one hand, *by its handle*.
- **Sliders** set the same things exactly, and also each finger, the thumb, and what is held.

**Make a clip**
1. **make a clip**: the pose becomes the first.
2. **+ pose** at the time shown: it starts the same as the pose before it, then change it. Drag its marker to change when. *copy* and *paste* work between poses: onto the picked one, or as a new one where the cursor is, between two or past the last. Click the line beyond the last pose to go on from there.
3. **+ event** names a moment: `grasp`, `release`, `pour`. Activities wait for these names. In a scene with loose things, *grasp* and *release* really take hold and let go.
4. **▶ play**, then **check**: what goes through what, joints bent too far, a piece carried tilted. Click a finding to go there.
5. **in a world…** shows it in the castle or park.

**Share it.** *save* keeps it among your own clips (you need an account on that server). *clips…* has the library, about 300 recorded movements as well as made ones, in groups, each with its maker and licence. **Propose** yours with a licence; a reviewer tries it, then accepts it or sends it back with a note. Opening a library clip gives you a copy: the library changes only by review.

## Mending a movement together

Dave, 29 Dec: "I am wondering if we should use the pose tool collaboratively so you can show me how you intended to move the figure, and I can adjust key poses for you?" The AI puts its movement up as a clip of key poses, which a link opens:

`pose-tool.html?open=js/activities/serving-ale/poses/pass-the-jug.json`

1. Play it, then click a pose on the line and drag the hands, elbows, chest or head; drag the pose along the line to change its time. What is wrong is often one or two poses: leave the rest.
2. The jug goes with the hands. At **grasp** the right hand is at its handle and takes it up; at **release** it is set upright on the table. At **turn 1** and **turn 2** a flat hand is at its side, and turns it as far as the hand goes round it. Move an event if the hand arrives sooner or later.
3. **save** keeps it among your clips. The page also keeps what you have done if it is closed or reloaded; **reset clip** goes back to how it came.
4. Tell the AI, with anything it should know that poses don't say ("she should look at him as she lets go").

The game then follows the clip's poses, fitted to where the jug stands and to each figure's arms.

For an AI: the clip was made from the game's own movement: the figure's joints recorded as it played, and the tool's sliders fitted to them at chosen times (least squares: the trunk, then legs, head, arms, fingers). At those times the working hand is within 4 mm of the game's; between them the tool's own curves go up to 14 cm another way. A piece has what this needs in its `pose-props.js`:
`table` (its top), `partner` (someone seated by it), a seat of its own (`seats`), and a loose thing with `round` and `tall`, which a hand takes by its `grip` or turns by its side.

## Describing a movement so that an AI can make it

Say what a watcher would see, not angles:

- **Where from and to**: "seated, hands on the lap; ends the same way".
- **Which hand, which thing, where it goes**: "the left hand takes the rook on a1 and sets it on a3".
- **What moves first.** People look, then lean, then reach. Movements overlap: the hand starts back as the body does.
- **How a hand is held, by its palm**: "the palm faces the board, fingers a little down". This is where words fail most, so show it: set the hand in the tool and press **copy as words** or **copy JSON**.
- **What it mustn't do**: "without brushing the other pieces".
- **How it feels**: slow, careful, offhand.

About a result, say where and when: "at 2.5 s the elbow is too high" is worth more than "it looks odd".

## For an AI

You can drive the page from any browser tool that runs JavaScript in it. **Don't judge from pictures alone**: a hand 2 cm inside a table can look right from the front. Ask for numbers, then look.

### 1. Set it up

```js
const set = (id, v) => { const e = document.getElementById(id); e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
set('piece', 'chess'); set('seat', 'stool');      // what is beside it; what it sits on: give each a second to load
document.getElementById('tMake').click();          // a clip, from this pose
document.getElementById('tSteps').click();         // the box for steps
```

`?figure=business_male_01&hand=L` in the address chooses the figure and working hand. `piece` may be `stand`, `bin`, `bay`, `chess`, `longtable` (a jug to pass), `cask` or `mugs` (the last two with the thing `jug`, held by its handle): what else an activity offers is in its `pose-props.js`.

### 2. Say what is done

```js
document.getElementById('stText').value = 'rest L\nrest R\nmove the rook from a1 to a3';
document.getElementById('stGo').click();           // then wait until stGo is no longer disabled: 10 to 60 s
document.getElementById('stHint').textContent      // what each line became, and what did not work
```

**Name the task and leave the joints to the tool.** `move`, `capture`, `pick up`, `put`, `sit back` are written out as smaller steps (`look at`, `reach … above`, `lower … to`, `grasp`, `release`, `back`). For each the tool tries many turns of the elbow and hand, keeps the one that goes through least, and adds poses on the way round obstacles. All the steps: the *what steps say* button, or `pose-steps.md`.

Hints such as `elbow low` or `lean 10` are put on **after** that search and can undo it. Tried on 28 Dec, the same figure and rook:

| what was asked | poses | what `check` found |
| --- | --- | --- |
| `move the rook from a1 to a3` | 23 | nothing |
| the smaller steps, with `elbow low, elbow in` on three of them | 22 | 17 faults: the forearm 8 cm into the body, the hand 4 cm into the board, the rook let go tilted 40° on the queen's square |

So use a hint only for something `check` can't see, one at a time, and check again.

### 3. Ask

`poseAsk.help()` lists the questions. Nothing you ask changes the clip. Metres; `at` is in the figure's own frame: x to **its** left, y up, z ahead.

| | |
| --- | --- |
| `poseAsk.check()` | the faults: `kind` (`touch`, `limit`, `carry`, `habit`), `what`, from `t0` to `t1`, worst `at`, `depth` in cm (degrees for a limit or a tilt) |
| `poseAsk.hand('L', 2.4)` | wrist, pinch, which way the fingers and palm face, in words too: `"down 0.89, its right 0.44"` |
| `poseAsk.piece('a1', 2.8)` | a loose thing: height, `tilt`, `heldBy` |
| `poseAsk.nearest('L', 2.4)` | what the pinch is nearest, and by how much |
| `poseAsk.places()`, `.joints()`, `.joint(name, t)`, `.state(t)`, `.clip()` | the rest |

`poseTool.goTo(2.75)` shows that moment, for a picture.

### 4. Mend, in this order

1. **Something through something.** Say the task more plainly, or go round: `reach L above a1, clear the pieces by 6 cm`.
2. **A joint past its limit.** Usually the body is too far off: let it lean or rise, or use the other hand.
3. **A thing tilted, dropped or put down wrongly.** Look at the moment of the grasp first: a bad hold makes everything after it bad.
4. **The way it moves.** No checker sees this. Look at one picture each half second from the front and side, for: eyes going first; body and arm moving together, not in turn; elbows near the sides; the other hand doing something natural; nothing stopping dead at each pose. *smooth…* rounds a pose off from its neighbours.
5. **Show the person**, saying what you mended, what is left, and what only they can judge.

If a fault stays after two tries, say so, with the numbers. A far capture across the chess board is still beyond the solver.

**A person's own pose beats a computed one.** Clips in the library that take hold of a piece are used as models: how far the body leans, how the hand turns. When a kind of movement keeps coming out wrong, ask for **one** pose set by hand. That has cured more than any rule.

*habits…* holds the rules as sentences with numbers ("the elbow bends at most 150°", "the hand moves at 0.8 m/s"). Change one there if the person's idea of natural differs. Don't loosen one to make `check` quiet.

### 5. What it can't do yet

- **Solids** are known for the chess table only. Beside the others, `check` tries the figure against itself, and the rest is for the eye.
- It doesn't try the stool, or one leg against the other.
- It poses one person. Two people handing something over must be made as two clips and tried in a world.
- `check` doesn't see clothes. Try a gown in `wardrobe-trial.html`.
- An activity's package can't carry its own clip yet: a made movement is added by the project's keeper.

## Why it is made like this

A language model is good at what "she looks, then reaches for the rook" means, and poor at the angles that put a hand 2 cm from it. So words become steps, steps become goals, and the tool's own geometry finds the angles. The steps stay readable, so a person can change them, with no model at all if they like. The same split runs through the activities' language.
