# For developers: start here

What this project is made of, which tools there are, and what to read for what you want to do.

## What it is

Worlds that people visit together in a web browser, on a computer, tablet or phone, with nothing to install. Everyone is a full figure with fingers and a face, walks about, talks, and can do things with others. It is drawn with WebGPU in plain JavaScript modules: no framework, no build step. The server is one Python program.

| part | where |
| --- | --- |
| **The player** | `scene-player.html`, `js/` |
| **Worlds** | `scenes/<world>`: `castle`, `park`, `room`, and `starter` to copy |
| **Activities** | `js/activities/<activity>`: a script and a few data files each |
| **Figures, clothes, movements** | `data/` |
| **The server** | `py/serve.py`: pages, who is where, doors and other shared things, voices |

## I want to…

| | read |
| --- | --- |
| make an activity with an AI's help | `activity-tutorial.md`; the AI reads `activity-coach.md` and `activity-guide.md` |
| know the activities' language | `activity-scripts.md` |
| make a world | `world-guide.md` |
| make or mend a movement | **`pose-tool-guide.md`** |
| understand the figures, hair, faces and expressions | **`figures-and-faces.md`** |
| keep it fast, or serve more people | **`speed-and-scale.md`** |
| see where it could go, and where to help | **`looking-ahead.md`** |
| make a figure, clothes or a hat, or bring in a recorded movement | **`making-figures.md`**; `medieval-avatars.md`, `cloth-physics-lessons.md` |
| see how the big parts were designed | `castle-plan.md`, `chess-activity-plan.md`; the files' layouts: `formats.md` |
| run the server for others | `running-a-server.md` |

## The tools

Start the server (`python3 py/serve.py`), then open `http://localhost:8770/scenery/<page>`.

### Pages

| page | for |
| --- | --- |
| `scene-player.html?scene=<world>` | the world itself (with none named, the one `scenes/index.json` calls `home`), with all the activities it accepts and voices by LiveKit if the server has it. `&activities=0`: none; `&voices=mixer`: the old mixer. `&activities=draft:<id>` tries an activity no world has taken yet (own machine only). A tap on the FPS figure at the foot shows what holds the speed back |
| `pose-tool.html` | poses and movements, by dragging, by sliders, or from written steps; a shared library with review |
| `wardrobe.html` | clothes, hair, hats and colours for one's avatar |
| `wardrobe-trial.html` | the same clothes on any figure in any movement: where cloth is tested; saves the figure with its movements as glTF, for Blender (`js/gltf-export.js`) |
| `face-tool.html` | what a captured face became, and brushes to mend its colours |
| `expressions.html` | five photographs that give an avatar your own lines and movement |
| `avatar-fit.html` | a dressed figure over the picture it was made from |
| `gpu-check.html` | what this device's graphics get wrong, as text to send |

### Commands

| command | does |
| --- | --- |
| `node tools/check-activity.mjs js/activities/<id>` | reads an activity, runs its tests with two visitors and a latecomer, says what is wrong in plain words |
| `node tools/preview-activity.mjs js/activities/<id> [--as alewife] [--world castle]` | pictures of it being done |
| `node tools/check-world.mjs <world>` | the same for a world |
| `python3 py/check_manifest.py scenes/<world>` | every file has an author and a licence |
| `python3 py/packages.py --update` | new version numbers after a package's files change |
| `sh tools/fake-peers.sh ws://127.0.0.1:<port>/ws 60 6 10 15 1 <server's pid>` | pretend visitors, to load a **throwaway** server |
| `python3 py/frame_reports.py ../frame-reports.jsonl` | the speed reports visitors sent |
| `sh tools/run-tests.sh [at once] [part of a name]` | every test, or some; about two minutes for all. One alone: `node js/<name>.test.mjs`, `python3 py/test_<name>.py` |

### For making figures (Blender, and pictures)

`tools/build_<figure>.sh` builds a dressed figure from front, back and side pictures. `py/blender/garment_kit.py` is what they share; `py/blender/mesh_cut.py` cuts a mesh along a line and joins another to it without a gap. `tools/bald-donor.mjs` makes the bald heads (`figures-and-faces.md`). `py/retarget_*.py` bring recorded movements onto our skeleton.

## House rules

- **Everyone sees the same world.** Anything that would differ between two pages (chance, a page's own clock) comes from the server's clock and seeds. `shared-scene.md`.
- **Everything has a licence**, written in a manifest. CC0 first; MIT or CC BY with credit; nothing that forbids changes.
- **Everything works by a tap.** Phones have no keys.
- **Measure before and after.** Most first guesses about speed here were wrong.
- **Faces stay with their owner**: in the browser, unless they choose to show them.

These notes grew as working notes between Dave and Claude, so they name Dave and give dates. Comments in the code name some that aren't in this copy.
