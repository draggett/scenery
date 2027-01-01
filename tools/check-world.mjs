#!/usr/bin/env node
// Is a world whole, before anyone opens it: its files, words, places, furniture, packages, parts and activities (docs/world-guide.md).
//   node tools/check-world.mjs starter [castle ...]     (no name: every world here)
import { listed as activitiesOf } from '../js/activities.js';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), NAME = /^[a-z0-9][a-z0-9-]*$/;
const PARTS = ['props', 'ready', 'update', 'sound', 'agents', 'figures', 'change', 'animals', 'remove'];

/** What is wrong with a world, in plain words: { problems, notes } (files: root, for the checks of this tool). */
export async function checkWorld(name, root = ROOT) {
  const problems = [], notes = [], bad = (t) => problems.push(t), dir = join(root, 'scenes', name);
  const json = (f, must = true) => { const p = join(dir, f); if (!existsSync(p)) { if (must) bad(`${f} is missing`); return null; } try { return JSON.parse(readFileSync(p, 'utf8')); } catch (e) { bad(`${f} is not proper JSON: ${e.message}`); return null; } };
  if (!NAME.test(name)) bad(`the folder's name "${name}": small letters, digits and hyphens only`);
  if (!existsSync(dir)) { bad(`there is no folder scenes/${name}`); return { problems, notes }; }
  const S = json('scene.json'); if (!S) return { problems, notes };
  const W = S.world || {};
  for (const k of ['name', 'credit', 'licence']) if (!S[k]) bad(`scene.json has no "${k}"`);
  if (!W.noun) notes.push('scene.json world.noun is not given: the lobby says "Enter the world"');
  if (!S.site) { if (!S.meshes?.length) bad('scene.json has neither a "site" (a plan) nor "meshes" (a model)'); }
  const T = S.site ? json(S.site) : null, spawn = S.camera?.walk?.spawn;
  let M = json(typeof S.packages === 'string' ? S.packages : 'manifest.json', !!S.packages);
  if (T) {
    if (T.format !== 'scenery-site/1') bad(`${S.site}: "format" should be "scenery-site/1"`);
    const [[x0, z0], [x1, z1]] = Array.isArray(T.bounds?.[1]) ? T.bounds : [[0, 0], [0, 0]]; if (!(x1 > x0 && z1 > z0)) bad(`${S.site}: "bounds" should be [[west, north], [east, south]] in metres`);
    const inside = (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= z0 && p[1] <= z1, seen = new Set();
    for (const o of T.objects || []) {
      if (!o.id) bad(`${S.site}: a ${o.type || 'thing'} has no "id"`); else if (seen.has(o.id)) bad(`${S.site}: two things are called "${o.id}"`); seen.add(o.id);
      if (o.at && !inside(o.at)) bad(`${S.site}: "${o.id}" at [${o.at}] is outside the bounds`);
    }
    if (!T.spawns?.length) bad(`${S.site}: no "spawns": nowhere to come in`);
    for (const s of T.spawns || []) if (!inside(s.at)) bad(`${S.site}: the spawn "${s.id}" is outside the bounds`);
    { const s = (T.spawns || []).find((k) => k.id === spawn) || T.spawns?.[0], P = W.portal?.at, d = s && P ? Math.hypot(s.at[0] - P[0], s.at[1] - P[1]) : 99;   // (people come in up to 4.3 m round the spawn: js/arrive.js; the arch asks from 4.2 m)
      if (d < 8.5) bad(`the arch (world.portal) is ${d.toFixed(1)} m from where people come in: put it 8.5 m off or more, so that nobody arrives in it`);
      const L = W.portal?.look, a = (W.portal?.yaw || 0) * Math.PI / 180; if (P && L && ((L[0] - P[0]) * Math.sin(a) + (L[1] - P[1]) * Math.cos(a)) * (W.portal.out === -1 ? -1 : 1) <= 0) bad('the arch (world.portal): "look" is behind it, but people come out of its front: name a place before its front, such as the entrance'); }
    if (spawn && !(T.spawns || []).some((s) => s.id === spawn)) bad(`scene.json camera.walk.spawn is "${spawn}", but the spawns are ${(T.spawns || []).map((s) => s.id).join(', ') || 'none'}`);
    // the packages: here, as pinned, and enough for all there is
    const builds = new Set(), furniture = new Set();
    if (S.packages && M) {
      const here = JSON.parse(readFileSync(join(root, 'packages/index.json'), 'utf8')).packages;
      for (const u of M.uses || []) {
        const p = here.find((q) => q.name === u.package); if (!p) { bad(`manifest.json uses the package "${u.package}", which isn't here (there are ${here.map((q) => q.name).join(', ')})`); continue; }
        if (p.id !== u.id) bad(`manifest.json pins another version of "${u.package}" than the one here: python3 py/check_manifest.py scenes/${name} --update`);
        const pkg = JSON.parse(readFileSync(join(root, 'packages', u.package, 'package.json'), 'utf8')); for (const b of pkg.builds || []) { builds.add(b.object); builds.add(b.type); }
        if (pkg.furniture) await import(new URL(`../${pkg.entry}`, import.meta.url)); for (const f of pkg.furniture || []) furniture.add(f);
      }
      const known = (t) => { for (let q = t; q; q = q.includes('.') ? q.slice(0, q.lastIndexOf('.')) : '') if (builds.has(q)) return true; return false; };
      for (const o of T.objects || []) if (!known(o.type)) bad(`${S.site}: no package the world uses builds "${o.type}" ("${o.id}"): it would be left out`);
      if (T.hedges?.length && !(M.uses || []).some((u) => u.package === 'hedges')) bad(`${S.site} has hedges, but the world doesn't use the package "hedges"`);
      if ((T.regions || []).some((q) => q.type === 'bed') && !(M.uses || []).some((u) => u.package === 'flower-beds')) bad(`${S.site} has flower beds, but the world doesn't use the package "flower-beds"`);
    }
    const { FURNITURE } = await import('../js/buildings.js'), used = (T.objects || []).filter((o) => o.storeys);
    for (const b of used) b.storeys.forEach((st, k) => { for (const f of st.furniture || []) if (!FURNITURE[f.type]) bad(`${S.site}: "${b.id}" storey ${k} has a "${f.type}", which nothing makes`); });
    for (const k of ['music', 'chant']) if (W[k]?.building && !(T.objects || []).some((o) => o.id === W[k].building)) bad(`scene.json world.${k}.building is "${W[k].building}": no such building`);
  }
  if (M?.scene && M.scene !== name) bad(`manifest.json says "scene": "${M.scene}", but the folder is ${name}`);
  if (W.lobby && !(Array.isArray(W.lobby.at) && W.lobby.at.length === 3)) bad('scene.json world.lobby.at should be [x, y, z]');
  // its own code
  for (const s of W.parts || []) {
    const from = s.from || name, f = join(root, 'scenes', from, 'parts', `${s.part}.js`);
    if (!NAME.test(s.part || '')) { bad(`scene.json world.parts: "${s.part}" is not a part's name`); continue; }
    if (!existsSync(f)) { bad(`scene.json world.parts: no file scenes/${from}/parts/${s.part}.js`); continue; }
    try { if (typeof (await import(f)).default !== 'function') bad(`parts/${s.part}.js: "export default" the function that makes it`); } catch (e) { bad(`parts/${s.part}.js: ${e.message}`); }
    if (!PARTS.some((h) => new RegExp(`\\b${h}\\b`).test(readFileSync(f, 'utf8')))) notes.push(`parts/${s.part}.js has none of ${PARTS.join(', ')}: it does nothing`);
  }
  for (const { id } of activitiesOf(W.activities).values()) if (!existsSync(join(root, 'js/activities', id, 'manifest.json'))) bad(`scene.json world.activities: there is no activity "${id}"`);
  // listed, for others to find
  const L = JSON.parse(readFileSync(join(root, 'scenes/index.json'), 'utf8')).scenes || []; if (!L.some((s) => s.name === name)) notes.push('not listed in scenes/index.json: it opens on this machine only');
  // a sample, where nobody meets: right for the starter, and easily left in a copy of it
  const listed = L.find((s) => s.name === name);
  if (W.sample && !listed?.sample) notes.push('scene.json world.sample is true: a sample to copy, where visitors never see each other. Take the line out for people to meet here (and the signpost from world.parts)');
  if (listed?.sample && !W.sample) bad('scenes/index.json lists it as a sample, but scene.json has no "sample": true in "world"');
  return { problems, notes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ask = process.argv.slice(2), all = ask.length ? ask : readdirSync(join(ROOT, 'scenes')).filter((n) => existsSync(join(ROOT, 'scenes', n, 'scene.json')));
  for (const n of all) { const { problems, notes } = await checkWorld(n); console.log(`${n}: ${problems.length ? `${problems.length} to put right` : 'ready'}`); for (const p of problems) console.log(`  - ${p}`); for (const p of notes) console.log(`  (${p})`); if (problems.length) process.exitCode = 1; }
}
