# Making a world

A **world** is a folder in `scenes/`. The player knows none by name: what is particular to the castle or the park is in
their folders, and yours is in yours. Nothing outside your folder needs changing. The tools and the other guides are listed in `docs/developer-guide.md`.

## Start

1. **Copy `scenes/starter`** to a folder named with small letters, digits and hyphens, and give its `manifest.json` that name as `scene`. It is a green with a hut, a bench, two trees and a windmill whose roof turns into the wind.
2. **Look at it:** `python3 py/serve.py` (`docs/running-a-server.md`), then `http://localhost:8770/scenery/scene-player.html?scene=<name>`. On your own machine it needn't be listed anywhere.
3. **Make it a place to meet:** take `"sample": true` out of `world` in `scene.json`, and the `signpost` out of its `parts` (or give it words of your own). The starter is only a sample to copy: whoever opens it looks round alone.
4. **Change it**, a little at a time, reloading the page.
5. **Check it:** `node tools/check-world.mjs <name>` says in plain words what is wrong; `python3 py/check_manifest.py scenes/<name>` that every file has its author and licence (`--update` fills in the files' checksums and packages' versions).
6. **List it** in `scenes/index.json` when others may see it. (`home` there is the world the wardrobe goes back to when it was opened from none.)

## The folder

| file | what it holds |
| --- | --- |
| `scene.json` | its name, credit and licence; light and sky; where one comes in; `world`: what it says about itself |
| `site.json` | the plan: bounds, ground, hedges, trees, buildings with rooms, doors and furniture, places to come in |
| `manifest.json` | the packages it uses, each pinned to a version, and every other file in the folder with its author and licence |
| `parts/*.js` | code of its own, if it needs any |
| pictures, sounds, models | listed in the manifest |

A world can also be a glTF model (`meshes` in `scene.json`, as `scenes/room`) in place of a plan, but then has no doors or rooms to walk about in as a plan has.

## The plan: `site.json`

Metres; +x is east, +z south; angles in degrees, 0 facing south (+z), 90 east. `scenes/park/site.json` and `scenes/castle/site.json` show nearly everything.

- **`regions`**: the ground, drawn in order on grass: `path` (a `line` and `width`, or `polygon`; `surface`: `gravel` or `paving`), `paving`, `gravel`, `bed` (flowers), and `worn` (a `line` and `width`): over paving with a picture of its own, a way worn by feet, its stones paler and smoother, with mud and grass along its edges. A room of a building with a floor from a picture can have `used` (`ways`, `grease`, `ale`), and a building old `steps` (`docs/castle-plan.md`, the alehouse floor).
- **`objects`**: each has an `id`, a `type`, `at` [x, z] and `yaw` or `faceToward`. What types there are depends on the packages in `manifest.json` `uses`: `hedges`, `park-bench`, `flower-beds`, `trees`, `buildings`, `dance-floor`,
  `castle-shell`, `mountain-terrain`, `minstrels-gallery`. A package's `package.json` says what it builds.
- **A `building`** has a `size`, `walls`, a `roof` and `storeys`; each storey `rooms` (rectangles from its corner), `doors` on their edges, `stairs`, and `furniture`: any of `FURNITURE` in `js/buildings.js`, and what a package adds.
- **`spawns`**: named places to come in and go to.

## What it says about itself: `scene.json` `world`

All optional.

| name | what it does |
| --- | --- |
| `noun`, `title` | "Enter the *green*"; the name for its outdoors |
| `lobby` | `{ "at": [x, y, z] }`: where one stands while choosing an avatar. The view looks north, so what is behind you there is seen. Without it, where one comes in |
| `entry` | `{ "spawn", "face" }`: where one comes in, and the spawn one looks towards. Without it, `camera.walk.spawn` |
| `looks`, `wear` | the ready-made avatars offered first (`js/looks.js`), and the wardrobe's set of clothes (`modern`, `medieval`) |
| `activities` | what can be done there, by name (`js/activities/<id>`; `docs/activity-tutorial.md`). One may be set up the world's own way: `{ "id": "chess", "settings": { "where": "place:café", "scenery": { "table": { … }, "partner": { … } } } }`, whose fields take the place of those in its `manifest.json` (`title`, `describe`, `where`, `reach`, and `scenery` thing by thing); see the park. `"as": "chess-2"` gives a second one in the same world a name and a state of its own |
| `parts` | its own code, see below |
| `portal` | `{ "at": [x, z], "yaw", "out", "look": [x, z] }`: the arch to the other worlds (`js/portal.js`), about 5.4 m wide and 3.6 m high with its broken walls, 1.5 m clear in the middle. Put it on the grass to one side, out of the first view from the entrance, and 8.5 m or more from the spawn: people come in up to 4.3 m round that, and the arch asks where to from 4.2 m (`check-world` says if it is too near). `yaw` in degrees turns its front, `out` 1 or -1 is its front, the side towards the entrance: one goes in there and comes out there, and from behind it is only an arch; `look` what one faces on coming out: a place before its front, best the entrance. It leads to the worlds with `"portal": true` in `scenes/index.json`; each needs its picture, `scenes/<world>/portal.jpg` (1024 x 768, from eye height) |
| `music` | `{ "building", "tracks": [...], "where" }`: played in that building's room; `where` says it on the button |
| `birds`, `chant` | `{ "tracks", "level" }` outdoors; `{ "building", "tracks", "level" }` indoors |
| `talk` | what made-up people talk about: `{ "default": "home" }`, one of `park`, `cafe`, `meeting`, `home`, `castle`, `hall` |
| `tour` | a walk with things to say at each stop |
| `prelude` | a view from afar at first |
| `sample` | `true`: a sample to copy, not a place to meet. The lobby says so, and visitors aren't joined to one another. With `"sample": true` in `scenes/index.json` too, the menu lists it under "Samples to copy" |
| `cloth`, `knees`, `hands`, `keepUp` | long skirts as cloth (`"sheet"`), knees kept together when bending, hands of those seated on the lap or, at a table, now and then interlinked, fewer pixels when a machine is slow |

## Code of its own: parts

For what no package or setting gives. `scenes/starter/parts/windmill.js` is a small one; the castle's horses and minstrels and the park's dancing are larger ones. `"parts": [{ "part": "windmill", "at": [-9, -5] }]` loads
`parts/windmill.js` and gives it the rest of the entry as its settings; `"from": "castle"` takes one from another world.

The file's default export is `(settings, page) => part` (it may be `async`), and the part may have any of:

| | when |
| --- | --- |
| `props()` | before the world is shown: the things to draw, from `primitive()` in `js/activities/props.js` |
| `ready()` | the world is shown: people and animals may be added |
| `update(now, dt)` | each frame: `now` in milliseconds of this page, `dt` in seconds |
| `sound(now)`, `on` | each frame, for what is heard; `on` is set to the music button's state |
| `agents()` | who is about, so that people walking give way: `[{ key, p: [x, z], v: [x, z] }]` |
| `figures(f)`, `change(f, patch, t)` | the world's shared figures changed; a change to them where there is no server |
| `animals()` | animals that activities may move |
| `remove()` | another world is loaded: take away everything |

What the player lends it, `page`:

- `model()` (the world as built: `nav`, `places`, `spawns`, `doors`, `seats`), `site()`, `scene()`, `renderer` (`setDrawMatrix(id, matrix)` moves a thing drawn), `crowd`
- **`now()`: the server's clock, in ms. Use it for anything that all should see alike**; `update`'s `now` differs from page to page
- `ear()`, `facing()`, `speaking()`, `heard.roomAt(p)`, `heard.over(source, ear, room, t)`, `room(building, label)`: for sound that fades with the way round and gives way to voices
- `figure(id, spec, options)`: a person of the part's own; `walk.route/exitFrom/follow/speeds`; `lookAt(target, options)`
- `figures()`, `changeFigures(patch)`: the figures everyone shares, kept by the server
- `panel(html)`, `keep(id)`: a section in the side panel for whoever runs the world, and a control's setting kept in this browser

A part that fails to load is left out and reported in the console, and the world goes on without it; one that fails in a frame doesn't stop the others.

**A part can do anything the page can**, so a world is read by a person before it goes on a server, as a program would be. Prefer an activity, a script in a language that can only do what it says, for anything visitors *do*.

## Good to know

- Each world is a meeting of its own: people see, hear and write to those in the same one, and going to another by the menu leaves the first.
- Everyone in it shares it: whatever differs between pages (random numbers, a page's own clock) will be seen differently by two people side by side.
- Phones draw it too. The FPS figure at the foot of the page, tapped, shows what a frame costs. The park is 170,000 triangles, the castle 280,000.
- What stands in the way of walkers comes from the plan. A part adds its own to `page.model().nav.walls`, as the windmill does.

## Not yet

Activities are found only in `js/activities`, not in a world's own folder. A world can't be opened from another web address: that would run a stranger's code in the visitor's page, and how to make that safe has to be settled first.
A world with ground that isn't flat needs a package such as `mountain-terrain`, made for the castle and little tried elsewhere.
