// The checks of a world, on the ones here and on copies of the starter with one thing wrong each.  node tools/check-world.test.mjs
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkWorld } from './check-world.mjs';
const ROOT = resolve(import.meta.dirname, '..'); let n = 0;
for (const w of ['starter', 'park', 'castle', 'room']) { assert.deepEqual((await checkWorld(w)).problems, [], w); n++; }
const tmp = mkdtempSync(join(tmpdir(), 'world-'));
try {
  mkdirSync(join(tmp, 'scenes')); for (const d of ['js', 'packages']) symlinkSync(join(ROOT, d), join(tmp, d)); cpSync(join(ROOT, 'scenes/index.json'), join(tmp, 'scenes/index.json'));
  let k = 0;
  const wrong = async (file, change, say) => {
    const name = `w${++k}`, dir = join(tmp, 'scenes', name); cpSync(join(ROOT, 'scenes/starter'), dir, { recursive: true });
    const M = JSON.parse(readFileSync(join(dir, 'manifest.json'))); M.scene = name; writeFileSync(join(dir, 'manifest.json'), JSON.stringify(M));
    if (file) { const f = join(dir, file), d = JSON.parse(readFileSync(f)); const r = change(d); writeFileSync(f, typeof r === 'string' ? r : JSON.stringify(d)); }
    const { problems } = await checkWorld(name, tmp);
    if (say) { assert.equal(problems.length, 1, `${say}: ${problems.join(' | ')}`); assert.match(problems[0], say); } else assert.deepEqual(problems, []); n++;
  };
  await wrong(null);
  assert.match((await checkWorld('w1', tmp)).notes.join(), /never see each other/); assert.doesNotMatch((await checkWorld('starter')).notes.join(), /never see/); n += 2;
  await wrong('scene.json', () => '{ "name": ', /not proper JSON/);
  await wrong('scene.json', (d) => { d.world.portal.at = [-3.4, 9.5]; }, /arch .* 6\.5 m from where people come in/);
  await wrong('scene.json', (d) => { d.world.portal.look = [9, -6]; }, /"look" is behind it/);
  await wrong('scene.json', (d) => { delete d.licence; }, /no "licence"/);
  await wrong('scene.json', (d) => { d.camera.walk.spawn = 'door'; }, /spawns are gate, hut/);
  await wrong('scene.json', (d) => { d.world.parts[0].part = 'watermill'; }, /no file scenes\/w\d+\/parts\/watermill\.js/);
  await wrong('scene.json', (d) => { d.world.parts[0].part = '../mill'; }, /not a part's name/);
  await wrong('scene.json', (d) => { d.world.activities = ['juggling']; }, /no activity "juggling"/);
  await wrong('scene.json', (d) => { d.world.music = { building: 'cafe' }; }, /no such building/);
  await wrong('site.json', (d) => { d.objects[1].id = 'oak'; }, /two things are called "oak"/);
  await wrong('site.json', (d) => { d.objects[0].at = [90, 0]; }, /outside the bounds/);
  await wrong('site.json', (d) => { d.objects[0].type = 'fountain'; }, /no package the world uses builds "fountain"/);
  await wrong('site.json', (d) => { d.objects[3].storeys[0].furniture[0].type = 'throne-of-ice'; }, /which nothing makes/);
  await wrong('manifest.json', (d) => { d.uses = d.uses.filter((u) => u.package !== 'hedges'); }, /doesn't use the package "hedges"/);
  await wrong('manifest.json', (d) => { d.uses[0].id = 'old'; }, /pins another version/);
  await wrong('manifest.json', (d) => { d.scene = 'starter'; }, /but the folder is/);
  assert.match((await checkWorld('nowhere', tmp)).problems[0], /no folder/); assert.match((await checkWorld('My World', tmp)).problems[0], /small letters/); n += 2;
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`${n} checks pass`);
