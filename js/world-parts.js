// A world's own code (Dave, 27 Dec: "I anticipate adding new worlds myself and enabling others to do the same"). The player knows no
// world by name: scene.json's world.parts lists what this one brings,
//   { "part": "minstrels", ...its settings }                 scenes/<this world>/parts/minstrels.js
//   { "part": "horses", "from": "castle", ...its settings }  another world's
// and each file's default export makes it: async (settings, page) -> the part, an object with any of
//   props()          things to draw, made before the scene is shown (js/activities/props.js primitive)
//   ready()          the scene is shown: figures and animals may be added now
//   update(now, dt)  each frame (ms, s)
//   sound(now)       each frame, for what is heard; on: the music button's state, set on it
//   agents()         who is about, for people walking to give way to: [{ key, p: [x, z], v: [x, z] }]
//   figures(f)       the world's shared figures changed; change(f, patch, t): a change to them with no server
//   animals()        what activities may move (js/activities.js ctx.animals)
//   remove()         another world is loaded: take away all it added
// `page` is what the player lends it (scene-player.html); notes/world-guide.md says what is in it. A part that fails is reported and left out: the world loads
// without it. Parts are the world's own code and can do what the page can, so a world is reviewed before it is taken in.

const NAME = /^[a-z0-9][a-z0-9-]*$/;

export class WorldParts {
  constructor(page, load = (url) => import(url)) { this.page = page; this.load1 = load; this.list = []; this.isOn = true; this.said = {}; }

  /** The parts of a world, in the order it lists them (the ones of the world before are taken away first). */
  async load(world, specs = []) {
    this.clear(); const turn = this.turn = {};
    const made = await Promise.all(specs.map(async (s) => {
      try {
        const { part, from = world, ...settings } = s;
        if (!NAME.test(part || '') || !NAME.test(from)) throw new Error('a part has a name of small letters, digits and hyphens, and so has the world it is from');
        const make = (await this.load1(new URL(`../scenes/${from}/parts/${part}.js`, import.meta.url).href)).default;
        if (typeof make !== 'function') throw new Error('its file has no default export to make it');
        return { name: part, part: await make(settings, this.page) };
      } catch (e) { console.warn(`part ${s?.part}:`, e); return null; }
    }));
    const kept = made.filter((m) => m?.part);
    if (this.turn !== turn) { for (const m of kept) m.part.remove?.(); return; }   // (yet another world asked for meanwhile)
    this.list = kept; this.on = this.isOn;
  }

  /** Each part's `hook`, one that throws not stopping the others (and not filling the console: once every 5 s). */
  #each(hook, ...a) {
    const out = [];
    for (const m of this.list) {
      if (typeof m.part[hook] !== 'function') continue;
      try { out.push(m.part[hook](...a)); } catch (e) { const k = `${m.name}.${hook}`, t = Date.now(); if (t - (this.said[k] || 0) > 5000) { this.said[k] = t; console.error(`part ${k}`, e); } }
    }
    return out;
  }
  find(name) { return this.list.find((m) => m.name === name)?.part ?? null; }
  props() { return this.#each('props').flat().filter(Boolean); }
  ready() { for (const p of this.#each('ready')) p?.catch?.((e) => console.warn('part', e)); }
  update(now, dt) { this.#each('update', now, dt); }
  sound(now) { this.#each('sound', now); }
  agents() { return this.#each('agents').flat().filter(Boolean); }
  async figures(f) { await Promise.all(this.#each('figures', f)); }
  change(f, patch, t) { this.#each('change', f, patch, t); }
  animals() { return this.#each('animals').find(Boolean) ?? null; }
  get on() { return this.isOn; }
  set on(v) { this.isOn = !!v; for (const m of this.list) m.part.on = this.isOn; }
  clear() { this.turn = null; this.#each('remove'); this.list = []; }
}
