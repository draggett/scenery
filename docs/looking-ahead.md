# Looking ahead

For discussion, December 2026. Where this project could go, and where help would count. Nothing here is built unless it says so, and nothing is promised. Efforts are rough guesses for one developer working with an AI. Say what you think in [Discussions](https://github.com/draggett/scenery/discussions).

## In short

1. **What keeps people is each other**, and a reason to come at a certain time. Small groups and regular evenings come first.
2. **Safety comes before strangers**: mute, block and report, and a server that checks what pages tell it.
3. **Anyone should be able to contribute**, because most of what they send *can't* do harm. Activity scripts are made that way already.
4. **Bigger worlds** are mostly known engineering. **Crowds** are harder. **Richer faces** can go on beside either.

## 1. Why people come back

What research says, briefly. Newcomers to VRChat stay when they [make their own meaning out of a place with no goals](https://arxiv.org/abs/2603.25223). Feeling that others are really there [is what meets people's needs](https://arxiv.org/abs/2602.12764); how real the *place* feels had no direct effect. And logs from a social VR platform show [many small, tight groups](https://arxiv.org/abs/2509.23654), not one great crowd. These are surveys, interviews and one platform's logs: signs, not proof.

So, in the order we expect to matter:

1. **Coming together at a set time.** Chess on Thursdays, a feast, evensong with the bell. That needs a calendar, an invitation that is just a link, and a host with a few powers (light the candles, start the music, ask for quiet).
2. **Friends**: to see who is here before entering, arrive beside them, find them again. It needs lasting accounts, which exist so far only in the pose tool.
3. **Something to get good at.** Chess is. A bell rung well or badly would be. The activity kit can't yet judge skill.
4. **Something of one's own that lasts**: a room to furnish, a book of evenings, an activity you made that others use.
5. **A world that changes** by season and time of day, whoever is there.
6. **Easy to enter**: a link, any device, ten seconds; no app and no headset.

Newcomers should be **met**: an empty castle is the likeliest reason not to return. Made-up people help, if they are plainly marked as made up. Daily-streak rewards, paid chance, points that run out and messages that nag are left out on purpose.

## 2. Safety

**None of this is built.** Today's protections are a shared password in front of the server, and one's own microphone. In order:

1. **Mute, block and report** for each person.
2. **The server checks what pages say.** Now it trusts them: a page that someone has changed could walk through walls, or ask to hear a conversation elsewhere in the world. The server knows where people are, and must decide what they can hear. **If you run a server, invite only people you trust.**
3. **Lasting accounts**, so that a block or a ban means something.
4. **Hosts with powers**, a record of what they did, and an appeal.
5. **Limits on how fast** anyone can join, speak, move things or send things in.

Faces stay in their owner's browser unless shown by choice. A likeness is made only by its owner, live, from a camera, and nothing speaks or acts with it while they are away. The closer the likeness, the more that matters.

## 3. Other people's activities and worlds

**Make it impossible to do harm, rather than hard to get past a reviewer.** Reviewing grows with what is sent in; limits don't.

| kind | what it could do wrong | how it is held |
| --- | --- | --- |
| **An activity script** | annoy: too loud, in the way, rude words | the language has no word for the network, the page or another person's data, and endless loops are stopped. **Built** |
| **A world's plan**, as data | trap people, be ugly or slow | checked for faults and missing pieces. *Partly built* |
| **Models, pictures, sounds** | stolen, indecent, huge; or made to upset the program that reads them | limits on size and kind, each file read and written afresh. *Not built* |
| **Program code**: a world's `parts`, a package's builder | **anything the page can do** | a person reads it. A sealed box for it is wanted: a worker or a frame from another address, given only a short list of requests |

Better than a sealed box is to need code less: each time someone writes code for lack of a word in the scripts, consider adding the word.

**The way in**, as we imagine it:

1. The maker runs the same checks we do, before sending. *Built.*
2. Machine checks: form, sizes, licences, tests with two visitors and a latecomer, speed on a slow device. A check that fails to run counts as a failure.
3. An AI reads it and writes a page for the reviewer. It may hold a thing or send it back, never approve it, and must treat everything in a package as material, not instructions.
4. New things are tried first by people who chose to see them, marked as new.
5. A person says yes: is it kind, is it any good, does it belong here?
6. The exact files are approved, by a number made from their contents; a change goes round again.
7. Each world chooses what it takes. A castle needn't take a disco.
8. One switch withdraws a thing everywhere, and people can report it by tapping it.

People's time goes where the risk is: scripts and plans mostly by machine and a trial, pictures and sounds with one person's look, code read by two. Makers earn trust by accepted work over time. Reviewers come from the makers, and never judge their own work.

Until most of that exists, contributions come as pull requests and are read by hand: [CONTRIBUTING.md](../CONTRIBUTING.md).

## 4. Bigger worlds

A world is one piece now, about 100 m across, loaded whole. Drawing isn't the first wall; loading, memory and finding one's way are.

| what is needed | why | effort |
| --- | --- | --- |
| **Tiles** of about 40 m, loaded near by and dropped far off | memory and first loading stay the same however big the world | 2-3 weeks |
| **Plainer versions far away**: trees as pictures, buildings as shells | weaker devices can look down a street | 1-2 weeks |
| **Shadows that follow the viewer** in two or three rings | one shadow map stretched over a town is a blur | 2-3 days |
| **Repeated things drawn together** (lamps, benches, windows) | a street has thousands | 1-2 days |
| **Finding the way in two steps**: streets, then the last few metres | a 300 m route now gives up | 3-5 days |
| **A plan for many authors**: each tile its own file and owner | a town isn't written by one person | 1-2 weeks |

Making the buildings is the real work. A plan already builds a house from a few lines, so an AI can write them, as it now writes activities. Missing are more kinds of wall, roof and window, streets, land that isn't flat, and a **coach for buildings** like the one for activities. An empty big world is worse than a full small one, so size should follow visitors.

## 5. Crowds in one place

In a square with 500 people, all are near, so what each person receives must have a ceiling.

- **Seen:** the nearest dozen in full; up to 100 or so with ready-made movements played by the graphics chip; beyond that, small flat pictures of people.
- **Heard:** the few nearest voices clearly, the rest as a murmur that grows with their number.
- **Sent:** the nearest often, the rest twice a second, in numbers rather than text.
- **More machines:** either several copies of a place with friends kept together, which is cheap, or areas with a server each and a handover between them, which is not. Copies first.

Before all of it: **an evening with 20 real people.** Only pretend ones have been tried in numbers so far ([speed-and-scale.md](speed-and-scale.md)).

## 6. Richer faces

Twenty-eight face bones move skin but can't fold it, and the camera's face finder misses frowns and cheeks ([figures-and-faces.md](figures-and-faces.md)).

| step | what it would bring | effort |
| --- | --- | --- |
| **Rocketbox's own face shapes**, a later release with 48 facial movements and 15 mouth shapes | cheeks that bulge, lips that press and roll. To check first: do they fit our reshaped heads? | 1-2 weeks |
| **Shapes carried over from GNM**, whose expressions come from scans | subtler, and the same for every figure | 2-4 weeks |
| **More of one's own lines**: disgust, pressed lips, a one-sided smile | more recognisably you | days for each |
| **Eyes**: small jumps, blinks with speech | the cheapest gain in seeming alive | days |
| **A better reading of brows and cheeks** by a small network | the frown | a month, and faces that people have agreed to give |

## Where to start, if you'd like to help

- **Come to an evening**, on whatever device you have, and say what went wrong.
- **Follow a guide** as a newcomer and tell us where you got stuck. No newcomer has yet.
- **Try it on Windows or Linux.** It hasn't been.
- **Music for the park** that may be passed on: CC0, or CC BY with credit. This copy has one record, a Charleston of 1925: the café is silent, and so are the salsa and the street dances.
- **Make an activity** ([tutorial](activity-tutorial.md)) **or a world** ([guide](world-guide.md)).
- **For developers:** mute, block and report; the server's checks; the tables above with efforts in days.

And look out for joining with others: [KHR_interactivity](https://github.com/KhronosGroup/glTF/blob/main/extensions/README.md), simple behaviour inside a 3D model file, could let worlds bring in things made with other tools.
