# Tutorial: making an activity together with an AI

For someone with an idea for something visitors could do in a world, and no wish to write code. You bring the idea and the judgement; the AI (Claude, or another that can read files and run commands) writes the
files, checks them and shows you pictures. This page follows one small activity from its first sentence to a world: a **supper bell** on the castle's kitchen wall. Everything in it was really made and run, and
is in `js/activities/supper-bell` to look at or copy.

You need a copy of this project, and an AI working in its folder. Start with:

> Read `notes/activity-coach.md` and help me make an activity. My idea: a bell in the castle's kitchen that calls everyone to supper.

The AI then leads. What follows is what to expect, and what is wanted of you.

## 1. Say what it is

One sentence is enough: *who* does *what* to *which thing*, what *the others* notice, and how it *ends*. The AI says it back:

> A visitor pulls the cord of a small bell on the kitchen wall; it rings for a few seconds, everyone is told who rang it, and for ten minutes the list of activities says that supper is ready.

If that isn't what you meant, now is the cheapest moment to say so.

## 2. Answer a few questions

The AI asks how it is done in real life, how it begins and ends, who should hear it, what happens if two people come at once. It offers a guess with each, so "yes" is often enough. For the supper bell:

| it asks | with a guess | the answer |
| --- | --- | --- |
| Where does such a bell hang? | On an iron arm by the hearth, just above head height, with a cord. | yes |
| Who hears it? | Kitchen and yard, not the whole castle: about 40 m. The message reaches everyone. | yes |
| How long does it ring? | A few seconds, then it stops by itself. | yes |
| Two at once? | The second is told that it is already ringing. | yes |

**Your part is what a checker can't know.** You know how a bell is rung, how a horse is fed, how a game is played. In the first trial of this kit the AI hung a chapel bell indoors on a bracket. It passed every check; only a person
could say that chapel bells hang outside, high up, where the sound carries.

It should also say now if part of your idea can't be done yet, and what you would lose. Ask, if it doesn't.

## 3. It makes a first version

A few minutes, without you. It copies the starter (`js/activities/lantern`) and writes four small files:

- **`manifest.json`**: the title, and where it stands. The supper bell is `"in": "kitchens", "at": [4.5, 11], "yaw": 180`: against the south wall, facing into the room.
- **`objects.json`**: what it looks like (a wooden plate, an iron arm, a brass bell shaped as on a potter's wheel, a cord), how it swings and sounds, and the words on its card.
- **`supper-bell.act`**: what happens. You can read this one, and it is worth doing:

  ```
  when visitor taps bell
    need bell is not ringing else say "The bell is already ringing"
    visitor: play "pull the cord" at bell.cord
      on "touch"
        set bell.ringer = visitor.name
        set bell.ringing = yes for 6 seconds
        set bell.ready = yes for 10 minutes

  when a bell.ringing becomes yes
    announce "{bell.ringer} rings for supper"
  ```

- **`tests.json`**: two pretend visitors, Ann and Bea, and what must be so after what they do.

Then it runs the checker, which on our first try said:

```
supper-bell: 1 thing to put right
  - test "everyone is called, and it ends by itself": step 3: Bea heard no "bell"
```

The test had listened before any time had passed. The AI puts such things right by itself, until it says `ready`.

## 4. Look at the pictures

"Ready" means that it works, not that it is right. The AI now takes pictures: what the visitor sees, the hands close to, the view from the side, before and at four moments after. It should look at them first, mend what it finds,
and then show them to you. The first ones of the supper bell showed two faults in a package that had passed every check:

- **From their own eyes, the visitor saw only stones** while the bell rang above them: they were looking at the cord.
- **The bell swung, but its cord hung still**, and the hand had already let go.

So the visitor now keeps hold of the cord, which goes up and down with the bell, and sees themselves from the side while it rings:

![The visitor rings the bell, as they see it and close to](../docs/supper-bell.jpg)

Say what is wrong in your own words: "the bell is too small", "nobody would stand there", "she should look at it". You needn't know how it is mended. One or two things at a time are easier to get right than ten.

## 5. Try it yourself

Pictures don't move and can't be heard. The AI starts the server and gives you an address such as

    http://localhost:8770/scenery/scene-player.html?scene=castle&activities=draft:supper-bell

Go to it in the list of activities, tap, watch, listen. Then open the same address in a second window, as a second visitor: watch the one from the other, tap in both, walk away in the middle. Try it five times over: is it still
welcome the fifth time? If you have a phone or tablet to hand, try it there too.

Tell the AI what you saw, and go back to step 4. Two to four rounds are usual. Stop when it is good enough to show to others; they will notice things that neither of you did.

## 6. Hand it over

The folder is the whole activity. Whoever looks after the world reads it, tries it, and adds its name to `activities` in the world's `scene.json`. Pictures, models and sounds you brought need to be yours to give, or free to use: the AI
asks where each came from and writes it in the credits.

## Something of your own

Good first ideas have one thing, one act and an end: a sundial to read, a gate bell, a wishing well, a candle. Next, things to carry and fill (`js/activities/serving-ale`). Games with rules, such as chess, take real programming and a closer
review. People who walk about and answer, and movements of your own making, aren't in the kit yet; `notes/activity-guide.md` ends with a list.
