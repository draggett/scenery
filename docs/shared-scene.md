# Shared figures: one scene for everyone (design, 5 Dec 2026)

Dave, 5 Dec: the figures that aren't logged-in users (walkers, sitters, dancers) should move in step in
every user's view. Admins ("admin") set the parameters for walkers, sitters and dancers. Guests ("guest")
control only their own avatar. The server holds the scene's manifest. How practical is this, and how can it
be done without burdening the server?

## The rule

Dave, 5 Dec: "In essence all users should see the same changes to the world state."

- **World state is the same for everyone.** Anything that is part of the world appears identically in
  every view, including to people who arrive later:
  - **People:** where each user and figure is, what they are doing and how far into it they are.
  - **Objects:** doors and chairs, and anything movable added later.
  - **Lighting:** the room lights. Dave, 5 Dec: they are part of the world state. Users will need a way to
    switch them on and off in the world, perhaps a switch by each room's door, shared like doors. This is
    low priority, after the other work. Until then the per-viewer checkbox stays.
- **Each person's own view stays theirs:**
  - the camera and how they move it;
  - exposure, smog, roofs and upper floors, seat markers;
  - their music and voice volume, and their panel layout;
  - the light strand-hair option for slow devices;
  - cosmetic motion nobody else could check: skirt and hair swing, glances at them.
- **Who may change what:**
  - Guests change the world only through their own avatar: walking, sitting (which moves chairs) and
    opening doors.
  - Admins also change the figures: walkers, sitters and dancers.
  - Every change goes through the server, which orders the changes and keeps the current state for late
    joiners.

### What is shared today (checked 5 Dec)

| world state | shared? |
| --- | --- |
| users' avatars: position, facing, speed, face, seat, sitting or standing sequence | yes (`state`) |
| users' looks: body, face shape, hair, glasses, skin, eyes, photos if shared | yes (`hello`) |
| chairs, as people sit and get up | yes (computed from each sitter's `s`) |
| chat | yes |
| doors | no: local only |
| dancers | yes, since step 2: played from the shared dance record on the shared clock |
| dance music | yes: follows the dancers |
| walkers, sitters (figures) | no: each browser runs its own |
| room lights | no: a per-viewer checkbox for now; to become world state, switched by users (low priority) |

## Where things stand

- `py/serve.py` relays the users' own state (hello, then `state` about 15 times a second) and chat. It
  simulates nothing and stores no scene state.
- Every browser runs its own walkers, sitters and dancers, so each view is different:
  - **Random choices:** `Math.random` sets the walkers' start places and clocks, the sitters' and dancers'
    bodies, the order they arrive and leave in, the sitters' glances, and the dance shuffle.
  - **Local clocks:** each page starts its clock when it loads, so the same figure is at a different point
    in each view.
  - **Giving way to people:** walkers give way to the viewer and to peers (`whoIsAbout` → `Walker.avoid`).
    Each browser sees the people at slightly different places and times, so even with the same seed and
    clock the walkers' paths drift apart. Once they do, the differences grow.
- **Logins:** Caddy has a single basic-auth login, `guest`. The server can't tell one kind of user from
  another.

## The idea: send the rules, not the motion

Don't stream the figures' positions. Every browser already has everything needed to move them:
- the site, the routes and the clips;
- the walking, seating and dancing code.

What differs between browsers is only the inputs. So the server holds a small **manifest**, and every
browser computes each figure as a function of the manifest and a shared clock:

    position, pose = f(manifest, figure, serverTime)

- **The manifest** (a few kB of JSON, stored on the server in a file per scene so it survives restarts):
  - a version number;
  - a seed;
  - and for each population, its parameters and the server time it started. For example:

        walkers: { n: 8, seed, t0 }
        groups:  [{ id, seats, n, seed, t0 }]
        dance:   { floor, n, dance, layout, timing, seed, t0, leaving? }

- **The shared clock:** the server puts its time in the welcome message and answers an occasional ping.
  Each browser keeps an offset from the ping with the shortest round trip (as NTP does). That's accurate to
  a few tens of milliseconds, which is far finer than anyone could notice in a walk.
- **Seeded randomness:** every choice that should be shared comes from a small seeded generator
  (mulberry32, a few lines) keyed by (manifest seed, figure, purpose), never from `Math.random`. Choices
  that only one person sees can stay random: skirt and hair motion, glances made at me, my own name.

**The server's work:**
- check that a manifest change came from an admin;
- stamp it with its time and a new version, save it, and send it to everyone (about 1 kB per change);
- answer pings.

That's all. It sends no per-frame traffic for the figures and simulates nothing. The load grows with how
often admins change things, not with the number of figures or frames. Late joiners get the manifest in the
welcome message and see the scene exactly as it is now, because "now" is just a value of t.

## The hard part: making each figure a function of time

This is where the work is. It's practical because of how the current code already moves things:

- **Walkers:** each one moves along a closed loop at its clip's own speed, so its place on the loop is
  closed-form: s = s0 + v·(t − t0), wrapped round the loop. The clip's phase is (t − t0) modulo the clip's
  length.
  - **Giving way to each other:** they pass each other at times that can be worked out in advance. On a
    loop, two walkers at constant speeds meet at predictable times, and crossings between loops can be
    found the same way. Each pass becomes a smooth sideways offset, a function of time centred on the
    meeting, much like the Avoider's eased side-step. It's still closed-form, so it can't drift.
  - **Giving way to people:** this must not change the shared timeline. It becomes a local, cosmetic
    offset in each browser: a walker steps aside for a person and then eases back to its shared track.
    Everyone sees the same walkers on the same tracks, plus small side-steps around the people near them.
    Alternatively, figures never give way to users, and users (who already have their own Avoider) give
    way to the figures. I'd start with the local side-step; it looks more natural.
- **Sitters:**
  - **Who sits where:** the bodies and seats come from the seed.
  - **Arriving and leaving:** the order and staggered start times come from the seed and t0. Each
    walk-in route is computed once from the nav map, which is the same in every browser.
  - **Conversation:** who speaks when and where they look comes from a seeded timeline (for example, a
    sequence of turns generated from the seed and indexed by time).
  - **Seats:** the manifest says which seats the figures hold. When a guest wants one of those seats,
    the server decides: either the seat is shown as taken, or the figure gets up. That's a manifest change
    the server makes itself, one message.
- **Dancers:** already close.
  - Starting is an event at t0. The walk-in, the wait until all are in place, and the dance phase all
    follow from t0 and fixed durations.
  - The shuffle uses the seed, and the offset timing (dancer i starts 2i s behind the one before) is
    already a function of time.
  - A change by the admin is a new manifest version with a new t0. The pause-then-restart that happens
    now then plays the same way in every browser.
  - The music follows from which dance is on and when.
- **Chairs moved by people are already shared.** A chair moves only as someone sits down at it or gets up
  from it. Each user's `state` message carries their seat and their sitting or standing sequence (`s`: the
  seat name, and while moving, the kind, the time into it, the side and the chair back). Every browser
  works out each chair's position from that (`updateChairs`), for peers as well as for me.
- **Doors are not shared yet** (checked 5 Dec): opening or closing a door changes it only in my own
  browser. They should become part of the shared state:
  - **The message:** a `door` message (door id, open or shut). Any user may send one, guests included,
    since opening a door is part of moving their own avatar.
  - **The server:** keeps each door's current state in its small scene state, sends the change to
    everyone, and includes all door states in the welcome message for late joiners.
  - **The page:** swings the door as it does now. Two people moving the same door at once is settled by
    the server's order: the last message wins.
  - **The figures:** their routes already plan around open doors (`movingObstacles`), so sharing doors
    keeps the figures' routes the same in every view too.

**Why closed-form, and not every browser stepping the same simulation (lockstep):**
- `Math.sin`, `Math.exp` and the like aren't guaranteed to give identical results in V8 (Chrome) and
  JavaScriptCore (Safari on iPhones).
- In a stepped simulation where figures react to each other, those last-digit differences grow until the
  views visibly disagree.
- A function of t has nothing to grow, so tiny differences stay tiny.
- A late joiner would also have to replay everything since t0.

If some behaviour ever can't be made closed-form, the fallback is a re-anchor: every 30–60 s it snaps back
to a closed-form state. Or the admin's browser could send occasional keyframes (a few figures × a few bytes
× 1 Hz, relayed like user state).

## Admins and guests

- **Caddy:** add an `admin` login next to `guest`. Pass the authenticated user to the server as a request
  header (`header_up X-Role {http.auth.user.id}`). The server listens only on 127.0.0.1, behind Caddy, so
  it can trust that header. Running locally without Caddy, localhost counts as admin.
- **The server:** keeps each connection's role. It accepts `manifest` messages only from admins and
  answers others with a refusal. It tells each page its role in the welcome message.
- **The page:**
  - Guests see the walker, sitter and dance controls disabled, with the current settings shown.
  - Admin changes go to the server as a manifest change, and every page, including the admin's own, acts
    on the broadcast.
  - The `scenery.panel` settings kept in localStorage become the manifest for those controls. The others,
    such as the camera and music, stay local.
- If you want named admins later, Caddy can take several logins: one each, all with the admin role.

## How practical, and in what order

Practical, and light on the server: it stays a relay plus a small file and a clock. The cost is in the
page: converting the walkers, sitters and dancers from stepped simulations to functions of time. The
dancers are nearly there, the sitters are moderate work, and the walkers' passing schedule is the most
involved.

### Step 1: done (5 Dec)

- **Server** (`py/serve.py`):
  - The welcome carries the role, the server's time and the whole world.
  - `ping` is answered with `pong`.
  - `door` is open to anyone, sent to the others, and limited to 20 changes in 10 s.
  - `figures` is for admins only. It's checked, then each changed part is stamped with the server time
    and the change sent to everyone; anyone else gets `figures-refused`.
  - The world is kept in `world.json` beside `chat.jsonl` and is never served.
  - Roles come from Caddy's X-Role header (`deploy/Caddyfile`). With no header everyone is an admin.
    Locally everyone is an admin unless the page has `?role=guest`.
- **Page:**
  - `js/presence.js`: the clock (`serverNow()`, from the shortest-round-trip ping) and the role.
  - `scene-player.html`:
    - **The world:** `world`, `worldOf`, `onWorld`.
    - **Doors:** `applyDoors`, plus `syncDoors` in the frame loop. Every way of opening or shutting a door
      ends up there.
    - **Figures:** `changeFigures` → server → `applyFigures`. A page acts only on the world as it comes
      back, the admin's own page included. Not connected, the page works on its own as before.
    - **Guests:** `lockFigures` disables the controls.
- **Not yet:** the figures are still each page's own (random choices, local clocks), so the same settings
  give the same kind of scene but not the same motion. That's steps 2–4.
- **Known limitation:** a door changed while a tab is hidden goes out when the tab is next shown, because
  the frame loop that sends it is paused in hidden tabs.

### Step 2: done (5 Dec)

- **The record** (`py/serve.py` `World.dance`; the same rule in `scenes/park/parts/dance.js` `mergeDance` for a page on
  its own): `dance: {floor, seed, events: [{t, n, dance, layout, timing}], stop?}`.
  - The first event starts the dance. A change on the same floor while they dance appends an event
    (a restyle; at most 40, then a fresh record).
  - Stop sets `stop`; stop again clears it. A dance started while the last one is leaving starts a new
    record, and the old one (stopped) is kept as `danceGone` so its dancers still walk off in every view.
  - Admins still send the same small change (`{floor, n, dance, layout, timing}` or null); the server
    picks the seed and stamps the times.
- **The page** (`scenes/park/parts/dance.js` `buildTimeline`): every dancer is a list of segments (walk, turn, stand,
  dance) worked out from the record alone:
  - bodies, places, start jitter and the shuffle order come from the seed (mulberry32);
  - the walks are stepped once at a fixed 0.05 s along routes planned round the site only (not the
    chairs and doors as they are in one view), from and to the same way in (`groupExit`);
  - each frame shows the timeline at the shared clock (`presence.serverNow()`), so a page that comes in
    late sees them where everyone else does, in the middle of a walk or a dance.
  - Only the fades between clips and the skirts' swing are each page's own.
- **Tested** with two tabs (admin, and a guest joining late): identical timelines (bodies, segment
  times, walk end points, beats) through a start, a restyle to four in a line shuffled and offset, a
  repeat Dance, a stop, a new dance while leaving (`danceGone`), and a clear.

Suggested steps, each one testable with two browsers side by side:

1. **Clock and manifest plumbing:**
   - server time in the welcome message and pings;
   - a manifest stored per scene, versioned and broadcast;
   - roles from Caddy;
   - guest controls disabled.
2. **Dancers from the manifest:** seeded, from t0. They show the whole pipeline end to end.
   *1 Jan 2027* (Dave: "the walkers and sitters are different on each device"): walkers and sitters are the same people in the same places everywhere,
   drawn from the time each was set (`js/random.js` `rngOf`). Walkers keep to the shared clock, and a page that comes later walks the last quarter of an
   hour through first (`catchUp`): two browsers, one 11 s later, had them within 1 cm. Left: after a visitor has held a walker up, or past a quarter of an
   hour, a later page has them some way off (one page to lead, sending places about twice a second); the sitters' talk and comings in step.
3. **Sitters:** seeded seats and arrival, a conversation timeline, the server deciding seat conflicts.
4. **Walkers:** closed-form positions with scheduled passing, and local side-steps for people.
5. **Optional:** re-anchoring or admin keyframes, if anything still drifts.
6. **Later, low priority:** room lights as world state, with a way for users to switch them on and off.

## Doors close behind you (23 Dec)

Dave: "doors should close behind you after you pass though, but only if no one else is following behind you", and "only close the door
behind you if you had just opened it". `js/door-close.js`: the page that opened a door shuts it once its visitor is 1.15 m past, if that
is within 60 s; not while anybody is in the doorway or following. A door found open stays open. On unless "Doors close behind you"
is unticked. `node js/door-close.test.mjs`.

## A screen shared on a wall display (27 Dec)
Dave: "the meeting room has a wall mounted display at one end of the room. The aim is to allow participants to share their screens"; "we only need to share the screen with other participants in the meeting room".
- In the park's meeting room (café, upstairs) a tap on the display, standing or seated, brings the camera up to it with a card below: Share, Stop sharing, or Share mine instead when someone else is (one at a time, a new share takes over, as in the
  vocoder's meeting app). "View the room", a tap outside the display, the view button, Escape or walking off ends the close view; the share goes on, and a tap on the display brings it back.
- Which screen, window or tab: the browser's own chooser, with its pictures of them, tabs on a page of their own in Chrome and Edge. A web page may not list them or draw such a chooser itself; the vocoder's app uses the same one. Phones can look but not
  share: their browsers have no chooser.
- `js/wall-screen.js` (the picture on the wall, the card), `py/screens.py` (who is in the room, by where they stand and the site's plan; who shares; passes), `py/voices.py` (LiveKit, which carries it whichever way voices go). Each share is a LiveKit
  room with a name made for it. Only those in the meeting room are told of it and given a pass, good for a minute; who walks out is put out of it, and a sharer who walks out stops sharing.
- The one sharing a browser tab can scroll it from the display with the mouse wheel, up close, after "Scroll it from here" (the browser asks once): Chrome's Captured Surface Control, tabs only, in Chrome and its kin from version 136 on a computer. Windows and
  whole screens can't be scrolled this way: no browser lets a page do it. Asked to, the browser stays on this page when a share starts instead of going to the tab chosen.
- Up to 1920 by 1080 at 15 a second, text kept sharp; a tab's sound if its box is ticked. Another display: `"share": true` on a `screen` in site.json. Without a livekit-server (this Mac) only the sharer sees it, and the card says so.
- Tests: `py/test_screens.py`, `js/wall-screen.test.mjs`. Seen with three pages here and LiveKit on the server, with a drawn picture in place of the chooser's.

## Chairs and made-up people (27 Dec)
Dave: "I wasn't able to sit down by tapping on a chair". A seated group's chairs were theirs from the moment the world loaded, before they had walked in. Now one is taken only from when someone sits down in it: a person who takes, or is walking to, a chair one
of them is heading for keeps it, and they go to the nearest free one of their group (or off again, if there is none). A tap on a chair's back counts as one on the chair.
