# Cloth physics: lessons learned, and whether to use XPBD (25 Dec 2026)

Dave: "report on the lessons learned from improving and speeding the physics modelling for clothing, and consider whether XBPD would make a significant difference in quality over your
current use of Verlet chains, and if so, could [we] avoid it slowing computation by using a larger time step with sub-steps only where needed."

**Answer: no, not now.** The gowns are no longer Verlet chains. Since 24 December they are one sheet of cloth, solved by position-based dynamics (PBD), the method XPBD extends. XPBD's recommended form
(many small steps, one pass each) halved the stretch, which was already about 1%, did not reduce the jumps, and cost 30 to 40% more. Larger steps where she moves gently saved 20% while walking,
but the cloth jumped about twice as often. Not worth it for the two nearest gowns; perhaps for slow machines.

## Lessons

1. **The model mattered more than the solver.** Separate chains could not carry a pull sideways, so a knee went through or the skirt billowed, and each fault needed a rule. One sheet, tied both ways, cured most of it.
2. **What the cloth rests on matters as much as the cloth.** The bulges, the hem's shape and the poor hips came from cones and an ellipsoid. Measuring the figure once, when she is dressed, costs 9 to 16 ms then and next to nothing in play.
3. **Many "physics" faults were not in the simulation.** The 1.5 m spike by the stool was in the drawn cloth; her knees went a metre apart, and her hand spun, in the movement clips. Compare the simulated points with the drawn ones first.
4. **Jumps come from a choice that flips**: which side of a seat, over a thigh or beside it, held or let go. The cure is to keep to one choice and change over gradually. The solver has no part in it.
5. **Real cloth is slow.** Rubbing between neighbours, and soaking up half the speed of a leg's shove, did more for a natural look than accuracy did.
6. **Speed came from doing less.** Points are tried only against what is near them (a gown's cloth 0.94 to 0.48 ms); only the two nearest gowns are worked out; others play back a recorded stride (0.04 ms).
7. **Measure, and look.** Counts of jumps, gaps and stretch found faults the eye missed, and pictures found faults the counts missed.

## The trial

A copy of the code with the step and passes adjustable, and the settings that are "per step" rescaled to match. One gown, 60 pictures a second, M2; middle of 7 runs taken in turn. "All" includes shaping the drawn cloth.
"Stretch" is the length over its limit that 95% / 99.9% of the ties stay under. "Jumps" are drawn points changing speed by over 1.5 m/s between two pictures; two runs each for the alewife.

| Alewife | Walk: cloth / all, ms | Walk: stretch % | Walk: jumps | Bend: cloth / all, ms | Bend: stretch % | Bend: jumps |
|---|---|---|---|---|---|---|
| Now: 120 steps a second, 4 passes (6 bent) | 0.75 / 1.35 | 0.8 / 4.6 | 116, 303 | 0.71 / 1.17 | 1.2 / 14 | 1232, 1193 |
| XPBD's form: 480 steps, 1 pass | 1.33 / 1.93 | 0.4 / 1.6 | 273, 316 | 1.07 / 1.51 | 0.5 / 11 | 1852, 1907 |
| 60 steps, 4 passes | 0.43 / 1.01 | 1.7 / 13 | 346, 702 | 0.36 / 0.83 | 4.5 / 96 | 1247, 1376 |
| 60, and 120 when she moves fast, bends or is by a seat | 0.47 / 1.08 | 1.6 / 13 | 552 | 0.67 / 1.14 | 1.8 / 19 | 1182 |

- The lady walking: jumps 909, 828 now; 921, 751 in XPBD's form; 2212, 1811 at 60 steps; 2317 with the changing step.
- Sitting down and rising (lady on a chair, alewife on a stool, monk on a bench): greatest jump 3.0 to 6.0 m/s now, 3.6 to 5.5 in XPBD's form. No difference to speak of.
- At 60 steps a second throughout, some ties nearly double in length as she bends. Smaller steps are needed there.

## What it means

- XPBD's gain is that softness no longer depends on the number of steps or passes. The cloth's lengths are hard limits (compliance nought), where XPBD's formula is PBD's. Only creasing is soft.
  With one pass a step the two differ only in how that softness is set, so the 480-step row stands for XPBD. It was not tuned further for it.
- The changing step does what Dave suggests, but the saving is 0.27 ms a gown while walking and almost none bending. With two gowns that is about half a millisecond of a 16.7 ms picture.
- About 0.5 to 0.6 ms of a gown's 1.2 to 1.35 is shaping the drawn cloth, which no solver changes. Moving that to the graphics chip is the better place to look for speed.

## Advice

1. Keep the present solver and step.
2. For speed, shape the drawn cloth on the graphics chip.
3. For quality, go on with contacts: cloth held between leg and seat led by the leg, and the lady's occasional jump as she rises.
4. Take XPBD's compliance when the clothing tool offers fabrics that hang differently (silk, wool, leather). It is a small change to the soft ties, and needs no smaller steps.
5. Keep the changing step in mind for slow machines.

## Later the same day: the drawn cloth ("Speed up drawn cloth")

- Timed part by part, the drawn cloth was not mostly shaping. Of about 0.38 ms a gown, keeping the hands off the cloth took 0.11 to 0.15 and the apron or scapular 0.08 to 0.11, both through wasteful code.
  Mended (`offCloth` sorts each point once by the hand's box; a row's length is worked out once for all strips): 0.055 and 0.04.
- The cloth, its normals and the hands are the same to the last digit. A gown altogether, middle of 5 runs in turn: 0.69 to 0.60 ms (alewife walking), 0.82 to 0.71 (bending), 0.64 to 0.58 (lady), 0.72 to 0.56 (monk),
  0.75 to 0.59 (nun).
- **Not moved to the graphics chip**, against advice 2 above. What could move is now about 0.18 ms a gown, a third of a millisecond for the two; sending the points and running the work costs some of that back, and sitting would need
  the present code kept as well.

## Crouching (25 Dec, "the hands dip inside the apron and the skirt flutters when it should be still")

- **Why.** A clip that starts crouched is bent into unseen, from standing, so that the cloth goes over the knees. That standing was at the crouch's hip height: the feet were half a metre under the floor and the hem lay on it, and the calves came
  up through the back of the skirt, which ended up over the lap, over her hand. The wide tubes round the legs had mostly hidden this; the truer, slimmer legs (d618091) did not. Now the feet stay where they are and the hips come down; the hands are left
  out of it, and the back's cloth keeps behind the legs.
- **The flutter** was the seated tremble again: cloth just at a thigh's side lifted over it and sliding down without end. Bent and still, it has the seated cure, and after a second a point moves at most 0.3 mm a step.
  The worst drawn point: 339 cm/s -> 46 (alewife), 361 -> 21 (lady), 417 -> 25 (nun), with the wearer swaying 1.4. Hands in the cloth: 95 % of pictures -> 0 (alewife), 96 -> 2 (nun), 42 -> 34 (lady's left, on her high lap: not cured).
- **Moving**, no point goes faster than 3 cm a step besides what carries it. At 1 or 2 a leg got out of the monk's habit as he rose. Sudden jumps while bending are fewer and slower (19 -> 7 m/s, alewife) but not gone.
- Walking and standing are the same to the last digit, and the park's dancers too.

## Legs under a gown swung up (25 Dec, "her feet and calfs separated from her body as she spins")

Under a gown to the ground only the ankles and feet are drawn (`underGown`). In the ballet jazz spins the hem goes up to the thighs, and two feet were left with nothing above them. The skirt now looks, each picture, whether its hem is above where the legs are
cut or a leg is outside it (`#legsSeen`), and the legs are drawn whole then and for 0.3 s after. The bodies cut at the waist (alewife, monk, nun) keep their thighs for it, and the apron painted on the alewife's legs with the rest of her front is taken off them
(`plainLegs`, js/avatar.js). They come on in about a third of walking pictures too, where nothing is seen of it.
A recoloured gown's legs take its cloth, not the apron's (js/fabric.js). The ring above the shoes, which moves with the foot and was labelled leather, is told from the shoes by its colour: olive is about as green as it is red, the shoes far redder.

## The apron in the fast spins (25 Dec, "fix the bunching of the apron in the fast spins")

Three causes, each by itself:

- **Wrung round.** Nothing but its lengths held the cloth from being left behind as she turned, and it gathered in a rope at her side. A row may now be turned from the hips by at most 0.5 rad for each metre below them; what is over is taken back whole,
  about the row's own middle (`#unwring`), so nothing within it is pushed together. Not while bent or by a seat. Walking never comes to the limit.
- **Small folds added when drawn** (flutes) go out along the surface's normals, and on cloth already folded they came out through one another, in rags. They fade as she spins, from 2 rad/s to 4 (`whirl`). How far the cloth is wrung was tried for this first: too small a number, for it is being taken back.
- **The skirt beneath** came through the apron's folds: only the cells it always covers were left out, and gathered cloth has more. The skirt now ends at the apron's edge, wherever that is, less and less over its last six rows, or a slit opened at its hem as she crouched.

The cost is within the noise. Quick changes of speed in the drawn cloth are up by about an eighth in the spin (the cloth is carried round faster), and a little down in bending and the Charleston.
