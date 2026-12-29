# The castle: how it was made, and why like this

The second world, after the park. It was to be worth visiting, and also to find out what two worlds can share. To make a world of your own, read `world-guide.md`; this is what lies behind it.

Comments in the code name the **stages** below.

## Where the shape came from

Pictures made with an AI: an architect's plan with a scale bar, a topographic map, a panorama, the great hall, the battlements. They didn't agree with one another, and weren't meant to. **One was made the authority for each thing**: the plan for where walls stand, the map for the land, the others for looks. The plan was measured (7.5 pixels to a metre) and traced as numbers into `scenes/castle/shell.json` and `site.json`. Everything is built from those numbers.

## Two ways of making things

| | made by | why |
| --- | --- | --- |
| masonry: curtain wall, merlons, towers, gate, vaults of the passages, spiral stairs | **Blender, driven by a script** (`py/blender/castle.py`) → `castle-shell.glb` | arches, round towers and holes through thick walls need cutting solids from solids |
| rooms, doors, furniture, terrain, trees, light | **generators in the page** (`js/buildings.js`, `packages/`) | small, changeable, shared by all worlds |

**Both read the same description.** The script cuts a passage where `shell.json` says, and `packages/castle-shell` keeps walkers out of the walls by the same numbers. Nothing was drawn by hand, so a tower can be moved and everything follows. After a change:

```
Blender -b --factory-startup --python py/blender/castle.py -- scenes/castle/shell.json scenes/castle/site.json scenes/castle/castle-shell.glb
```

The first version was plain blocks, walked through and corrected before any detail was made.

## The stages

**1. Packages.** The park's code had grown with the park in it. What was general went into packages: hedges, benches, trees, flower beds, buildings, a dance floor. Each is a folder with a `package.json` that says what type of thing it builds. A world's manifest names each package by a checksum of its contents, so it gets exactly the one it was made with. If nobody builds the type that is asked for (`furniture.seating.bench.trestle`), its parent (`furniture.seating.bench`) stands in. The park was built both ways and compared, triangle by triangle: they had to be the same before anything else was done.

*Learned:* the generators themselves hardly knew the park. What tied them to it was the order in which they were called: trees after buildings, because of trunks in the way; places in rooms after all obstacles.

**2. The world describes itself.** Where one enters, the lobby's spot, which room has music, what seated people talk about: all this was in the page, and moved into the `world` part of `scene.json`. A value that is left out is the park's.

**3. Land and shell.** The land is one height field, 2 m between points near the castle and coarser outward to 2 km: a profile from peaks to valley, two gorges, a flat plateau for the courtyards, and noise. Rock, scree, meadow, forest and snow follow from slope and height. The panorama hangs behind it.

**4. Buildings.** A block of masonry becomes hollow where a building of the same name stands in it. The wall's outside belongs to the shell and its inside to the room, 13 cm apart, so that they never share a face: two surfaces in one place flicker.

**5. Getting about.** The wall-walk, two straight stairs, then spiral stairs in the towers. One can now stand above where someone else is walking, so floors have heights (ledges), walls block only between two heights, and a tap finds its way from one level to another (`js/nav.js`, `js/pathfind.js`). The tour (`world.tour`) walks the same paths as visitors do, which made it the best test we had: it gets stuck wherever they would.

**6. Living in it.** Hearths, candles, tapestries; the chapel's vault, stained glass and wall paintings; chant in the chapel, birds outside, the crackle of the fire. Then stables with horses, an alehouse, a minstrels' gallery with four musicians, and things to do: candles, horses, chess, ale, a bell.

## What we learned, and would tell someone starting

### Pictures on walls
- **A picture that repeats is seen from afar.** Meadow and plaster drew grids and diagonals across everything. Three cures together: a picture without any striking stone in it; a second copy at another scale, turned; and laying it in hexagonal patches, each shifted and mirrored by chance.
- **Asking an AI for a tile:** say what must *not* be there: "no rows, bands, diagonals, grid or repeating clusters, no single feature that stands out, no shadows".
- **Age is worth more than detail.** Dirt in the joints of cobbles, streaks where rain runs, damp near the ground, moss on what faces up: all from noise in the shader. It made the greatest difference of all, and needs no picture.
- An AI couldn't aim a view ("90 degrees to the right" gave the same picture again), but it could **sharpen** one: slices of the panorama went out and came back enlarged, and were put back in place by matching their features.

### Light and speed
- **Every lamp costs each pixel of its room.** Beyond ten in a room it became slow. Candles on the tables glow, but their light is painted into the wood beside them.
- **What can't be seen should not be drawn**: the land from indoors, interiors from outside. Deciding it goes wrong at doorways, again and again: walls are thick, the door hangs in the middle, and one can stand in between. Whoever changes this should stand in every doorway, door open and shut, and look both ways.
- Near things first: some graphics chips paint what is then hidden.

### Building solids by script
- Cut one thing at a time, and count the faces before and after. A cut that loses half the mesh has failed, silently.
- Two solids that share a face leave a mesh that is open. Overlap them, or leave a gap.
- Measure gaps between merlons along the whole wall, corners included, or each corner shows where one side stopped.
- A crack of 2 cm between two floors is enough to fall through.

### Sound
- Fire, talk and cups are made in the page; nothing is downloaded for them. Set a level by what a phone's small speaker plays: a drum that measured loudest was hardly heard there.
- The musicians play by the server's clock: which tune, and how far into it, follow from the time. So everyone hears and sees the same, and nothing is sent.

### Tapping
- Whatever is seen will be tapped: the tread of a stair, the floor beyond a doorway, the inside of a tower. Test with real taps from where people stand, not by calling the function.
- A tap must never do nothing. If there is no way, say so.

## Its parts

| | |
| --- | --- |
| `scenes/castle/shell.json` | walls, towers, gate, stairs, for Blender and for walking |
| `scenes/castle/site.json` | rooms, furniture, land, plants, places to enter |
| `scenes/castle/scene.json` | the world's words, tour, music, activities, minstrels |
| `scenes/castle/parts/` | what only the castle has: horses, minstrels, their instruments and tunes |
| `scenes/castle/surfaces/`, `source/` | pictures in use; pictures and models things were made from |
| `packages/castle-shell`, `mountain-terrain`, `minstrels-gallery`, … | the builders |

## Not done

- Water: the gorges have no streams, and there is no waterfall.
- The murmur of people in the great hall; figures who go about the castle on work of their own.
- The fair in the courtyard: archery, stalls, a juggler.
- Snow, rain, other seasons. Night, with only the fires.
