# The figures: bodies, hair, faces and expressions

Why the figures are Rocketbox's, how they came to have moving hair, and how your own face and expressions get onto them.

## Why Rocketbox

[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox) is 115 rigged people, made over ten years, and since 2020 under the MIT licence. Reasons for choosing it:

- **The licence.** Anyone may use, change and pass them on, commercially too, with the credit kept.
- **One skeleton for all.** A movement made for one plays on every other. So do clothes, hats and hair, with small adjustments.
- **Fingers and a face in the skeleton itself** (below).
- **Light.** About 8,000 triangles each, so that dozens can be drawn on a phone.
- **One layout of the head's picture**: skin can be carried from one head to another.

What we live with: they are young to middle-aged and mostly light-skinned; clothes are part of the body, not worn over it; heads are coarse seen close to. **The repository was archived on 2 October 2026** and is now read-only, so there will be no mending from there. Keep a copy.

If you use them in research, cite Gonzalez-Franco et al., "The Rocketbox Library and the Utility of Freely Available Rigged Avatars", *Frontiers in Virtual Reality*, 2020 ([doi](https://doi.org/10.3389/frvir.2020.561558)).

### The skeleton: 80 bones

| | bones | |
| --- | --- | --- |
| trunk, neck, head | 6 | pelvis, three of the spine, neck, head |
| **face** | **28** | eyes; lids above and below; brows, inner, middle and outer; nose; cheeks; jaw; lips, mouth corners; tongue |
| arms | 8 | collarbone, upper arm, forearm, hand, on each side |
| **fingers** | **30** | three for each finger and thumb |
| legs | 8 | thigh, calf, foot, toes |

Names are 3ds Max Biped's: `Bip01 L Finger1` is the first finger's knuckle, `Finger11` and `Finger12` its next joints; `Finger0` is the thumb. The code finds bones by name, so another body with the same names and rest pose would work (`js/pose-tools.js`).

**What fifteen bones a hand give.** A figure can pinch a chess pawn between thumb and first finger while the other fingers curl clear of the next piece; close round a jug's handle; lay a flat palm on a thigh; stop recorder holes. The tools work from two things measured on the hand rather than from angles: the **pinch point**, where thumb and finger meet, and the **palm's direction**. That is what lets an activity say "the hand to the rook" on any figure. Fingers spread as well as curl.

**What it doesn't give:** the palm doesn't cup, and skin doesn't bulge as a fist closes. The forearm's twist is taken partly by the upper arm to keep the wrist from wringing.

## Bald heads, so that hair can move

A Rocketbox figure's hair is part of its head: a painted volume, with flat cards of hair round it. It can't move, be changed, or go under a hat. For moving hair the head beneath has to be there, and it isn't: under the hair there is no scalp, and often no ears or nape.

**So each figure was given a bald copy**, built from others that show what it hides (`tools/bald-donor.mjs`):

1. **Survey.** Which figures have bare ears, a bare neck, a bald head? One man is bald: he gives the men their scalp, ears and neck. No woman is. One wears her hair tied back, so she kept her own ears and neck and was given his scalp, fitted to her skull; she is then the donor for the other women.
2. **Keep the figure's own face**: jaw, brow, cheeks, front of the neck. It must stay the same person.
3. **Carry the donor's part across.** Google's GNM, a statistical model of heads (Apache 2.0), is fitted to both faces. It is never seen: the difference between the two fitted heads says how far each donor point moves.
4. **Stitch.** The edges are drawn together over a couple of centimetres and joined with a strip of triangles, then smoothed so that light shows no seam.
5. **Skin.** The donor's skin is recoloured to match and painted over the old hairline, sideburns and stubble.
6. **Check** by machine for cracks and faces turned inwards, and by eye from four sides.

Fifteen figures have one. What went wrong is as useful: donor skin matched badly on darker faces until the match was allowed to go much further, ridges came up over the ears where the fit was rough, and beards modelled in the mesh are still unsolved.

**Then hair** (`js/strand-hair.js`, `js/hair-sim.js`). A style plants 256 guide strands on the scalp; the graphics chip draws 24 to 32 hairs for each, blended from the nearest three. Only the guides are simulated: fixed lengths, pulled gently to the style's shape, kept out of the head, shoulders and clothes. Farther off there are fewer, wider hairs, and on weak devices no physics. The scalp is tinted with the hair's colour, which hides how few there are. Hats press it down.

## Your own face

Any webcam or phone will do. Three photographs are taken in the lobby: **from the front, and turned to each side**.

**Why three.** One picture gives no depth, and shows neither side of the nose nor the ears. A turned view shows the near half of the face truly; what the face finder says of the far half is largely a guess, so those points are used only as far as the far eye.

| step | how | where |
| --- | --- | --- |
| find the face | MediaPipe marks 478 points in each picture. They are found again in the **kept** pictures: in live video they trail a moving head, once by 42 pixels | `js/face-tracker.js` |
| solve its shape | the points' positions in space, the head's turn in each picture and the camera's focal length, all at once, so nobody has to measure anything | `js/face-3d.js` |
| shape the head | the figure's head is moved to fit, smoothly along the skin and not through space, so that upper and lower lips don't pull each other. The neck stays | `js/head-warp.js` |
| paint it | each spot of skin takes its colour from whichever picture sees it squarely. The figure's own brows and beard are taken off first. The pictures are matched to each other and evened for the light | `js/face-bake3.js` |
| skin tone | from cheeks and forehead, corrected for coloured light (a monitor makes skin blue), then used for hands and neck too | `js/my-face.js` |

It works on every figure, hooded ones too: only skin is painted.

**What we learned.** Good light matters more than a good camera. Every step that hides blotches also hides age: keeping real lines took special care for the places where faces crease. When it guesses wrongly between skin and hair, a person can mark it with the brushes in `face-tool.html`, once for each figure.

**Whose it is.** The photographs stay in that browser. Other people see the avatar's shape and skin tone; the picture only if the person ticks to share it. A capture can be saved as a file and opened elsewhere by its owner.

## Expressions, live

**From the camera.** For each video frame MediaPipe gives 52 values such as `jawOpen` and `browInnerUp`. We take 40, relative to the person's resting face, smoothed so that they are still when the face is and quick when it moves (`js/face-drive.js`). They turn the jaw and eyes, and move lids, brows, cheeks and lips by a few millimetres (`Rig.expression` in `js/pose-tools.js`). The head's own turn is shared between neck and head.

**From the voice.** Without a camera the mouth follows speech: a small network in the page hears vowels and consonants, and shapes lips, jaw and **tongue** (`js/speech-mouth.js`). The camera can't see a tongue, so that always comes from the voice.

**Your own lines and movement.** The live values under-report: a real smile read as 0.10. So `expressions.html` takes five photographs, **relaxed, smile, brows up, frown, eyes screwed up**, each the best of two seconds. From each, against the relaxed one, come:

- **the lines that appear**: a small picture of what gets darker or lighter, not the photograph itself
- **how far things move**: brows, lids, mouth corners, in millimetres

Then, live, the page finds the mix of the four nearest to what the camera sees, and applies that much of each one's lines and movement. So half a smile gives half its creases, and raising the brows takes a frown's lines away. About 20 KB, and too fine to matter beyond 5 m, where it is left out.

**Why only five.** Each has to be posed, and few people can make forty faces on request. These four bring out most of a face's lines.

**Its limits.** A frown and raised cheeks are hard for the face finder to see on plain skin, so a frown's fall of the brows is set by eye. Bones can't make skin fold: creases are painted. Squinting is easily lost to reflections in glasses. What would take it further is in `looking-ahead.md`.

## Not Rocketbox's own

The castle's people are Rocketbox bodies in clothes built round them from front, back and side pictures, cut and joined at neck and wrists so that no gap opens. Gowns are simulated cloth. How: `making-figures.md`. What we learned: `medieval-avatars.md`, `cloth-physics-lessons.md`.
