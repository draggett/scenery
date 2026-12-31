#!/usr/bin/env node
// Our own figures that activities and worlds put about, finished beforehand (js/figure-blocks.js): their shape and their pictures as blocks, packed with Brotli.
//   node tools/figure-blocks.mjs [look ...]     those not made yet, or whose files have changed since; named: those, whatever has changed
//   --check                                     only say which are out of date
//   --plain                                     the files unpacked beside them (not for git): for trying Safari over plain http, which doesn't take Brotli
// Run it again after a change to a figure's pictures, or to the code that dresses them (js/avatar.js, js/dress.js, js/fabric.js: not noticed by itself).
// About five minutes for all. Needs Chrome, Chromium or Edge (CHROME=<path>), run unseen with a profile of its own.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as C } from 'node:zlib';
import { BODIES } from '../js/avatar.js';
import { LOOKS } from '../js/looks.js';

/** Who is made: every body there is (any of them may walk, dance or sit about: scene-player.html, scenes/park/parts/dance.js), and the looks of js/looks.js that worlds and activities show (js/activities/serving-ale). */
export const WHO = [...BODIES.map(([id]) => id), 'farmer', 'maid'];
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), OUT = join(ROOT, 'data/blocks/figures'), LIST = join(OUT, 'index.json'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sum = (f) => createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16), listed = () => (existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : { figures: {} });
const lookOf = (name) => LOOKS[name] ?? { body: name }, wearOf = (name) => JSON.stringify([lookOf(name).body, lookOf(name).wear ?? null]);
/** Which are missing, or not made from what is there now. (A file that isn't here, one of ../head's or the bodies', isn't judged.) */
export function outOfDate() {
  const l = listed().figures;
  return WHO.filter((w) => !l[w] || l[w].wear !== wearOf(w) || !existsSync(join(OUT, w, 'shape.bin.br')) || Object.entries(l[w].from).some(([f, s]) => existsSync(join(ROOT, f)) && sum(join(ROOT, f)) !== s));
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--plain'), plain = process.argv.includes('--plain'), old = outOfDate(); if (args.includes('--check')) { console.log(old.length ? `out of date: ${old.join(', ')}` : 'all up to date'); process.exitCode = old.length ? 1 : 0; return; }
  const todo = args.length ? args : old; for (const w of todo) if (!WHO.includes(w)) throw new Error(`${w}: not one of ${WHO.join(', ')}`);
  if (!todo.length) return console.log('all up to date');
  const exe = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
    'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => p && existsSync(p)); if (!exe) throw new Error('no Chrome, Chromium or Edge found: give its path as CHROME=<path>');
  let head = null; for (let d = dirname(ROOT); !head && d !== dirname(d); d = dirname(d)) if (existsSync(join(d, 'head/data/bodies'))) head = join(d, 'head');
  // ---- this folder and ../head for the page, which sends back what it has made
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png' }, sent = new Map(), read = new Map(), packing = [];
  const server = createServer((q, r) => {
    const path = decodeURIComponent(q.url.split('?')[0]);
    if (q.method === 'POST') { const parts = []; q.on('data', (b) => parts.push(b)); q.on('end', () => { sent.set(path.slice(1), Buffer.concat(parts)); r.end('ok'); }); return; }
    const top = path.startsWith('/scenery/') ? [ROOT, path.slice(9)] : path.startsWith('/head/') && head ? [head, path.slice(6)] : null, f = top && resolve(top[0], top[1]);
    if (path === '/scenery/blank') { r.setHeader('Content-Type', 'text/html'); return r.end('<!doctype html><title>figures</title>'); }
    if (!f || !f.startsWith(top[0] + sep) || !existsSync(f)) { r.statusCode = 404; return r.end(); }
    try { const b = readFileSync(f); if (top[0] === ROOT && !/\.js$/.test(f)) read.set(path.slice(9), f); r.setHeader('Content-Type', TYPES[extname(f)] ?? 'application/octet-stream'); r.setHeader('Cache-Control', 'no-store'); r.end(b); } catch { r.statusCode = 404; r.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const tmp = mkdtempSync(join(tmpdir(), 'figure-blocks-')), prof = join(tmp, 'profile'); let chr;
  const end = () => { chr?.kill(); server.close(); server.closeAllConnections(); }; for (const g of ['SIGINT', 'SIGTERM']) process.on(g, () => { end(); process.exit(1); });
  try {
    chr = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--mute-audio', 'about:blank'], { stdio: 'ignore' });
    const pf = join(prof, 'DevToolsActivePort'); for (let i = 0; !existsSync(pf); i++) { if (i > 150) throw new Error('the browser didn\'t start'); await wait(100); } await wait(150);
    const port = readFileSync(pf, 'utf8').split('\n')[0], page = async () => {
      const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(`http://127.0.0.1:${server.address().port}/scenery/blank`)}`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no answer from the browser')); });
      const run = (expression) => new Promise((ok, no) => { ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id !== 1) return; const e = d.error?.message ?? d.result.exceptionDetails?.exception?.description; if (e) no(new Error(e)); else ok(d.result.result.value); }; ws.onclose = () => no(new Error('the browser stopped')); ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
      return { run, close: () => { ws.onclose = null; ws.close(); return fetch(`http://127.0.0.1:${port}/json/close/${t.id}`); } };
    };
    const list = listed();
    for (const look of todo) {   // (a page each: its caches would hide which files the next was made from)
      read.clear(); const p = await page(); await wait(300);
      await p.run(`(async () => { const [{ wornBy, WARDROBE }, { dress }, { Avatar }, F] = await Promise.all(['wardrobe', 'dress', 'avatar', 'figure-blocks'].map((m) => import('/scenery/js/' + m + '.js')));
        const L = ${JSON.stringify(lookOf(look))}, w = wornBy(L.body, L.wear), O = w && WARDROBE[w.outfit], av = w ? await dress(w.outfit, L.body, { without: O.without, collar: O.collar, painted: O.painted, cloths: w.cloths ?? null }) : await Avatar.load(L.body);
        for (const [f, b] of Object.entries(F.filesOf(av))) await fetch('/' + ${JSON.stringify(look)} + '/' + f, { method: 'POST', body: b }); })()`);
      await p.close(); const from = Object.fromEntries([...read].sort().map(([n, f]) => [n, sum(f)])), dir = join(OUT, look), mine = [...sent].filter(([n]) => n.startsWith(`${look}/`)); for (const [n] of mine) sent.delete(n);
      packing.push((async () => {
        const all = await Promise.all(mine.map(async ([n, b]) => [n, b, await promisify(brotliCompress)(b, { params: { [C.BROTLI_PARAM_QUALITY]: 11, [C.BROTLI_PARAM_LGWIN]: 24, [C.BROTLI_PARAM_SIZE_HINT]: b.length } })]));
        rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); let was = 0, now = 0; for (const [n, b, z] of all) { writeFileSync(join(OUT, `${n}.br`), z); if (plain) writeFileSync(join(OUT, n), b); was += b.length; now += z.length; }
        list.figures[look] = { wear: wearOf(look), from }; console.log(`${look}: ${(was / 1048576).toFixed(1)} MB -> ${(now / 1048576).toFixed(1)} MB`);
      })());
    }
    await Promise.all(packing);
    writeFileSync(LIST, JSON.stringify({ about: 'made by tools/figure-blocks.mjs: js/figure-blocks.js', figures: Object.fromEntries(WHO.filter((w) => list.figures[w]).map((w) => [w, list.figures[w]])) }, null, 1) + '\n');
  } finally { end(); await wait(300); rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
