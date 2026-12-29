# Making an activity: a guide for authors and their AI agents

Draft of 26 Dec 2026, mended the same day after a first trial (a fresh Claude made `js/activities/chapel-bell` from it), and still on trial: the package format may still change. An **activity** is something visitors can do in a world, such as lighting
a lantern. It is a folder of small files, checked by one command and reviewed by a person before a world takes it. You do not need to change
the world or the player.

**New to this?** `notes/activity-tutorial.md` follows one small activity from its first sentence to a world. **For an agent helping a person:** `notes/activity-coach.md` says how to lead them, stage by stage; this page is the reference for both. **Movements:** `notes/pose-tool-guide.md`, for people and agents.

**For an agent:** read this page, ask the author the questions below, then copy the starter. Run the checker after every change, and once it says "ready" take the
pictures (step 6), look at them yourself, and show them to the author. Do not edit anything outside the package's folder. If the activity needs something this page doesn't
offer, say so plainly and early: what is missing, what you would do without it, and what the author loses. Don't work around it quietly.

## Ask the author first

The checker can tell that a package works, not that it is right. In the first trial everything the author put right was something nobody had asked. So before making anything, ask
these, a few at a time (all at once if someone passes your messages on), in plain words, leaving out what they have already told you. Begin with one sentence saying what you take the whole to be. Offer your own best guess with each, so that "yes" is enough of an answer.

1. **How is it done in real life?** What is the thing, where does it usually stand, what moves what? (A chapel bell hangs outside, high up, so that it carries. A chain comes down through the roof to a rope.)
2. **How does it begin, build up and end?** At once, or little by little? How long does it last, and what puts it back? (The swing grows pull by pull until the bell rings.)
3. **Who is seen doing it, and with what movement?** Standing, sitting, bending; one hand or two; in time with what? (The ringer hauls as the rope comes down.)
4. **From where does it look best?** The visitor's own eyes, or the side, a few paces away? (Beside the ringer, not close behind the head.)
5. **Who should see it, hear it, or be told?** Only those near, the whole room, or everyone in the world? How far does the sound carry?
6. **What if two people come at once, or someone comes later?** Do they take turns, help, or watch? Where does the second one stand?
7. **Does it take skill or have rules?** Can one do it badly, win or lose, or only do it?
8. **What must it not do?** Anything wrong for the period or the place, unkind, unsafe to copy, or tiresome the tenth time (a loud bell every minute)?
9. **What do you have for it?** Pictures, models, recordings, and may they be shared (see Licences)?

Write the answers in a few lines, the author's own words where you can, as the manifest's `describe` and for your own use, and ask "is this right?" before going on. Look at them again with the pictures in step 6.

## The recipe

1. **Say it in one sentence:** who does what to which thing, what the others see, and how it ends. ("A visitor taps the lantern; it burns for
   everyone for five minutes.")
2. **Copy the starter**, `js/activities/lantern`, to a folder named for your activity (lower case letters, digits, hyphens). Give the
   manifest the same `id`.
3. **Find its place:** `node tools/check-activity.mjs --places castle` lists the buildings and their rooms, and what stands where: its size, how high its top is, which way it faces and its seats.
   You can't change what is already there, but you can use it: put your own things on a table of the world's (see in the pictures what already stands on it), or an invisible thing of your own (a `tap` and points, no `parts`) over one of its barrels.
4. **Describe the things** in `objects.json`, write what happens in the `.act` file, and what must be so in `tests.json`.
5. **Check it:** `node tools/check-activity.mjs js/activities/<id>` until it says `ready`. Each complaint names the file, and the line for a script.
6. **Look at it:** `node tools/preview-activity.mjs js/activities/<id>` taps each thing (up to three kinds, or for an activity with steps, `--taps jug,cask,cup-a,jug,cup-a`: those, in that order) in a bare room, and in about half a minute writes `previews/<id>/<thing>.jpg`: as the visitor
   sees it, the hands close to, from the side, and the whole of it, before and at four moments after; and `report.txt`, with what was said, shown and heard. Do it again with `--as alewife` (someone
   shorter; without it, the monk), and once with `--world castle` to see it among its walls (with the visitor indoors, ground outside may show as sky: that is only the player sparing itself work). Then ask of the pictures:
   - Does the visitor face the thing, and see what their hand is doing?
   - Does the hand reach it, at the top and the bottom of any movement, for the tall and the short?
   - Does anyone stand inside something, or something float, sink or show through?
   - Is it the right size beside a person? Can a stranger tell what happened?
   - Does it match the author's answers?
7. **Try it yourselves:** run the server (`deploy/README.md`) and open `scene-player.html?scene=preview&activities=draft:<id>` (the bare room, quick to load) or `scene=castle` (the
   castle), in two windows for two visitors. Pictures don't move and can't be heard: the author has to watch and listen. `draft:` works only at localhost, for packages no world has accepted yet.

Then hand over the folder for review. A world takes it by adding its id to `activities` in the world's `scene.json`.

## The files

| file | what it holds |
| --- | --- |
| `manifest.json` | the title, where it happens, its scenery (where each thing stands), licence and credits. All fields: `schemas/activity.schema.json` |
| `objects.json` | the things: their kinds, properties, points, looks and words |
| `<id>.act` | the script: when this happens, do that. The whole language: `notes/activity-scripts.md` |
| `tests.json` | what two visitors do, and what must then be so |
| `*.glb`, `*.png`, `*.jpg` | models and pictures, each with an entry in `credits` |

`"objects": "objects.js"` (JavaScript) is also possible, for a game with rules of its own such as chess. It can do anything the page can, so it needs a
closer review. Try without it first.

## Where it is: `manifest.json`

- **`scenery`** names each place a thing stands. `at` is `[x, z]` in the world; with `"in": "chapel"`, it is counted from that building's corner, walls included.
- **`yaw`** turns it, in degrees: at 0 its front (+z) faces the world's +z, at 90 it faces +x, at 180 -z, at -90 -x. Against a wall, face away from the wall.
- **`where`** is `[x, y, z]` in the world, always, even for a thing in a building: the *Go* button in the list of activities walks there. Put it a few steps from the thing, on clear floor (never at the thing itself).
- **`reach`** is how far from `where` a visitor may wander, in metres, before the activity lets go of them.

## Things: `objects.json`

- **Units:** metres. x to the right, y up, z toward whoever stands in front. Each thing's own floor is y = 0.
- **`kinds`**: `count` is `one` or `many`. `props` have a `type` (`yes/no`, `number`, `text`, or a kind), a `start` and who sees them:
  `everyone` (shared, kept by the server, there for late arrivals), `holder` or `page` (this visitor alone). `points` lists the named points.
- **`things`**: each has an `id`, a `kind`, a `place` (an entry of the manifest's `scenery`), and coordinates for every point of its kind.
- **`tap`**: how far round it a tap counts (`r`), how near its card shows (`near`), its `label` and the button's `verb`.
- **`parts`**: what is seen.
  - `box` (`from`, `to`), `cylinder` (`at` its foot, `radius`, `height`; `"open": 0.005` makes it a cup or tub, open at the top, its wall so thick), `turned` (`at`, and `profile`, a list of `[radius, height]`
    from its foot up, smooth all round, and `open` as before: a jug with a belly and a neck, a bowl, a candlestick), each with a `colour` like `#6b4a2b` and a `look` (`plain`, `wood`, `stone`, `fabric`);
  - `flame` (`at`, `width`, `height`);
  - `{ "model": "bell.glb", "at", "yaw", "scale" }`.
  - `"shown": "lit"` (or `"not lit"`) shows a part only while that is so. Here and in a card's `when`, a number is so when it is more than 0 (`"ale"`), or when it is just so many (`"jug-1.ale is 4"`: say when something is full, and offer no button to fill it again), and `"jug-1.mine"` or
    `"bell.ringing"` asks about another thing.
  - `"swing": { "while": "ringing", "about": [0, 4.25, 0], "axis": "z", "degrees": 24, "seconds": 2 }` swings it to and fro about a point; `seconds` is there and back.
  - `"slide": { "while": "ringing", "by": [0, -0.25, 0], "seconds": 2 }` moves it so far, back, and as far the other way, in step with a swing of
    the same `seconds` (a rope with its bell). A `"grows": 5` on either builds it up over so many seconds, as a bell does pull by pull. Both die away as a property set `for` a time runs out.
- **`sounds`**: `{ "when": "ringing", "make": "bell", "pitch": 520, "every": 2, "level": 0.6, "reach": 120 }`, or `"file": "gong.mp3"` in place of `make` and `pitch` (with its
  entry in `credits`). Heard at the start (or `"after": 4.5` seconds) and `every` so many seconds while it lasts; `reach` is how far off, in metres: 20 for something small, 1000 for a bell meant for the whole countryside. It is quieter and duller from another room, or from outdoors to indoors.
  - `"level": { "of": "water", "full": 6, "by": [0, 0.075, 0], "seconds": 1.6 }` is for what is in a cup or jug: a thin disc at the bottom of an `open` cylinder. It rises by `by` as
    the number `water` goes from 0 to 6, and isn't shown at 0. Look at it from above in the pictures: is its surface seen, in the colour it has in life? Rooms lit by candles darken it, so choose a shade lighter than you think. A second
    disc a little wider, just under it and with the same `level`, makes a rim of froth. What stays in a thing put back is there for the next person, for good; if it shouldn't be, `set jug.ale = 0` both just after `hold` and as it is put back, and give the disc `"shown": "taken"`, for those who leave with it in their hand.
- **`held`**: for a thing that can be carried. See *Carrying, pouring and drinking* below.
- **`hands`**: `{ "while": "ringing", "at": "rope", "by": [0, -0.4, 0], "seconds": 2, "grows": 5, "watch": [3.4, 1.7, 2.4] }`. Whoever made that so takes hold of an upright rope or
  bar at the point with both hands, one above the other, and goes with it, as a part with the same `slide` does. Everyone sees it. A hand about 1.4 m up, going no more than 0.33 m either way, stays within reach of a short person. `watch` is a point from which they see
  themselves do it: from the side, a few paces away (3 to 4 m). They let go when it ends or they walk away.
- **`card`**: what a visitor within `near` of the thing reads at the foot of the screen, with a button. **`status`**: what everyone reads in the list of activities,
  wherever they are. In both, the first line whose `when` is so is said, exactly as written: `{…}` is not filled in. A card line's `verb` is its button's words;
  leave it out for the tap's own, or write `"verb": null` for no button (while the bell is ringing, say).
- **`clips`**: movements. With no `action`, the visitor reaches a hand to the point; `"touch": "reach"` is the moment it arrives. `stand` and `face` are `[x, z]` from
  that point. `"view": "side"` shows it from beside the visitor. `play` walks the visitor there by itself, and to a side of the thing if someone else is standing there, so
  no `walk to` is needed before it. The movements an `action` may name:

  | action | what the visitor does |
  | --- | --- |
  | `reachAhead` | a hand out in front, there after 1.2 s of 2.7 |
  | `reachLow` | a hand out low, there after 1.4 s of 3 |
  | `takeAhead` | both hands 0.7 m up and 0.6 m ahead, from 0.7 to 2.8 s |
  | `workTable` | leans over a table, hands forward about 0.9 m up from 1.5 s |
  | `workMid` | works with the hands in front, 4 s |
  | `pickUp` | bends, a hand at the floor at about 1.7 s |
  | `crouch` | crouches and rises, 7 to 10 s |
  | `knock` | knocks at a door, 3 s |
  | `take` | takes papers held out, 4 s |

  Those made for one activity (`lightFront`, `lightBack`, `lightFrontOver`, `scoopOats`, `pourOats`) fit only its things.

## Carrying, pouring and drinking

A thing with `held` can be taken in the hand. Everyone sees it there, and it goes back to its place when its holder puts it back, takes something else, leaves, or loses their connection.
One thing at a time, in the right hand. The whole of this section is at work in a small package, `tools/fixtures/water-jug`.

```json
"held": { "at": [0, 0.13, -0.1], "pours": { "from": [0, 0.23, 0.075], "colour": "#8fb3c4" } }
"held": { "at": [-0.055, 0.055, 0], "sips": { "from": [0, 0.1, -0.04], "every": 25, "of": "water" } }
```

- `at` is the point of it the hand holds, a handle; it is kept upright. (A stick or a taper has `"grip": 0.1` instead: how far up from its foot it is held, and it leans with the hand.)
- `pours`: `from` is its lip, on its front (+z), and `colour` that of the stream.
- `sips`: whoever carries it drinks from it now and then, at uneven times, about `every` so many seconds (at least 8), and everyone sees it. `from` is the edge drunk from, on its near side (-z). Each sip takes 1 from the
  number `of`, and leaves any time set for it as it was; at 0 it is empty, and goes back to its place. Keep a cup on a table clear of the arms of whoever sits there.
  Between sips it stands at its own place, the hand off it, as long as whoever has it is within 0.85 m; walking off, they carry it. Someone seated keeps both hands in the lap but for the sip. So give a made-up drinker's cup a place of its own on the table, before them and to their right, where no other cup stands; one with no table by them keeps it in the hand. A handle needs about 3 cm between it and the cup for the fingers.
  With `held.bar` (how thick the handle is, half across) the cup is held by its handle, four fingers round it, and stands best with the handle toward the drinker's right shoulder: give its place in the manifest a yaw for that.
  Whoever sits down with a cup before them that has something in it drinks from it of their own accord after three seconds, unless they put it down themselves; they lean forward as far as they must to take it and to set it down.
- `stands`: words for a button, as `"Set the jug down"`. It is on the card while its holder is at a table with room for it, and sets it down there, by them and clear of what else stands on the table. Anyone may take it up again where it is, by a tap:
  someone within reach of it does so from where they sit or stand. After ten minutes it is back in its own place. The tables are listed in `objects.json`, each by an entry of the manifest's `scenery` in the middle of its top, with what the
  world itself has standing on it: `"tables": [{ "place": "table-1", "size": [0.7, 0.7], "keep": [[0, 0, 0.06]] }]` (`keep`: x, z and radius, from the middle).
- **Where they stand:** for pouring, and for taking or putting back a thing with a handle, the script's `stand` is only a wish. If a bench or a person is in the way, the player finds the easiest free place round it: within 1.02 m for pouring,
  0.88 m for the hand. If there is none, they are told to sit down by it. So stand things meant for people on their feet near a table's end or edge; those along its benches are for people sitting there.
- Whoever carries a thing that `stands` can also tap one of the `tables`: it is set down there. Seated, it goes as near to there as they reach; on their feet, they walk to it first. Another thing tapped on the table is still what is tapped.
- What is in a thing that `pours` (the property its `level` goes by) is gone once it is back at its own place: put there, left behind by someone who has gone, or back by itself after ten minutes.
- `asks`: words for another button, as `"Ask for the jug"`, for a thing that also has `stands`. Someone seated at one of the `tables`, whose cup there (a thing with `sips.of`) is down to 2 or less, sees it when such a jug stands on the table
  or is in the hand of someone at it. It is then passed to them: each person between takes it by the handle and sets it down where the next can reach, in as few hands as will do. Made-up people do it by themselves; a visitor is asked,
  with a "Pass it along" button, and has 25 seconds. If it arrives empty or nearly so, they are told so and invited to fill it. A hand reaches about 0.68 m from a point just before the sitter's chest, so for passing keep a table
  about 0.6 m deep and people no more than one empty seat apart. Tapping such a jug from one's seat takes hold of it if it is near, and asks for it if not: it is taken up once it has been passed over. Nobody seated is walked round the table for it.
- **Handles.** The hand comes to a handle open, its fingers go through the loop with the thumb outside, and close; letting go is the reverse. Nothing to write for it, but leave a gap of 2 to 4 cm inside the loop
  and make `at` the middle of the bar. With `"bar": 0.009` (half the bar's thickness in metres; make it a cylinder) all four fingers are laid round it, touching and not sinking in: leave 7 cm of bar
  free for them, and 3 cm between it and the body. A jug (a thing with `pours`) is taken by whichever hand its handle is out to, and stays in that hand
  until it is set down. If the handle points away from them, they first turn it on the table with both hands, only until it is out at the nearer side, which takes about 3 seconds; the other hand then rests on the table by it
  (as in the clip Dave made in the pose tool, *Sitting: moving jug*). Someone seated stays seated for a jug within about 0.7 m. A mug is always taken with the right hand.
- **Where a thing is put.** Someone seated sets it half way across the table, as near to their right hand as the cups allow, so that people on both sides can reach it; so does whoever passes it.
- In the script, `hold`, `put back` and `let go` do it, and `visitor holds jug` asks. `put back` alone is instant, from wherever they are, so have them go there and reach first, as below. Such a thing has a property of its own, `taken`: yes while anyone has it. And another, `away`: yes while it is not in its own place, in a hand or set down on a table. On a card, `"when": "mine"` is so while the reader has it.
- With several jugs, find the one in the visitor's hand so: `for each mine in all jugs`, then `if visitor holds mine`, do what is to be done with `mine`, and `stop`.
- If two reach for one thing at the same moment, the later is told "Someone else took the jug first", not your own `else`.
- A clip variant with `"use": "pour"` tips what is in the hand over the point it is played at: put that point at the rim of the cup. The visitor sees it from the side while it runs, for their own
  arm would hide it (`"view": "own"` keeps their own eyes); where people or walls leave no room for that, they see it from their own eyes. `"use": "fill"` stoops and holds it under the point, a tap a little higher than the jug, till it is full, seen from the side too. Stand them about 0.4 m back and 0.18 m to the left of the tap as they face it, so that the right shoulder is in line with it; the back bends as far as the arm needs. A tap at about 0.9 m is filled at standing, leaning over the jug and looking into it; below 0.6 m they crouch to it. For both, the marker
  `reach` is the moment it begins to run: change the numbers there.
- A visitor who is sitting down stays seated for anything within about 1 m, and stands up and walks to what is further.

```
when visitor taps jug
  if visitor holds jug
    visitor: play "take" at jug.grip
      on "touch"
        visitor: put back jug
  else
    need jug is not taken else say "Someone else has the jug"
    visitor: play "take" at jug.grip
      on "touch"
        visitor: hold jug

when visitor taps a cup
  need visitor holds jug else say "Take the jug first"
  need jug.water > 0 else say "The jug is empty"
  visitor: play "pour" at cup.mouth
    on "flow"
      set cup.water = 6 for 10 minutes
      set jug.water = jug.water - 1
```

## Made-up people

`figures` in `objects.json` fill a place while it is empty. There is one fewer for each real visitor within `within` metres; the last in the list gets up and walks out first.

```json
"figures": { "within": 12, "who": [
  { "id": "farmer", "body": "farmer", "place": "stool-1", "seat": true, "holds": "cup-1", "with": "maid" } ] }
```

`body` is a ready-made avatar (`js/looks.js`), `place` an entry of the manifest's `scenery`, and `seat` sits them on the world's own stool or chair there. `holds` is a thing with `held` that is theirs alone (no `tap`): they sip from it.
`with` is whom they look at and talk to (without a sound). At most 8, but each costs a phone as much as a visitor does: 3 to 5 is plenty. The checker doesn't play them: look for them in the pictures, with `--world castle`.

## Telling people

- `say "…"` tells the visitor who did it. It shows on their screen for a few seconds.
- `announce "…"` tells everyone. It goes in a handler that runs in every page, one that starts with `becomes`:

  ```
  when a bell.ringing becomes yes
    announce "{bell.ringer} rings the chapel bell"
  ```

  To say who did it, keep the name in a property first: `set bell.ringer = visitor.name`, on the line before the one that sets things off. Someone who comes later isn't told.
- An `on "touch"` block is waited for. If someone else got there first, its `set` is refused, the visitor hears the `else` of the `need` it broke, and no later line runs. So put
  "You did it" after the `set`, never before.

## Models

glTF 2.0 in one `.glb` file with everything inside: triangles, one colour picture per material, no compression (Draco, meshopt), no skeleton or
animation. Normal, roughness and other maps are ignored. At most 20,000 triangles and 5 MB each; pictures 2 MB; 40 files and 12 MB in all. Fewer is
kinder: phones draw them too.

## Licences

Your own work, CC0, or public domain. CC BY, MIT and Apache need the world's agreement (`approved`). Nothing that forbids changes or commercial use.
AI-made pictures and models count as yours only if the service's terms let you share them: say in `credits` what made them.

## Tests: `tests.json`

Steps, in order, for the visitors Ann and Bea:

```json
{ "who": "Ann", "taps": "lantern" }
{ "who": "Ann", "presses": "Resign", "on": "board" }
{ "expect": "lantern.lit", "is": true }
{ "who": "Ann", "told": "You light the lantern" }
{ "who": "Ann", "leaves": true }
{ "later": "6 minutes" }
{ "who": "Bea", "status": "burning" }
{ "who": "Bea", "sees": "The lantern is lit", "on": "lantern" }
{ "who": "Ann", "sits": "stool-1" }
{ "who": "Ann", "presses": "Pass it along" }
{ "who": "Bea", "hears": "bell" }
```

`sits` puts them on a seat at that entry of the manifest's `scenery`, until they walk off.

The last three look at the list of activities, the card at a thing, and the sounds heard (`make`, or the file's name). The words need only be part of what is said.

`later` moves the clock at one go, so whoever is drinking takes one sip in it, however long: write several of 40 seconds. `expect` is checked in both visitors' pages, or in one with `who`. `"at-once": true` on a tap goes on without waiting, so the other visitor can get in at the same
moment. The checker also has both tap each thing at the same moment. After every test a third visitor arrives late and must find things as Ann has them. Test at least: that it works, that it ends, and what happens
when two people want the same thing. The checker doesn't see the picture: steps 6 and 7 are for that.

## In the pose tool

The pose tool (`pose-tool.html`) can offer an activity's things for the hand and to pose beside: `pose-props.js` in the package's folder, named in `poseProps` of `js/activities/packages.json`. `js/activities/candles/pose-props.js` is the shortest to copy;
`js/activities/serving-ale/pose-props.js` takes its jug, tap and mugs from the package's own `objects.json` (`solid(parts)` of `js/ascript/plain-objects.js`), so that they are where a visitor meets them.
It is code, so it is reviewed as such.

## Good manners

- Others see what a visitor does: leave nothing burning, open or carried for ever. Give shared changes an end (`for 5 minutes`).
- Say why when something isn't possible (`need … else say …`).
- Everything must work by a tap: phones have no keys.
- Don't collect or show anything about a visitor beyond the name the others already see.

## Not possible yet

Handing a thing to another person away from a table, two things in the hands at once, and made-up people who walk about or answer. `bell` is the only sound the player makes itself: anything else is an `mp3`. Parts that turn right round or go somewhere and stay, light cast by a lamp, words filled in on a card, and movements of your own
(those made in the pose tool are added by hand). A script can't judge how well a visitor keeps time, so the bell's swing and its ringer's pulls grow together by themselves.
Say so if your activity needs one: that is what this trial is for.
