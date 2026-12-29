#!/usr/bin/env node
// Pictures of an activity being made, to look at before anyone else does: each thing tapped in the preview room, seen by the visitor, from the side and whole,
// before, during and after; with what was said and heard (js/activity-preview.js; notes/activity-guide.md).
//   node tools/preview-activity.mjs js/activities/<id>            -> previews/<id>/<thing>.jpg and report.txt
//   --url http://127.0.0.1:8770/scenery   a server already running (else one is started for the while)
//   --as alewife                         the figure to do it (monk, alewife, groom, lady ...): try a short one and a tall one
//   --taps jug,cask,cup-1,jug,cup-1      what to tap, in this order, for an activity with steps (else one of each kind, up to three)
//   --world castle                        in the world itself, not the bare room: slower, but with its walls and furniture
// Needs Chrome, Chromium or Edge (found by itself, or CHROME=<path>), run unseen with a profile of its own, and python3 with aiohttp for the server.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args.splice(i, 2)[1]; };
const given = opt('--url'), world = opt('--world') ?? 'preview', as = opt('--as') ?? 'monk', taps = opt('--taps')?.split(',') ?? null, dir = args[0] && resolve(args[0]), id = dir && basename(dir);
const stop = (why) => { console.error(why); process.exitCode = 1; };

function browser() {
  const l = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge', 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
  return l.find((p) => p && existsSync(p));
}
const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });

/** One page of the browser, spoken to over its debugging socket. */
async function open(port, url) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl), calls = new Map(), errors = [], logs = []; let n = 0;
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no answer from the browser')); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { calls.get(d.id)?.(d); calls.delete(d.id); } else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') logs.push(d.params.args.map((a) => a.description ?? a.value).join(' ')); else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((r) => { calls.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  await send('Runtime.enable');
  return { errors, logs, send, run: async (expression) => { const { result, error } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (error || result.exceptionDetails) throw new Error(error?.message ?? result.exceptionDetails.exception?.description ?? result.exceptionDetails.text); return result.result.value; } };
}

async function main() {
  if (!dir || !existsSync(join(dir, 'manifest.json'))) return stop('which package? node tools/preview-activity.mjs js/activities/<id>');
  if (dirname(dir) !== join(ROOT, 'js/activities')) return stop('the package must be in js/activities to be shown');
  const exe = browser(); if (!exe) return stop('no Chrome, Chromium or Edge found: give its path as CHROME=<path>');
  const tmp = mkdtempSync(join(tmpdir(), 'activity-preview-')), kids = [], out = join(ROOT, 'previews', id);
  for (const g of ['SIGINT', 'SIGTERM']) process.on(g, () => { for (const k of kids) k.kill(); process.exit(1); });   // (stopped: its server and browser too)
  try {
    let base = given;
    if (!base) {
      mkdirSync(join(tmp, 'root')); symlinkSync(ROOT, join(tmp, 'root/scenery'));
      const port = await freePort(); let log = ''; const srv = spawn('python3', ['-B', join(ROOT, 'py/serve.py'), String(port), join(tmp, 'root'), '--no-voices'], { cwd: ROOT }); kids.push(srv);
      srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; }); base = `http://127.0.0.1:${port}/scenery`;
      for (let i = 0; ; i++) { try { if ((await fetch(`${base}/scene-player.html`)).ok) break; } catch { /* not yet */ } if (i > 60 || srv.exitCode !== null) return stop(`the server didn't start:\n${log.slice(-800)}`); await wait(200); }
    }
    const prof = join(tmp, 'profile'), chr = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--mute-audio', '--enable-unsafe-webgpu', '--window-size=1100,800', 'about:blank'], { stdio: 'ignore' }); kids.push(chr);
    const f = join(prof, 'DevToolsActivePort'); for (let i = 0; !existsSync(f); i++) { if (i > 100) return stop('the browser didn\'t start'); await wait(100); }
    await wait(100);
    const page = await open(readFileSync(f, 'utf8').split('\n')[0], 'about:blank');
    await page.send('Page.enable'); await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('scenery.pick', ${JSON.stringify(as)}); } catch { /* about:blank */ }` });
    await page.send('Page.navigate', { url: `${base.replace(/\/$/, '')}/scene-player.html?scene=${world}&prelude=0&activities=draft:${id}` }); await wait(1000);
    for (let i = 0; !(await page.run('!!window.__previewActivity && !!window.__scene?.me')); i++) { if (i > 200 || await page.run('!!document.getElementById("status")?.classList.contains("error")')) return stop(`the page didn't get ready: ${await page.run('document.getElementById("status")?.textContent')}\n${[...page.errors, ...page.logs].join('\n')}`); await wait(250); }
    // (each picture fetched by itself: all in one message, more than four never arrived, and it looked as if the page had hung)
    const LIMIT = 60 + 20 * (taps?.length ?? 3), end = Date.now() + LIMIT * 1000, ask = (q) => Promise.race([page.run(q), wait(8000).then(() => null)]); let now = '', failed = null;
    await page.run(`window.__previewActivity(${JSON.stringify({ taps: taps ?? undefined })}).catch((e) => { window.__previewFailed = e.message; }); 1`);
    while (Date.now() < end && now !== 'done') { await wait(300); const q = await ask('({ now: window.__preview?.now ?? "", failed: window.__previewFailed ?? null })'); if (!q) return stop(`the page stopped answering while ${now}\n${[...page.errors, ...page.logs].join('\n')}`); now = q.now; if ((failed = q.failed)) break; }
    if (failed && !now) return stop(failed);
    const n = await ask('window.__preview.sheets.length'), r = { sheets: [], report: await ask('window.__preview.report') }; for (let i = 0; i < n; i++) r.sheets.push(await ask(`window.__preview.sheets[${i}]`));
    if (now !== 'done') { r.report.push(`STOPPED ${failed ? `(${failed})` : `after ${LIMIT} s`} while ${now}: only what is here was done`); process.exitCode = 1; }
    mkdirSync(out, { recursive: true }); for (const f of readdirSync(out)) if (/\.jpg$|^report\.txt$/.test(f)) rmSync(join(out, f));   // (none left from an earlier time, to be taken for new ones)
    for (const s of r.sheets) { const p = join(out, `${s.thing}.jpg`); writeFileSync(p, Buffer.from(s.jpeg.split(',')[1], 'base64')); console.log(p); }
    const text = [...r.report, ...page.errors.map((e) => `error in the page: ${e}`)].join('\n'); writeFileSync(join(out, 'report.txt'), `${text}\n`); console.log(text);
  } finally {
    for (const k of kids) k.kill();
    await wait(600); try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser still writing: the system clears its temporary folder */ }
  }
}
await main().catch((e) => stop(e.message));
process.exit(process.exitCode ?? 0);
