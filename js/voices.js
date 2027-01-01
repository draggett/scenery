// Voices for seated conversations (Dave, 1 Dec: voices as people talk to each other on the benches).
// The browser's own speech synthesis (Web Speech API, the system's voices; nothing is downloaded or
// sent anywhere) speaks short lines chosen for where the group is; a speaker finishes before someone
// answers; the speaking avatar's jaw follows the words. Only one group can be heard at a time (the
// speech queue is shared), so the nearest group within earshot is voiced, louder as you come closer;
// the others go on silently, with the same turns and mouths, timed as if spoken.

const FEMALE = /samantha|karen|moira|tessa|serena|kate|fiona|victoria|allison|ava|susan|zira|hazel|female|martha|catherine|nicky|libby|sonia|maisie/i;
const MALE = /daniel|alex|oliver|tom|arthur|aaron|gordon|rishi|\bmale|david|mark|george|james|ryan|thomas/i;

// macOS's novelty voices (and the robotic "Eloquence" ones) are left out; British voices come first
const NOVELTY = /bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|junior|ralph|fred|kathy|grandma|grandpa|eddy|flo\b|reed|rocko|sandy|shelley/i;
let voiceList = [];
function loadVoices() {
  const all = (window.speechSynthesis?.getVoices() || []).filter((v) => /^en(-|_|$)/i.test(v.lang));
  const good = all.filter((v) => !NOVELTY.test(v.name));
  voiceList = (good.length ? good : all).sort((a, b) => (/GB/i.test(b.lang) ? 1 : 0) - (/GB/i.test(a.lang) ? 1 : 0));
}
if (window.speechSynthesis) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

/** A voice for a speaker: by sex, the k-th of its kind (so a group's voices differ); pitch to taste. */
export function voiceFor(sex, k) {
  if (!voiceList.length) loadVoices();
  const kind = voiceList.filter((v) => (sex === 'f' ? FEMALE : MALE).test(v.name));
  const pool = kind.length ? kind : voiceList;
  const v = pool.length ? pool[k % pool.length] : null;
  return { voice: v, pitch: kind.length ? 1 : (sex === 'f' ? 1.25 : 0.8), rate: 0.95 + 0.1 * ((k * 37) % 3) / 2 };
}

// Short lines, by setting; each conversation walks through one topic, speakers taking turns.
const TOPICS = {
  park: [
    ['Lovely afternoon, isn’t it?', 'It really is. I nearly stayed indoors.', 'Glad you didn’t. Look at those clouds.', 'Proper summer clouds. They’ll be gone by evening.'],
    ['Have you seen the cherry trees by the avenue?', 'The pink ones? They’re beautiful this year.', 'Someone told me they were planted fifty years ago.', 'They’ve certainly settled in.'],
    ['Do you come here often?', 'Most mornings, before work.', 'I prefer the evenings. Quieter.', 'Fewer dogs, too.'],
    ['Those roses are coming on nicely.', 'The gardener’s in the cottage over there, I think.', 'Lucky them, living in a park.', 'I suppose the lawn mowing never ends.'],
    ['Shall we get a coffee at the café?', 'In a minute. It’s too nice to go in.', 'Fair enough. Five more minutes.', 'Ten. I’m not in a hurry.']
  ],
  cafe: [
    ['How’s your coffee?', 'Strong. Just how I like it.', 'Mine’s gone cold already. I talk too much.', 'You do. Get another one.'],
    ['Have you tried the carrot cake?', 'Not yet. Is it good?', 'It’s the best thing on the menu.', 'Then I’ll have a slice. For research.'],
    ['It’s busy in here today.', 'Everyone’s come in from the park.', 'Can’t blame them. Those chairs are comfier than the benches.', 'And there’s cake.']
  ],
  meeting: [
    ['Shall we make a start?', 'Yes, let’s go round the table.', 'I can begin with the update on the garden plans.', 'Go ahead, we’re listening.'],
    ['What’s next on the agenda?', 'The open day in the park.', 'We’ll need more benches by the ring.', 'And someone to run the café stall.'],
    ['Any other business?', 'Just one thing. The hedge by the north gate needs cutting.', 'I’ll ask the gardener.', 'Then I think we’re done. Thank you all.']
  ],
  // the castle in the mountains (docs/castle-plan.md)
  castle: [
    ['What a view from up here.', 'You can see right down the valley.', 'And the waterfalls. I could watch them all day.', 'Wait till you see it from the battlements.'],
    ['Are you going to try the archery?', 'I might. I’ve never held a bow.', 'Nor have I. We can be hopeless together.', 'Deal. After the jugglers.'],
    ['Cold up here, isn’t it?', 'The snow’s not far above us.', 'I’m glad there’s a fire in the hall.', 'Let’s go in after this.'],
    ['Have you been up the north tower?', 'Not yet. Is it worth the climb?', 'Every step. You can see the glacier.', 'Then I’ll go up before the light goes.']
  ],
  hall: [
    ['Pass the bread, would you?', 'Here you are. It’s still warm.', 'They baked it in the kitchens this morning.', 'You can tell.'],
    ['Are the musicians playing tonight?', 'After supper, I heard.', 'Good. I want to dance.', 'You always say that, then sit by the fire.'],
    ['That fireplace is enormous.', 'You could roast an ox in it.', 'I think they once did.', 'I’ll stick to the stew.']
  ],
  home: [
    ['Would you like a cup of tea?', 'I’d love one, thanks.', 'Milk? Sugar?', 'Just milk, please.'],
    ['How was your day?', 'Busy. The café was packed.', 'Sit down and put your feet up.', 'I intend to.'],
    ['The fire’s nice tonight.', 'I found some dry logs in the shed.', 'We should eat in here.', 'Good idea. I’ll lay the table.']
  ]
};

/**
 * The setting of a seat group from its label: 'park', 'cafe', 'meeting' or 'home'. A world may give its
 * own rules (scene.json world.talk: { rules: [{ match: regexp source, setting }], default }), tried first.
 */
export function settingOf(label = '', talk = null) {
  for (const r of talk?.rules || []) if (new RegExp(r.match, 'i').test(label) && TOPICS[r.setting]) return r.setting;
  if (talk?.default && TOPICS[talk.default]) return talk.default;
  if (/meeting|office/i.test(label)) return 'meeting';
  if (/caf/i.test(label)) return 'cafe';
  if (/cottage/i.test(label)) return 'home';
  return 'park';
}

/**
 * A conversation between seated avatars. update(now, voiced, volume) advances turns; members[i].av
 * gets kTarget (talking clip), mouth (jaw) and lookAt set by the page from `speaker` and `target`.
 */
export class Conversation {
  constructor(members, setting, rand = Math.random) {   // (rand: the same numbers on every device, for the same talk)
    this.rand = rand;
    this.members = members; this.setting = setting;
    this.topics = (TOPICS[setting] || TOPICS.park).map((t) => t.slice());
    this.topic = Math.floor(rand() * this.topics.length); this.line = 0;
    this.speaker = 0; this.next = 0; this.speaking = null; this.voiced = false; this.utter = null;
    this.mouthPhase = 0;
  }

  #nextLine() {
    const t = this.topics[this.topic];
    if (this.line >= t.length) { this.topic = (this.topic + 1) % this.topics.length; this.line = 0; }
    return this.topics[this.topic][this.line++];
  }

  #nextSpeaker() {
    const n = this.members.length;
    if (n < 2) return 0;
    let k = this.speaker; while (k === this.speaker) k = Math.floor(this.rand() * n);
    return k;
  }

  /** Someone else (the user) is speaking: stop mid-line and wait (Dave, 2 Dec: the others should listen). */
  pause() {
    if (this.paused) return;
    this.silence();
    this.speaking = null; this.paused = true;
    this.members.forEach((m) => { m.av.mouth = 0; });
  }
  /** They have finished: someone answers after a short pause. */
  resume(t) {
    if (!this.paused) return;
    this.paused = false; this.next = t + 0.5 + Math.random() * 0.7;
  }

  /** Stop speaking aloud (another group is nearer, or voices are off). */
  silence() {
    if (this.utter) { this.utter.onend = null; this.utter.onboundary = null; this.utter = null; window.speechSynthesis?.cancel(); }
    this.voiced = false;
  }

  /** t: seconds. voiced: speak aloud; volume 0–1. Returns nothing; read speaker / talking / mouth. */
  update(t, dt, voiced, volume) {
    if (this.paused) { this.members.forEach((m) => { m.av.mouth = 0; }); return; }
    if (!voiced && this.voiced) this.silence();
    if (this.speaking && t > this.speaking.until && !this.utter) this.#end(t);
    if (!this.speaking && t >= this.next) this.#start(t, voiced, volume);
    if (this.utter) this.utter.volume = volume;
    // the jaw: open–close at about syllable rate while speaking, with a little irregularity
    const talking = !!this.speaking;
    this.mouthPhase += dt * (talking ? 9.5 + 3 * Math.sin(t * 1.7) : 0);
    const open = talking ? Math.max(0, Math.sin(this.mouthPhase)) * (0.55 + 0.45 * Math.abs(Math.sin(t * 2.3 + 1.1))) : 0;
    this.members.forEach((m, i) => { m.av.mouth = i === this.speaker ? open : 0; });
  }

  #start(t, voiced, volume) {
    this.speaker = this.#nextSpeaker();
    const text = this.#nextLine();
    const words = text.split(/\s+/).length;
    this.speaking = { text, until: t + 0.45 + words * 0.36 };      // the silent timing
    this.voiced = voiced;
    if (voiced && window.speechSynthesis && voiceList.length) {
      const m = this.members[this.speaker], v = voiceFor(m.av.armature, this.speaker);
      const u = new SpeechSynthesisUtterance(text);
      if (v.voice) u.voice = v.voice;
      u.pitch = v.pitch; u.rate = v.rate; u.volume = volume;
      u.onend = () => { if (this.utter === u) { this.utter = null; this.#end(performance.now() / 1000); } };
      u.onerror = () => { if (this.utter === u) { this.utter = null; } };
      this.utter = u;
      this.speaking.until = t + 20;                              // until the voice says it has finished
      speechSynthesis.speak(u);
    }
  }

  #end(t) {
    this.speaking = null;
    this.next = t + 0.35 + this.rand() * 0.6;                   // a short pause before the answer
  }
}
