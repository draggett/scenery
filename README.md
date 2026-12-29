# Scenery

**Worlds that people visit together in a web browser**, on a computer, tablet or phone, with nothing to install. Everyone is a full figure with a face and fingers. You walk about, talk, and do things with others: pour ale at a long table, play medieval chess, feed the horses, ring the chapel bell.

It is drawn with WebGPU in plain JavaScript: no framework and no build step. The server is one Python program. It is a research project, still changing.

![The castle](docs/pictures/castle.jpg)

| | |
| --- | --- |
| ![The alehouse](docs/pictures/alehouse.jpg) | ![The park](docs/pictures/park.jpg) |
| *Visitors in the castle's alehouse* | *The city park* |

## Try it

You need Python 3.9 or later, and a browser with WebGPU: a recent Chrome or Edge, or Safari 26. (Made and tried mostly on Macs, iPads and Android phones; not yet on Windows.)

```
mkdir worlds
cd worlds
git clone --depth 1 https://github.com/draggett/scenery.git
cd scenery
python3 py/serve.py
```

The download is about 300 MB, and takes 650 MB on the disk. Keep it in a folder of its own, named `scenery`: the server serves the folder above it, to this machine only. Then open:

- the castle: <http://localhost:8770/scenery/scene-player.html?scene=castle&activities=1>
- the park: <http://localhost:8770/scenery/scene-player.html?scene=park>
- a small sample world to copy: <http://localhost:8770/scenery/scene-player.html?scene=starter>
- the wardrobe: <http://localhost:8770/scenery/wardrobe.html>
- the pose tool: <http://localhost:8770/scenery/pose-tool.html>

Click or tap the ground to walk there, a door to open it, a seat to sit down. A second browser window is a second visitor.

## Join in

- **Come to a meeting.** We need people to try the worlds together, on all sorts of devices. Say hello in [Discussions](https://github.com/draggett/scenery/discussions); meetings are for adults, by invitation.
- **Make an activity.** You bring the idea and the judgement, an AI assistant writes the files with you, and no programming is needed: [the tutorial](docs/activity-tutorial.md).
- **Make a world, a movement, or mend something:** [CONTRIBUTING.md](CONTRIBUTING.md) and [the developers' guide](docs/developer-guide.md).

## Guides

**Working with an AI that writes code?** It should read [AGENTS.md](AGENTS.md) first; many find it by themselves.

| I want to… | read |
| --- | --- |
| make an activity with an AI's help | [the tutorial](docs/activity-tutorial.md). The AI reads [the coach](docs/activity-coach.md), [the full guide](docs/activity-guide.md) and [the scripting language](docs/activity-scripts.md) |
| make a world | [making a world](docs/world-guide.md) |
| make or mend a movement | [the pose tool](docs/pose-tool-guide.md), and [poses from written steps](docs/pose-steps.md) |
| make a figure, clothes or a hat | [making a figure](docs/making-figures.md); [what we learned from the medieval ones](docs/medieval-avatars.md); [lessons from the cloth](docs/cloth-physics-lessons.md) |
| understand the figures, hair and faces | [figures and faces](docs/figures-and-faces.md) |
| know how it stays fast, and shared | [speed and scale](docs/speed-and-scale.md); [how everyone sees the same world](docs/shared-scene.md) |
| see how the big parts were designed | [the castle](docs/castle-plan.md); [chess](docs/chess-activity-plan.md) |
| run it for others | [running the server](docs/running-a-server.md) |
| see all the tools | [the developers' guide](docs/developer-guide.md) |
| **see where it could go, and where to help** | **[looking ahead](docs/looking-ahead.md)** |

## Privacy

If you turn your camera on, your face is followed inside your own browser and the picture never leaves it; what others are sent is the movement. A captured likeness stays in your browser, and is shown to others in the same world only if you choose to wear it.

## Licence

[Apache License 2.0](LICENSE) for the project's own work. Figures, movements, sounds and some other files were made by others and keep their own licences: [NOTICE](NOTICE), and in the page itself, `credits.html`.

This is a personal project of Dave Raggett's, made with Claude, an AI by Anthropic. Many comments in the code quote Dave's requests with their dates: they record why a thing is as it is. Some name working notes that aren't included here.
