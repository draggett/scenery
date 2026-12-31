# Keeping it fast, and room for more people

The techniques in use, what each gave, and what was given up for it. Unless it says otherwise, times are for a MacBook Air (M2), and pretend visitors stood in for real ones.

A picture 60 times a second leaves 16.7 ms for everything, 30 times leaves 33. Two things can use it up: **the graphics chip**, mostly by the number of pixels, and **the page's own program**, mostly by the number of people. They need different cures, so the first job is always to find out which.

**Find out first.** A tap on the FPS figure at the foot of the page opens a panel, and *Find the cause* switches things off in turn (people, resolution, face following) and names what is holding it back. *Send report* keeps the result on the server, which is how devices we don't own were mended.

## The picture

| technique | what it gave | what was given up |
| --- | --- | --- |
| **Fewer pixels when slow** (`js/pixel-pace.js`): watches frames and chip, draws 60 to 100% across, never under 0.8 million pixels, goes back up when there is room | a 14-million-pixel screen from 13-18 frames a second to 30 | softness. Off unless a world asks (`keepUp`) |
| **Rooms not in sight are left out**; a dark panel stands in a far open doorway | things drawn in a frame, castle: 277 to 26 with doors shut | a far lit room isn't seen through its door beyond 25 m |
| **Near things drawn first** | surfaces worked out for each pixel in the great hall: 3.4 to 1.4. Matters on AMD and Intel chips; Apple's hide the problem | nothing |
| **Solid surfaces have a program of their own**, without the test for holes that leaves and lace need, which stops a chip skipping what is hidden | 1.1-2.5 ms in the castle | more programs to prepare |
| **Noise worked out once** and looked up: moss, stains, meadow | 1.5-3.8 ms outdoors | 10 MB; the pattern repeats far away |
| **One sample a pixel in Safari**, where four cost four to eight times as much | the castle from 75 ms to 6-7 | leaf and hair edges are crisper than they should be |

### Compromises in the light

Real light bounces. Ours doesn't, and few people notice, for these reasons:

- **The sun is one light with one shadow map**, drawn again only when something moves. The shadow is looked up only where sun could fall. People cast shadows only near by.
- **Lamps and candles belong to their room.** A spot in a room is lit by that room's lights, nine at most, and by no others. Walls stop light because rooms do, not because anything is traced. Lamps cast no shadows.
- **Flicker is worked out once for each light in a frame**, not at each pixel.
- **No bounced light**: each room has a plain level of its own instead.
- Lights were **not** baked into the walls, though it would be faster: each candle's own flicker, and candles that visitors light, would be lost.

## People

People cost the page's program, not the chip: 60 guests added 2 ms of drawing, but 40 to 70 ms of posing and cloth when everyone was done in full.

| technique | what it gave |
| --- | --- |
| **Each by what they are worth** (`js/crowd.js`). The nearest 12 are posed every frame; others 30, 20 or 12 times a second by distance; those out of sight not at all. All still *move* every frame, so it isn't seen | castle, 100 guests: 38 ms to 11 |
| **Cloth is simulated for the two nearest gowns**. The rest play back a recorded stride, or hang by a rule | 0.6 ms a gown to 0.04 |
| **Legs under a long gown aren't drawn**, but for the feet, unless it swings up | |
| **Only bones that moved are worked out again** | 0.27 to 0.055 ms a person, the same to the last digit |
| **Walkers in the park are played by the graphics chip** from a baked movement | a few µs each |
| **Hair**: fewer and wider hairs with distance; no physics on weak devices | |
| **Faces**: a live face is sent only to those within 12 m; one's own is looked for less often when the chip is busy | |
| **Dressing is done on another thread**, and the finished figure kept in the browser | one's avatar appears within a second of the castle on a repeat visit |

`js/crowd.js` is the place to start for bigger crowds. Its numbers were chosen by eye.

## The network

**Send rules, not movement.** Walkers, dancers and minstrels are worked out in each page from the server's clock, so they cost nothing to send (`shared-scene.md`). Only real people's movements are sent.

Sending everybody's to everybody grows with the *square* of their number. What was done (`py/relay.py`):

- **One loop for all connections**, not a thread for each person
- **By nearness**: the nearest 30 within 25 m each time, others to 60 m five times a second, beyond that once
- **Someone standing still** sends twice a second, not 15 times
- **Heavy things** (face shape, shared pictures) are fetched once, by those near enough to see them
- **A slow line misses some states** rather than falling further and further behind

| 40 people | before | after |
| --- | --- | --- |
| the server's processor | 100% of a core | 12% |
| sent by the server | 61 Mbit/s | 8 |

100 people took 37% of a core and up to 106 Mbit/s when all stood close together. So with a home line the **upload** is the next limit. States as numbers rather than text would be three to five times smaller; not done.

## Voices

**The first way: a mixer** (`py/audio_hub.py`), and still the usual one. The server decodes every voice and makes each listener a mix of their own, by distance and doors. Two limits:

- **Ports.** Its library opens one network port for each person, and each must be let through the router. We have 50.
- **Work.** Making one listener's mix takes 0.5 ms in every 20, so 35 to 40 people fill a core. It is held to 32.

**The second: a media server, [LiveKit](https://livekit.io)** (Apache 2.0). It passes voices on without decoding them, and **carries everyone through one port**, telling connections apart by what is in their packets. Each page takes the 8 loudest voices it would hear and mixes those itself, with the same rules for distance and doors.

- 16 people hearing 8 each took 2 to 14% of a core.
- Cost: about 400 kbit/s down for each listener when 8 speak at once, where one mix needs 64.
- People on one way can't hear those on the other, so all must change together.

**Where it stands:** voices go by LiveKit wherever the server has it (since 31 Dec; `&voices=mixer` for the old way); it was tested with tones, not yet with a roomful of real voices or loudspeakers. Screen sharing in the park's meeting room uses it already.

Known limit: with LiveKit's own server [a room must fit on one machine](https://docs.livekit.io/transport/self-hosting/distributed/). Its makers report [10 speakers to 3,000 listeners](https://docs.livekit.io/transport/self-hosting/benchmark/) on 16 cores, so for us the line matters long before that.

## How many, today

| | limit | set by |
| --- | --- | --- |
| on one server, all its worlds together (each its own meeting since 28 Dec) | 100 | the relay's setting; tried with pretend people |
| with voices | 32 | the mixer |
| seen well | about 100 | the page's budget; not tried on phones |

No real crowd has been tried: the most we can say is that nothing measured stands in the way.

## Lessons

1. **Measure first.** The castle was thought to have too many things in it. It had too many pixels.
2. **Another make of chip is another world.** Two of the largest faults, on Safari and on AMD, didn't show on our Mac at all.
3. **Compare within one page**, switching a part on and off by turns. The same view ran at 15 ms in one loading and 28 in the next.
4. **A hidden window lies**: its graphics run about three times slower.
5. **Check that the picture is the same**, pixel by pixel, from many places. Some savings had quietly changed it.
6. **Doing less beats doing it faster**: most of the gains came from not doing things nobody would see.
