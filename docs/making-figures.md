# Making a figure: from three pictures to someone who walks about

For people who want a new character, or new clothes, and for the AI that does the work with them. The groom, the guard and the drummer in the castle were made this way. Most of the work is looking and mending. How the first ones went wrong is in `medieval-avatars.md`: worth reading before your first.

**The idea.** We don't model people. Every figure is one of Microsoft's Rocketbox bodies, whose head, hands and 80 bones are good and work with every movement we have. Only the clothes are new. They come from **pictures drawn over the body itself**, front, back and side, so that each point of the picture belongs to a point of the body.

| clothes that | become | by |
| --- | --- | --- |
| lie close: hose, tunic, sleeves | paint on the body | `py/blender/project_outfit.py` |
| stand off: hood, collar, boots, veil | new pieces, following the bones | `<name>_garments.py` with `garment_kit.py` |
| hang from the waist: skirt, gown, apron | simulated cloth, painted | `py/blender/skirt_texture.py`, `js/skirt.js` |

## What you need

- **Blender.** All was made with 3.5; newer ones haven't been tried. If it isn't in `/Applications/Blender.app`, set `BLENDER` to where the program is.
- **Python 3.9 or later** with `pip install numpy pillow scipy`.
- **Rocketbox's own files**, for the two bodies that our figures are built on (MIT licence; 150 MB of the library's 10 GB). In the project's folder:

```
git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/Microsoft-Rocketbox.git external/rocketbox
cd external/rocketbox
git sparse-checkout set Assets/Avatars/Professions/Sports_Female_01 Assets/Avatars/Professions/Sports_Male_01
cd ../..
```

`external/` is for what others made: git ignores it, and nothing in it is needed to run the worlds. Microsoft closed the library to changes in October 2026: keep your copy.

**See that it works** before you make anything new:

```
sh tools/build_groom.sh
git status --short data/outfits
```

It takes half a minute. Git should list `groom-body.png` at most: rounding differs a little between machines.

## 1. The pictures

`scenes/castle/source/avatars/guides/` holds the two bodies as **guides**: `sports_male_01-front.png`, `-back`, `-side`, and the same for `sports_female_01`. For another body: `Blender -b -P py/blender/avatar_guides.py -- <Body> <folder>`.

Give a guide to a picture generator that can change a picture (we used Google's Gemini), and ask for the clothes over it. **One conversation, three turns**, a guide with each, so that colours and details stay the same:

> **1, with the front guide.** Dress the man in this picture as an English castle guard of about 1380, about 30 years old. Keep his pose, body proportions, size and position in the frame exactly as they are: the same A-pose with the arms held out from the body, the same height from head to feet, and the head, hands and feet in the same places, so the clothed figure lines up with this picture. Keep the plain white background, flat even lighting from the front, and no shadow on the ground. Front view, straight on.
> His clothing: *each garment by itself: what it is, its colour and cloth, where it ends, how close it lies; then what he does **not** wear or hold; his hair; "matte wool with soft folds that follow the body"*.

> **2, with the back guide.** Now the same man from behind, dressed exactly as in your last picture, the same clothes, colours and lengths. Use this picture as the guide: keep the pose, proportions, size and position in the frame exactly as they are. Plain white background, flat even lighting, no shadow on the ground. Back view, straight on.

> **3, with the side guide.** Now the same man from the side, in true profile, facing the same way as the figure in this picture, dressed exactly as in your last two pictures. *(The rest as in turn 2.)*

**If one comes back wrong:**

- *The size or pose changed.* "Keep the figure exactly the same size and in the same place as in the picture I gave you; only change the clothes."
- *A three-quarter view for the side.* "Make it a true side view: the camera at 90 degrees to the face, so only one eye shows."
- *Shadows, or a coloured ground.* "Pure white background and flat lighting, with no shadows."

**Choose clothes that are kind to the method.** Colours well apart from skin and from white, or the tools can't tell cloth from what is beside it. Plain cloth: patterns can be put on later. Hands empty. Black hides all folds.

Save them as `scenes/castle/source/avatars/<name>-front.jpeg`, `-back.jpeg`, `-side.jpeg`. Write down what made them: each needs an author and a licence in the world's `manifest.json`. What Gemini makes may not be used to train models.

## 2. Build

Copy the two scripts of the figure most like yours:

| start from | for |
| --- | --- |
| `tools/build_groom.sh`, `groom_garments.py` | a short tunic, a cap, low shoes |
| `build_guard.sh`, `guard_garments.py` | a coat over a coat, a standing collar, ankle boots |
| `build_drummer.sh`, `drummer_garments.py` | the shortest; two colours |
| `build_lutenist.sh`, `lutenist_garments.py` | hood and cape |
| `build_alewife.sh`, `alewife_garments.py` | a woman's gown, an apron, a headcloth |
| `build_flutist.sh`, `flutist_garments.py` | a long gown to the floor, wound plaits |
| `build_miniskirt.sh`, `miniskirt_garments.py` | a tight skirt that isn't simulated |

A build script runs three steps at once, each with your pictures:

1. **`project_outfit.py`** paints the body and the neck. Its options are explained at the top of the file. Usual ones: `--side` (use the side picture), `--skin-tone` (match the body's skin to the pictures'), `--cuffs`, `--clean-shaven`, `--feet r,g,b` (the colour under the shoes), `--gain 0.85` (the clothes darker: the pictures are already lit, and the world lights them again), `--outline 0.1,1.0` (no white of the background inside the legs).
2. **`<name>_garments.py`** makes the pieces. With `K = Kit(...)`: `K.slot` keeps a place for a piece in the picture, `K.grid` makes a sheet of points into a piece with its bones, `K.paint` colours it from the pictures. `K.neckline()` finds the neck's edge in the pictures and `K.sheet` joins cloth to skin there; `K.cuffs()` does the same at the wrists; `K.shoe` puts a shoe round a foot; `hood_cape.py` and `ankle_boots.py` are ready-made.
3. **`skirt_texture.py`** paints what hangs from the waist: length, colour, flare and ease, **the same numbers as in `js/avatar.js`** below.

They write `data/outfits/<name>-{body,head,garments,skirt}.png` and `<name>-garments.json`.

Then divide the pictures into parts, so that the skin takes any tone and the clothes any cloth and colour: an entry for your figure in `FIGURES` (`py/cloth_template.py`), then `python3 py/cloth_template.py <name>`. This also writes `<name>-skin.png`.

## 3. Tell the world

| file | what to add |
| --- | --- |
| `js/avatar.js`, `OUTFITS` | the body it stands on, the pictures, the skirt's shape and movement. Copy the entry of the figure you started from. `guide: true` puts it in `avatar-fit.html` |
| `js/avatar.js`, `BODIES` | its name in the lists |
| `js/wardrobe.js`, `WARDROBE` | the clothes by themselves, for anyone to wear in other colours; `without`: what belongs to this head only (a cap, a hood) |
| `js/looks.js`, `LOOKS` | a ready-made avatar, with a picture in `data/looks/` |
| `scenes/<world>/scene.json`, `world.looks` | which worlds offer it |

## 4. Look, and mend

Tests can't see. With the server running:

- `avatar-fit.html?figure=<name>&view=front` lays the figure over your picture; "diff sheet" shows where they differ most, worst first. An outline that agrees to 85–93% is good: it need not be more.
- `wardrobe-trial.html` puts the clothes on any body in any movement.
- `scene-player.html?scene=castle&lobby=0&avatar=<name>` in the world.

**Look at it:** standing, from all sides and from close behind; walking; sitting; **bending down**; arms raised; with the head turned; dancing. Then with other clothes, a dark and a fair skin, another hair colour, a hat, and a captured face.

| you see | usual cause |
| --- | --- |
| white patches inside the legs | the picture's background: `--outline` |
| a pale line at the sides | no side picture used: `--side`, and `--profile` for the skirt |
| a gap or step at the neck or wrist when it moves | a piece laid over instead of joined: `K.sheet`, `K.cuffs` |
| a piece tears or zigzags as it moves | weights taken from one skin point each: use more (`K.weights(p, pool, k=8)`), even them out |
| skin comes through close cloth | the piece 4–9 mm off the skin, or the skin under it drawn in |
| legs or shoes through a skirt | its settings: `feet`, `close`, more `ease`; see `cloth-physics-lessons.md` |
| colours too bright, skin orange | `--gain` lower; `--skin-tone` learns from the face only, so look at the face first |

## A hat

Any figure can wear any hat, so it is a piece of its own. Four pictures of the hat alone, on white: front, back, side, and a **corner view** (halfway between front and side, seen from a little above). We made the shape from the corner view with [TripoSG](https://github.com/VAST-AI-Research/TripoSG) (MIT licence; it needs a machine with an NVIDIA card with more than 8 GB); you can as well model it in Blender: a thin, hollow shell of about 5,000 triangles. `tools/hats/reduce.py` and `hollow.py` cleaned TripoSG's.

Save it as `scenes/castle/source/hats/<hat>.obj` with its pictures, add entries to `HATS` in `py/hats.py` (each picture's camera; where the opening is) and in `js/hats.js` (tilt, height), and run `sh tools/build_hats.sh <hat>`. The pages fit it to each head and press the hair flat under it.

## Bald heads and moving hair

Hair is part of a Rocketbox head. To take it off, a head needs a bald copy: `node tools/bald-donor.mjs <body>` builds one from heads that show what this one hides. It uses Google's head model, which is here in `data/gnm/` with its own licence. How it works: `figures-and-faces.md`. The two bodies our clothes are built on have theirs already.

## More of Rocketbox

Fetch the figure's folder with `git sparse-checkout add` in `external/rocketbox`, then:

```
Blender -b -P tools/body_export.py -- --avatar Male_Adult_05
Blender -b -P tools/body_export.py -- --clip f_crouch_in          # one movement; it needs Assets/Animations/all_animations_max_motextr_static
```

A new body also needs its head measured for captured faces: `tools/measure-figures.js`, whose first lines say how.

## Movements from recordings

First look in the pose tool's library: about 300 are there. A **BVH** file from motion capture:

```
python3 -B py/bring_bvh.py wave.bvh --id my_wave --start 1.5 --end 4 --in-place
```

It finds the joints by their names, tells you which, and writes a women's and a men's clip. The first frame is turned to face forward, so cut after the lead-in: recordings often begin with the actor taking up a T, or turning round. The pages play it as `lib_my_wave`. If hands or feet are turned wrongly, give an ordinary walk by the same person with `--calibrate walk.bvh`. For the library to list it, add its source and licence to `SOURCES` and its title to `OTHERS` in `tools/clip_catalogue.py`, and run that.

Ours from elsewhere can be made again: `py/retarget_dances.py` and `py/retarget_actions.py` read `external/cmu/` ([CMU's database](http://mocap.cs.cmu.edu)), `py/retarget_walks.py` reads what `py/bring_bvh.py --style` makes of `external/100STYLE/` ([100STYLE](https://zenodo.org/records/8127870), CC BY 4.0).

**Licences decide.** Many collections forbid changed copies or commercial use, and putting a recording on another skeleton *is* a changed copy. Dances made from videos often carry the video's terms, too. If you can't find a clear yes, don't use it: make the movement in the pose tool.

## Out to Blender

`wardrobe-trial.html` saves any figure, dressed, with its movements, as glTF: see `formats.md`. It is the way to look at one closely, to make a picture of it, or to use it elsewhere.

## Likenesses

A figure must not be made to look like a real person without that person's consent. A captured face stays with its owner, in their browser.
