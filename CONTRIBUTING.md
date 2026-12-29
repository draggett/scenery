# Taking part

Ideas, questions and offers of help are welcome in [Discussions](https://github.com/draggett/scenery/discussions); faults in [Issues](https://github.com/draggett/scenery/issues). For a fault, say which device and browser, and what you did. For slowness, tap the FPS figure at the foot of the page, then **Find the cause**, and copy what it says.

## An activity

Something visitors do together. Follow [the tutorial](notes/activity-tutorial.md) with an AI assistant that can read files and run commands. It is ready to send when

1. `node tools/check-activity.mjs js/activities/<id>` says so (Node 22 or later),
2. you have done it yourself in a world, with a second window as a second visitor,
3. every file has an author and a licence in its `manifest.json`.

## A world, a movement, a figure

[Making a world](notes/world-guide.md) · [the pose tool](notes/pose-tool-guide.md) · [figures and faces](notes/figures-and-faces.md)

## Code

Start with [the developers' guide](notes/developer-guide.md). Keep to plain modules, with no build step and no new dependencies unless there is no other way. The tests are the files named `*.test.mjs` (run with `node`) and `py/test_*.py` (run with `python3`); run those near what you changed. Everything must work by a tap, on a phone too, and look the same to everyone in the world.

## Licences

Send only what you made or may pass on. What you send is under the project's licence, Apache 2.0, unless its manifest names another; for pictures, sounds, shapes and movements we prefer CC0, and also take MIT and CC BY with credit. We can't take anything that forbids changes or commercial use, or music "free to use" whose licence forbids passing on the file. Say so if something was made with AI, and with what.

Someone other than its author looks at each change, for safety as well as quality, before it goes in: a world's code can do whatever a page can.

## With each other

Be kind and patient; people here differ in age, language, ability and experience. No harassment, and nobody's likeness or voice used without their consent. Tell Dave (@draggett) if something is wrong; whoever makes this a worse place for others will be asked to leave.
