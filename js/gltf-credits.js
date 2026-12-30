// Who made what is in a saved figure, and under which licence (js/gltf-export.js; NOTICE): written into the file, so that it goes with it.
let cat = null;
const catalogue = () => (cat ??= fetch('data/clips/catalogue.json').then((r) => r.json()));
// sources whose recordings may be passed on in a file of their own; any other, or a clip not in the catalogue, is not saved
const FREE = new Set(['rocketbox', '100style', 'cmu']);
/** A movement's { credit, licence, source }, or null: not to be passed on, or not known. */
export async function clipCredits(id) {
  const C = await catalogue(), c = C.clips.find((q) => q.id === id), s = c && C.sources[c.source]; if (!s || !FREE.has(c.source)) return null;
  const l = C.licences[s.licence]; return { source: `${s.title}, ${s.owner}, ${l.label}: ${s.url}`, credit: `${s.title}, ${s.owner}${c.source === 'rocketbox' ? '' : '; put on another skeleton'}`, licence: `${l.label} ${l.url}` };
}
export async function figureCredits(movements = [], ownFace = false) {
  const mit = await fetch('data/clips/LICENSE-rocketbox.md').then((r) => r.text());   // (MIT asks that its text goes along)
  return {
    copyright: 'Body: Microsoft Rocketbox, (c) 2020 Microsoft, MIT. Clothes: (c) 2026 Dave Raggett and contributors to scenery, Apache 2.0',
    extras: { credits: ['Microsoft Rocketbox Avatar Library, Microsoft, MIT: https://github.com/microsoft/Microsoft-Rocketbox', 'scenery, Dave Raggett and contributors, Apache 2.0: https://github.com/draggett/scenery', ...movements], 'Rocketbox licence': mit, ...(ownFace && { likeness: "The wearer's own face: to be shared only by them" }) }
  };
}
