# Activity scripts: the language and what it means

Draft of 19 Dec 2026, brought up to date 26 Dec. Built and in use: candles, horses, chess and the starter run on it (`js/ascript`). To make an activity, start with `activity-guide.md`. This document will
later grow to cover activities as a whole: packages, objects, the workshop and review.

## 1. Introduction: what scripts are for

An **activity** is something visitors can do in a world: light a votive candle in the chapel, or feed the horses in the
stables. It arrives as a **package** that has been reviewed and approved, and a world chooses to add it. A package
holds four kinds of thing:

- **objects:** the things involved, such as a candle stand, an oat bin, a scoop or a horse. Each one describes its
  *properties* (a candle is lit or not), its *named points* (the wick, the place to stand), the *verbs* it can be asked
  to perform, and the *events* it reports;
- **clips:** movements made in the pose tool, such as "light candle", "scoop oats" or "pour oats", with *markers* for
  the moments that matter ("the flame touches the wick now");
- **scripts**, written in this language, which say what happens when;
- a **manifest** that lists them, with credits and licences.

Scripts are deliberately the smallest part. They say **when something happens, which steps follow**: a visitor taps a
horse, the visitor walks to it, the oats are poured, and the horse is fed for five minutes. Everything heavy is done by
the **host**, the code of the world that reviewers have already checked once:

| the script says | the host does |
| --- | --- |
| `visitor: walk to horse.shoulder` | finds a way around walls and partitions, and walks the avatar there |
| `visitor: play "pour oats" at horse.manger` | stands the figure in the right place, chooses the clip's variant, bends the arm to fit, and shows the movement to everyone |
| `set candle.lit = yes for 20 minutes` | tells the server; the candle burns for everyone, including those who join later, and goes out on time even with nobody there |
| `say "It has just been fed"` | shows the message to the visitor concerned |

So a script never draws, never computes a path or an angle, and never touches the network or the page. That is what
makes it short, safe to run inside the page, readable by a reviewer, and something Claude can write from a one-page
guide.

The language has two faces over one stored form. **Menus** build each line from the objects present, so a horse offers
only what horses do. **Text** is for people who prefer typing, and for Claude. Both are saved as the same checked tree
(JSON), and the editor always shows the text form of whatever was built.

## 2. A first look

Lighting a candle:

```
when visitor taps a candle
  need candle is not lit else say "That candle is already burning"
  visitor: walk to candle.stand-here
  visitor: play "light candle" at candle.wick
    on "touch"
      set candle.lit = yes for 20 minutes
  say "You light a candle"
```

Read it as a stage direction: when a visitor taps a candle, go on only if it isn't lit (else tell them so). The visitor
walks to the place to stand for that candle and plays the movement, aimed at its wick. At the moment marked "touch", the
candle becomes lit for 20 minutes.

## 3. How a script is written

### 3.1 Lines and blocks

- A script is a list of **handlers**, each starting with `when` at the left margin.
- A block is the lines indented under the line above it, as in Python. Indent with spaces (two by convention), the same
  amount throughout a block. Tabs at the start of a line are refused, with a message that says so, because their width
  differs between editors.
- **Only leading whitespace matters.** Indentation marks the blocks. Anywhere else in a line, any run of spaces or
  tabs counts as one space, so lining things up is a matter of style, never of meaning.
- One step per line. A line ending in `,` or with an open bracket continues on the next.
- A `need` line's `else` may also start the next line, indented under the `need`:

  ```
  need horse.fed is no
    else say "It has just been fed"
  ```

  This can't be confused with the `else` of an `if`, which is never indented under its own line.
- `#` starts a comment, to the end of the line.

### 3.2 Words and values

| kind | written | notes |
| --- | --- | --- |
| yes/no | `yes`, `no` | the only values a condition can test |
| number | `3`, `0.5`, `-2` | |
| text | `"Take a scoop first"` | double quotes; `{horse.name}` inside puts in a value |
| duration | `90 seconds`, `5 minutes`, `2 hours`, `1.5 s`, `20 min` | always with a unit |
| object | `horse`, `bin`, `visitor` | a name bound as in section 5 |
| point | `horse.shoulder`, `candle.wick` | a named point of an object; there are no raw coordinates |
| clip | `"light candle"` | a clip's name in the package, in quotes |
| list | `[1, 2, 3]`, `all horses` | always finite |

Names are made of letters, digits and hyphens, starting with a letter: `stand-here`, `fed`, `horse2`. So `a-b` is one
name, and subtracting needs spaces: `a - b`. Keywords are
lower case. A name that is also a keyword must be renamed; the checker says which.

## 4. Objects, as scripts see them

A package declares the **kinds** of object it uses and how many a world provides:

```
uses
  bin: one
  scoop: one
  horse: many
  stables: area
```

What each kind offers comes from its object description, made in the workshop (the format is in the plan). Every
object has these whatever its kind:

- properties `shown` (yes/no) and `name` (text);
- the events *tapped*, *someone comes near* and *someone leaves*.

**Figures** (visitors and stand-ins) also have these verbs:

```
walk to {where: point}
face {where: point}
play {clip} [variant {text}] [at {target: point}] [for {time: duration}]
hold {thing: object}
let go
put back {thing: object}
say {text}
```

**Animals** have `play {clip} [for {time: duration}]` and `face {where: point}`.

A package's own objects add what they declare, for example `scoop: put back` or a door's `open`.

A **property** declares its type, its starting value and who sees it (section 9):

```
candle.lit:   yes/no, starts no, seen by everyone
scoop.full:   yes/no, starts no, seen by holder
horse.eating: yes/no, starts no, seen by everyone
```

### 4.1 A rules box

Some packages have rules too intricate for a script, such as chess. A kind can then have a **rules box**, written once in
JavaScript and reviewed, that answers questions from the thing's properties and offers verbs that change them:

```
need board allows visitor.chosen to square        # with no else: the rules' own reason is said
board: move visitor.chosen to square
say "{board.turn} to move"
if board is in-check
```

A thing's card can offer buttons that are its events, by the visitor who presses them (`when board resigned by
visitor`). A property declared `held` belongs to whoever set it while they are here: the server clears it when they
leave, as a seat at a game. A figure's `name` is the name the others see. `visitor: look at <point>` turns to it and
tilts the eyes to it, as at a board on a table. `visitor: look down on <thing>` gives my view from above it (squared to its frame, my side at the
foot), held while I tap things in it, and back to my own eyes when said again, at any key, or when I walk off.

A question of one word reads like a property that no script can set. A question with slots is said in words after the
thing, its slots typed as a verb's are. A rules verb changes shared properties, so it can't be in a handler that runs in
every page.

**Cards that only their holder may see** can't be shared properties, which go to every page. They are asked of the server's dealer: a property with `dealt: true` is the table as this page may see it, and a verb
returns `{ dealer: [{ op, … }] }` in place of changes (`py/cards.py`; `js/activities/gin-rummy/` is the example).

## 5. Handlers and how names are bound

```
when <event> [while <condition>]
  <steps>
```

A script never has "the selected horse". Every name in a handler is bound in one of four ways, and the checker refuses
any other:

1. **By the `when` line, for that run only.** `when visitor taps a horse` binds `horse` to the horse that was tapped and
   `visitor` to the person who tapped it. Each tap starts a separate **run** with its own bindings, so eight horses fed
   by three visitors at once are three runs that don't mix. When two objects of one kind are needed, one is renamed:
   `when visitor taps a horse as h`. The article `a` or `an` is optional.
2. **A kind the world has once**, such as `bin`, can be used by name anywhere.
3. **A query, written out:** `nearest horse to visitor`, `first horse that is not fed`, `all horses`,
   `all horses where eating is yes`. "Nearest" is by straight-line distance across the floor; "first" and the order of
   `all` follow the order in which the world lists its objects. Ties go to the earlier in that order, so every page
   gets the same answer.
4. **A local in a block:** `let pile = horse.manger`, or the loop name in `for each`.

A kind declared `many` that is used unbound is an error: "`horse` here could be any of 8 horses: bind it in the `when`
line, or use `nearest horse to …`". Names are lexically scoped: a local belongs to its block, and a binding belongs to
its run. **Anything that must outlast a run is a property, never a variable** (section 8).

### 5.1 Events

| event | binds |
| --- | --- |
| `visitor taps a <kind> [as name]` | the visitor, the thing |
| `visitor comes near a <kind>` / `visitor leaves a <kind>` | the visitor, the thing |
| `visitor enters <area>` / `visitor leaves <area>` | the visitor |
| `a <kind> <declared event>`, e.g. `a door opens`, `a bell rings` | the thing, and `by` whoever caused it if anyone |
| `a <kind>.<property> becomes <value>` | the thing |
| `visitor joins` / `visitor goes` (arrives in or leaves the world) | the visitor |

Events are written with verbs in the present tense ("taps", "opens", "becomes"); states are written with `is`
(section 8). Declared events are named the same way.

## 6. Steps

| step | meaning |
| --- | --- |
| `who: <verb …>` | asks an object to act; **waits until it has finished** (section 7) |
| `need <condition> [else say <text>]` | goes on only if the condition holds; otherwise ends the run, saying the text to the visitor if given |
| `set <thing>.<property> = <value> [for <duration> \| until <event>]` | changes a property; with a lifetime it returns to its starting value afterwards |
| `let <name> = <value>` | a local name for the rest of the block |
| `if <condition>` / `else if <condition>` / `else` | the usual choice; blocks under each |
| `for each <name> in <list> [where <condition>]` | once per item; lists are finite, so it ends |
| `repeat <number> times` | a fixed number of times |
| `wait <duration>` or `wait until <event>` | pauses this run only |
| `together` | each line or block under it starts at once; it ends when all have ended, and if one fails the others are stopped |
| `on "<marker>"` | under a `play` line: runs when the clip reaches that marker, while the clip goes on (only `set` and `say`, which take no time); the line after the `play` waits for it, so a refused `set` stops the run there (26 Dec) |
| `say <text>` | a message to the visitor of this run (in `becomes` handlers, to no one; see section 9) |
| `announce <text>` | a message to every visitor: only in `becomes` handlers, which run in every page; not to those who come more than 10 s later (26 Dec) |
| `stop` | ends the run quietly |
| `finally` | at the end of a handler or procedure: always runs when it ends, however it ends |
| `<procedure's words>` | runs one of the script's procedures (6.1) with the things given in its words, then goes on |

There is no general loop (no `while`), no functions that return values, no classes, no network, no page and no wall
clock. New abilities arrive as verbs on objects, not as new syntax.

### 6.1 Procedures

Steps that two handlers share can be written once, as a procedure (Dave, 19 Dec: "Add support for procedures"). A
procedure starts with `to`, at the left like a `when` line; its name is ordinary words, and each `a <kind>` in them is a
thing it is given, named after its kind:

```
to light a candle
  visitor: walk to candle.stand-here
  visitor: hold stand.taper
  visitor: play "light candle" at candle.wick
    on "touch"
      set candle.lit = yes for 20 minutes
  finally
    visitor: put back stand.taper

when visitor taps a candle
  need candle is not lit else say "That candle is already burning"
  light candle

when visitor taps stand
  light first candle that is not lit
```

A step calls it in the same words with the things in place: `light candle`, or `light first candle that is not lit`.
Words and things are matched as verbs are (7): the checker finds the one procedure the line fits, or says why none does.
Two things of one kind need a name of their own: `to swap a candle and a candle as other`.

- **The same run.** A procedure is part of the run that calls it: it sees the run's roles (`visitor`) and the things it
  is given, and nothing else of the caller's (no `let` names). A `need` that fails or a `stop` inside it ends the whole
  run, as it would in the handler.
- **Its own `finally`.** Like a handler's, it always runs when the procedure ends, however it ends, even if the run is
  stopped meanwhile; the run then goes on stopping. So a procedure that picks something up can always put it back.
- **No recursion, no values back.** A procedure may call others written anywhere in the script, but never itself, even
  through others; the checker refuses that. It gives nothing back: what must outlast it is a property.
- **What it may do follows its callers.** A procedure that moves the visitor makes the handler that calls it a moving
  run (8.1). A `becomes` handler, which runs in every page, can call a procedure only if it neither speaks to nor moves
  a visitor and sets only page properties; the checker names the line in the procedure that prevents it. A procedure
  can't go in an `on` block, which happens in an instant.
- **Names.** Its first word may not be one that starts a step (`set`, `say`, `need`…).

## 7. Verbs: syntax and meaning

A verb line is `who: words with slots`. Each kind declares its verbs as patterns with typed slots, for example
`walk to {where: point}` or `play {clip} [variant {text}] [at {target: point}]`, and the parser matches the line
against the verbs of whatever `who` is. Words in square brackets are optional. So:

```
visitor: walk to horse.gate
visitor: play "pour oats" at horse.manger
horse: play "eating" for 90 seconds
```

are all stored the same way. Matching is mechanical. Slots are typed, so `at` must be followed by a point and `for`
by a duration. A kind's patterns must not be able to match the same line two ways: the checker refuses such a
declaration when the object is made, not when a script uses it. So a line either matches exactly one verb or is an
error.

For example, these lines

```json
{ "do": "walk to", "who": "visitor", "args": { "where": ["horse", "gate"] } }
```

"Walk out of the bay" is therefore not a verb of its own. It is `walk to horse.gate`, where the stall gives the horse
the named point `gate`.

What a verb **means** is defined by its implementation in the host, written in JavaScript by us and reviewed once. Each
verb has a short contract with three parts:

- **when it ends:** `walk to` ends on arrival; `play` ends when the clip ends;
- **how it can fail:** "no way there", the visitor pressing a key or tapping elsewhere, or the target being taken by
  someone else;
- **what others see:** the avatar walking and the clip played, as now.

A verb line waits for its verb to end. If the verb fails, the run stops at that line, its `finally` runs, and the
visitor is told why, from a fixed message for each kind of failure ("There's no way through to the horse from here").
Verb errors are therefore not something a script has to handle itself.

## 8. Events and states

The two are kept apart, because "horse is tapped and scoop is full" reads as if both were lasting conditions.

- **An event is an instant.** It has no duration, so nothing ever has to cancel it. A tap is used up by the run it
  starts.
- **A state is a property with a value over time**, tested with `is`: `scoop.full is yes`.
- **A `when` line names exactly one event.** It may add a guard on the states *at that instant*:

  ```
  when visitor taps a horse while visitor holds scoop and scoop.full is yes
  ```

  If the guard is false nothing happens, without a word. `need … else say …` is the same check, made inside the steps,
  and tells the visitor why.
- **A state becomes an event only through `becomes`.** `when a horse.eating becomes yes` fires once, at the change.
  There is no handler that fires *while* something is true.

A state that must last, such as "the horse this visitor chose", is an explicit property with an explicit lifetime:

```
set visitor.chosen = horse until visitor leaves stables
```

Lifetimes are `for <duration>`, `until <event>`, or none (it lasts until set again or the package is removed from the
world). A property with a lifetime returns to its starting value when the lifetime ends, and that change is itself a
`becomes` event. A page that joins late sees a `becomes` for each shared property not at its starting value, so it
catches up with what is so (a horse already eating starts eating there too).

### 8.1 Runs

These rules are the same for every activity, so that no script has to manage them itself:

- **One avatar-moving run per visitor.** A run that uses a verb on a visitor *moves* them. If the same visitor starts
  another such run, for example by tapping a second horse, the first is stopped: its `finally` runs (the scoop goes
  back), and then the new run starts. A handler can begin with `if visitor is busy` to refuse instead.
- **The visitor is in charge.** Any key or tap of their own stops the run that is moving them, through `finally`.
  Leaving an area is an ordinary event that scripts can react to.
- **A step budget.** A run may take at most 10,000 steps between waits (verbs and `wait` don't count). Beyond that it is
  stopped, `finally` runs, and the author is told which line looped. With no general loop, this happens only with large
  nested `for each` loops.
- **Order.** Events are queued and handled one at a time in arrival order. Within one event, handlers run in the order
  they are written.

## 9. Sharing between visitors

Every property says who sees it:

- `everyone`: shared through the server (a candle is lit, a horse has been fed);
- `holder`: belongs to the visitor holding the thing (my scoop is full);
- `page`: one page only (decoration).

- **The steps run once**, in the page of the visitor whose event started the run. Others see that avatar move, as now.
- **A `set` on an `everyone` property is checked by the server.** It carries the version of every shared property that
  the run's `while` and `need` lines tested. If someone else changed one of them first, the server refuses the `set`,
  and the run stops as if that `need` had failed: the visitor gets its `else` text, or "Someone got there first", and
  `finally` runs. Two visitors lighting the same candle in the same instant can't both succeed. The server needs no
  knowledge of any activity's rules to do this.
- **`becomes` handlers run in every page**, so that everyone sees the horse eat. They may therefore only change what is
  *shown*: animals' clips, `page` properties and parts shown or hidden. They may not set `everyone` properties or move
  visitors, or ten pages would each make the change. The checker enforces this.
- **Lifetimes are stored as end times by the server's clock.** A visitor who joins late sees the right state, and it
  ends on time even with nobody there.

## 10. Conditions and arithmetic

From the loosest binding to the tightest:

| level | operators |
| --- | --- |
| 1 | `or` |
| 2 | `and` |
| 3 | `not` |
| 4 | `is`, `is not`, `at most`, `at least`, `<`, `>`, `in`, `holds` |
| 5 | `+`, `-` |
| 6 | `*`, `/` |
| 7 | unary `-` |
| 8 | `.` (property or point), `( )` brackets, lists `[a, b]`, queries |

Everything can be typed on an ordinary keyboard. Novices use the words; programmers and Claude may also type the
symbols on the right, which are stored the same way. The editor always shows the word form.

| meaning | word form | also accepted |
| --- | --- | --- |
| equal | `is` | `=` (in a test; after `set`, `=` gives a value) |
| not equal | `is not` | `!=` |
| less, more | `<`, `>` | |
| at most, at least | `at most`, `at least` | `<=`, `>=` |

A `≠` pasted from elsewhere is read too, and shown as `is not`.

Rules that keep novices out of the usual traps:

- **No truthiness.** Only yes/no values can be tested. `need horse.fed` is an error; write `need horse is fed` (10.1)
  or `need horse.fed is yes`.
- **No mixing `and` with `or` without brackets.** `a and b or c` is an error that offers both `(a and b) or c` and
  `a and (b or c)`.
- **No English shortcuts.** `x is a or b` is an error that suggests `x is a or x is b`, or `x in [a, b]`. Comparisons
  don't chain: `1 < x < 3` is an error.
- `and` and `or` stop as soon as the answer is known.
- `visitor holds scoop` is yes when that figure holds that object.
- `any of <list> where <condition>` and `every of <list> where <condition>` are yes/no; `count of <list> [where …]` is a
  number. Section 10.1 has shorter ways to say most of these. `nothing` is the value of an object property that is not
  set: test it with `is nothing`.
- Numbers compare with numbers, durations with durations and text with text. A mixed comparison is an error, not a
  conversion.
- Dividing by zero stops the run (with `finally`) and tells the author the line.

### 10.1 Saying it in words

Dave, 19 Dec: "Are there simpler, easier to understand ways to say all candles are lit as a condition, given that "any
of all candles where lit is no" is a little hard to understand?" A yes/no property can be said as a word, and a
condition about every thing of a kind can be said as in English:

| in words | means |
| --- | --- |
| `candle is lit`, `horse is not fed` | `candle.lit is yes`, `horse.fed is no` |
| `every candle is lit` | every candle's `lit` is yes |
| `some candle is not lit` | at least one candle's `lit` is no |
| `no candle is lit` | not one candle's `lit` is yes |
| `some of candle.passed-over is lit` | the same, over a list rather than a whole kind |
| `first candle that is not lit` | the first candle, in the fixed order (5), whose `lit` is no |
| `all candles that are lit`, `count of all candles that are lit` | the list of those, and how many |
| `random candle that is not lit`, `random of candle.passed-over` | one of those, each as likely (10.2) |

So the stand reads:

```
when visitor taps stand
  need some candle is not lit else say "All the candles are burning"
  light first candle that is not lit
```

These are the same conditions as the longer forms, computed the same way; the editor shows them as they were written.
They keep the rules above:

- **Only yes/no properties.** `lit` must be a yes/no property of a candle: `candle is row` is an error that offers
  `candle.row is …`. Anything else is still written with `where`: `some candle where row is "front" and lit is yes`.
- **No truthiness.** `candle is lit` is the property compared with yes, said in words; `need candle.lit` is still an
  error.
- **Plain names win.** In `x is y`, a name the run knows (a `let`, a bound thing) is compared as itself; only otherwise is
  `y` read as a property of `x`.
- `some`, `every` and `no` need `is` or `where` after the kind: `some candle lit` is an error that says so. `no` alone
  is still the value no (`horse.fed is no`).

### 10.2 Random choices

`random candle that is not lit` (or `random horse where …`, `random of <list> …`) chooses one of the things that fit,
each as likely, or `nothing` if none does (Dave, 19 Dec: "It would make activities feel more natural if the script could
randomly select a candle that is not lit"). The stand uses it:

```
when visitor taps stand
  need some candle is not lit else say "All the candles are burning"
  light random candle that is not lit
```

**Pages don't diverge.** A run's steps happen once, in the page of the visitor whose event started it (section 9). The
choice is made there; other pages see only what it leads to, a shared property (`c7.lit` becomes yes), as they see the
avatar walk. Two visitors tapping the stand at once now usually choose different candles; if they choose the same one,
the server's version check lets only one light it.

**In handlers that run in every page, the same choice everywhere.** A `becomes` handler runs in every page, so a plain
random choice there would differ from page to page (ten pages, ten different clips). There the numbers come instead from
the shared change itself, as below, so every page, including one that joins later, makes the same choice.

**The numbers come from the host,** so tests and the workshop's "Try it" can fix them and get the same run every time.

#### The same choice in every page

Dave, 19 Dec: "consider how we can ensure random choices are the same for every client for the becomes handler, allowing
for clients to join and leave at arbitrary moments"; "Same random everywhere". Built so, with no change to the server:

1. **A seed every page already agrees on.** Every `becomes` from a shared property comes from an entry the server
   stamped: its key (`h4.eating`), its value, and the server's time `t`. A lifetime's end is the server's end time
   `until`, also known to every page. The seed is a hash of the package's id, the key, the value and that time.
2. **A draw for each place in the script.** The n-th draw made by a given line of the run is a hash of the seed, the line
   and n, turned into a number from 0 to 1. Draws are tied to their place in the script rather than counted through the
   run, so a branch taken differently can't shift the draws after it.
3. **Joining late.** A page that joins catches up with a `becomes` for each shared property not at its starting value
   (section 8), carrying the same entry and time, so it makes the same choice as pages that saw it happen. Leaving needs
   nothing: no page holds anything others depend on.
4. **One rule for authors.** A handler that runs in every page and chooses at random may test only what every page sees
   alike: shared and fixed properties, not `page` or `holder` ones (a holder's scoop is full only in their page). The
   checker refuses the others there, naming the property, and through any procedure the handler calls. A `while` in such
   a handler can't choose at random: it is tested before the run, and its draws would have no seed.
5. **Where in the clip.** A clip played by such a handler starts at the time of the change, not when the page heard of
   it: a page that joins 18 seconds into a horse's eating shows it 18 seconds in, and a `for` lasts until the same moment
   in every page (`head low` for 20 seconds from when the eating ended, by the server's clock).

A change made by a page's own property (no server stamp) uses the page's own random numbers; it is seen by that page
alone anyway.

A choice that must also outlast the moment, or be seen by the script later, is better made in the visitor's run and
shared: `set horse.mood = random of ["calm", "restless"] for 5 minutes`.

## 11. Clips fitted to their place

The interpreter never changes a clip. `visitor: play "light candle" at candle.wick` hands the host a clip and a target
point, and the host fits one to the other. It uses data stored with the clip in the pose tool, so no person or AI is
needed when the activity runs:

1. **Contact.** A marker on the clip says what touches what, and when: "touch: the taper's tip reaches the target".
   The pose tool records where the target was when the clip was made. A marker may instead be a time into the clip
   (Dave's "pour oats": the oats fall from 0.95 s), for clips played as they were made, from where they were made. Such
   markers are the clip's **events**, placed on a lane under its poses in the pose tool and kept with it in the library;
   `on "pour"` runs at the event called "pour". An event can be a **contact** (a hand, or the held thing's tip,
   arriving): the tool records where it was from where the figure starts, and the figure is stood so that it lands on
   the target, facing the way the variant says.
2. **Where to stand.** The host stands the figure so that the target lies where it did in the recording. The candles
   already do this in code: the same place relative to each candle in a row.
3. **Variants.** One clip name may have several recordings, each tagged with what it was made for: "front row", "back
   row", "over lit candles". The host measures where the target lies relative to where the figure will stand, and picks
   the variant whose recorded target was nearest to that, by plain distance. If two are within a set distance of each
   other, it blends them, weighted by nearness. A script names a variant only where the host can't tell by position,
   using `variant "over"`. A variant may also say which way it can **slide**: the candles' movements fit anywhere along
   their row, so the distance leaves out the position along the row, and the row's height and depth choose the variant.
4. **Correction.** Any small remaining offset is taken up by bending the arm (inverse kinematics), or the neck for an
   animal, blended in around the contact marker. The horse's head turned to its oats (`bendClip` in `scenes/castle/parts/horses.js`) is
   a hand-made case of this step. It becomes general through one "reach chain" declared for each skeleton.

Bending looks right only for a few centimetres. Each clip has a limit, 5 cm unless set otherwise in the pose tool. Within
it the host bends; beyond it the host still plays the clip as near as it can, and the workshop's "Try it" checks say so ("the back row lies
14 cm beyond this clip: make a variant for it"). A person then records a variant in the pose tool. Clips are adapted
while the activity is being *made*, never by writing code.

## 12. Errors

The checker reads a script as soon as it changes, and says what would have been right. That serves novices and Claude
alike, which corrects itself well when told exactly what is wrong:

- "A horse has no verb *feed*. It has *play*, *face*."
- "`horse` here could be any of 8 horses: bind it in the `when` line, or use `nearest horse to …`."
- "The clip "pour oats" has no marker "tip". It has "pour", "end"."
- "`need horse.fed`: `fed` is yes/no, so write `horse.fed is yes` or `horse.fed is no`."
- "This handler runs in every page (it starts with `becomes`), so it can't set `horse.fed`, which everyone sees."

## 13. Examples

### 13.1 The votive candles

```
uses
  stand: one
  taper: one
  candle: many                    # 12, in two rows; each has the points wick and stand-here

to light a candle
  visitor: walk to candle.stand-here
  visitor: hold stand.taper
  # the arm passes low over the candles to the right of a front-row candle
  if some of candle.passed-over is lit
    visitor: play "light candle" variant "over" at candle.wick
      on "touch"
        set candle.lit = yes for 20 minutes
  else
    visitor: play "light candle" at candle.wick
      on "touch"
        set candle.lit = yes for 20 minutes
  say "You light a candle"
  finally
    visitor: put back stand.taper

when visitor taps a candle
  need candle is not lit else say "That candle is already burning"
  light candle

# the stand: the first candle not burning
when visitor taps stand
  need some candle is not lit else say "All the candles are burning"
  light first candle that is not lit
```

This is `js/activities/candles-script/candles.act`, as it runs in the castle.

The front and back rows need no code: the host picks the clip's variant recorded for each row (section 11).
`passed-over` is a list property that the stand gives each candle. It is data, set when the stand is made (here, the
candles to the right of each front-row candle), not something worked out at run time.

`walk to` brings the visitor near. `play … at` then takes the last short step into the exact place the clip needs, as
the candles do now. So `stand-here` need only be roughly right, and one point per row would do.

### 13.2 Feeding the horses

```
uses
  bin: one
  scoop: one                      # the point grip; the property full (seen by holder)
  horse: many                     # 8; the points shoulder, manger, gate, behind-left
  stables: area

when visitor taps bin
  need not (visitor holds scoop) else say "You already have a scoop"
  visitor: walk to bin.stand-here
  visitor: play "scoop oats" at bin.oats
    on "grip"
      visitor: hold scoop
    on "full"
      set scoop.full = yes
  say "Now tap a horse to give it the oats"

when visitor taps a horse
  need visitor holds scoop and scoop is full else say "Take a scoop of oats from the bin first"
  need horse is not fed else say "It has just been fed"
  visitor: walk to horse.shoulder
  visitor: play "pour oats" at horse.manger
    on "pour"
      set scoop.full = no
      set horse.fed = yes for 5 minutes
      set horse.eating = yes for 90 seconds
  visitor: walk to horse.gate
  visitor: walk to horse.behind-left
  visitor: face horse.manger
  finally
    visitor: put back scoop
```

(`visitor: hold scoop` inside `on "grip"` is the one exception to "`on` blocks take no time": `hold` is instantaneous.
The checker knows which verbs are.)

The horse's side runs in every page:

```
when a horse.eating becomes yes
  horse: play "eating" at horse.manger        # the neck bent to the pile (section 11)

when a horse.eating becomes no
  horse: play "head low" for 20 seconds
```

How the rules play out:

- **Two visitors, two horses:** two runs, each with its own `horse` and `visitor`.
- **A visitor taps a second horse mid-way:** the first run stops, `finally` puts the scoop back, and the new run's
  `need` then says "Take a scoop of oats from the bin first".
- **Two visitors pour for one horse in the same instant:** the server accepts the first `set horse.fed`, and the
  second visitor hears "It has just been fed".
- **Someone arrives two minutes later:** they see the horse eating, because `eating` ends at a time the server knows.

### 13.3 A choice that lasts

A groom asks the visitor to choose a horse, then to bring its saddle from the tack room:

```
when visitor taps a horse while visitor.chosen is nothing
  set visitor.chosen = horse until visitor leaves stables
  say "Fetch {horse.name}'s saddle from the tack room"

when visitor taps a saddle
  need visitor.chosen is not nothing else say "Choose a horse first"
  need saddle.for is visitor.chosen else say "That saddle belongs to {saddle.for.name}"
  visitor: hold saddle
```

`nothing` is the starting value of an object-valued property. The choice is a property with a lifetime, and isn't
remembered by any variable.

### 13.4 Steps at the same time

Two visitors' figures, or a figure and an animal, can move at once:

```
  together
    visitor: play "pour oats" at horse.manger
    horse: play "eat" for 6 seconds
```

A thing that isn't a figure has no clips to play. A bell swings because a property says so: `set bell.ringing = yes for 6 seconds`, and its part in
`objects.json` has `"swing": { "while": "ringing", … }`. Every page then swings it alike. The whole of it is in `js/activities/chapel-bell`.

## 14. The grammar in brief

```
script     := uses? (handler | procedure)*
uses       := "uses" NEWLINE INDENT (name ":" ("one" | "many" | "area") NEWLINE)+ DEDENT
handler    := "when" event ("while" cond)? NEWLINE block
event      := who "taps" thing | who ("comes near" | "leaves") thing | who ("enters" | "leaves") name
            | thing name+ | thing "." name "becomes" expr | who ("joins" | "goes")
thing      := ("a" | "an")? name ("as" name)?
procedure  := "to" (name | ("a" | "an") name ("as" name)?)+ NEWLINE block
block      := INDENT step+ ("finally" NEWLINE block)? DEDENT
step       := verbline | need | set | let | if | foreach | repeat | wait | together | say | "stop" | call
call       := words-matching-one-procedure's-name NEWLINE
verbline   := name ":" words-matching-a-declared-pattern NEWLINE (INDENT on+ DEDENT)?
on         := "on" TEXT NEWLINE block
need       := "need" cond ((NEWLINE INDENT)? "else" "say" expr)? NEWLINE
set        := "set" ref "=" expr ("for" duration | "until" event)? NEWLINE
let        := "let" name "=" expr NEWLINE
if         := "if" cond NEWLINE block ("else if" cond NEWLINE block)* ("else" NEWLINE block)?
foreach    := "for each" name "in" expr ("where" cond)? NEWLINE block
repeat     := "repeat" expr "times" NEWLINE block
wait       := "wait" (duration | "until" event) NEWLINE
together   := "together" NEWLINE block
say        := "say" expr NEWLINE
cond       := expr                          (must be yes/no)
expr       := or-level, with the precedence of section 10
quantified := ("some" | "every" | "no") (name | "of" expr) such      (10.1)
such       := "is" "not"? name | "where" cond
query      := "random" (name | "of" expr) (("that" ("is" | "are") "not"? name) | "where" cond)?
            | "first" name (("that" "is" "not"? name) | "where" cond)?
            | "all" name (("that" "are" "not"? name) | "where" cond)? | "nearest" name "to" expr
ref        := name ("." name)*
```

## 15. Computed without an AI

Everything in this document is computed by ordinary code: the interpreter, the checker and the host. No language model
is needed to run, check or share a script. Claude helps only when an activity is being *made*, if the author wants it
to (writing a draft or fixing an error), and that comes later.

| part | how it is computed |
| --- | --- |
| reading a script | a fixed grammar (section 14). Verb lines are matched against declared patterns with typed slots, and declarations that could match two ways are refused (section 7) |
| binding names | from the event, from kinds the world has once, from queries with fixed order and tie-breaks, and from locals (section 5) |
| conditions | yes/no, number, duration, text and object values, with the precedence of section 10. No truthiness and no mixed types, so every condition has exactly one meaning |
| `holds`, `is busy`, `is nothing` | what the host already records: which figure holds which object, and which visitor has an avatar-moving run |
| `walk to` | the world's walkable floor and a path search, as now; it ends on arrival or fails with "no way there" |
| `play … at` | where to stand from the clip's recording; the variant by distance; the remainder by IK within the clip's limit (section 11), all geometry |
| `on "marker"` | times stored with the clip, set in the pose tool |
| `set … for`, `until` | an end time by the server's clock, or an event; checked against versions by the server (section 9) |
| messages | the author's own `say` text with values put in, and fixed host messages for failures |
| checker errors | made from the declarations: the verbs, markers and properties an object actually has, the nearest spelling, and fixed patterns for the known traps (section 12) |
| list properties and points (`passed-over`, `stand-here`) | data set when the object is made, in the workshop |

The same script and the same events give the same steps in every page and, later, on the server. That is also what
makes an activity reviewable: a reviewer can know what it will do without trusting a model's judgement.

## 16. Open questions

- `announce` reaches everyone in the world (26 Dec). Should there be one for those nearby only?
- Some objects are better described by their positions than by named points (twelve candles in a row). The stand could
  generate the points, or the workshop could place them in a row in one go.
- Are figures that decide for themselves (a groom who notices a hungry horse) a later layer using the same verbs, as the
  plan suggests?
