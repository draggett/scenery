// Fake peers for the scaling study (notes/scaling-study.md): N WebSocket clients against a throwaway
// py/serve.py (never the live one: run it from a scratch root, so its world.json and chat.jsonl are
// scratch too). Each says hello, then sends `state` at RATE Hz (moving about, with a live face if FACE=1),
// and counts what comes back: state messages a second, bytes a second, and the delay from a state's
// sending to its arrival at the others (the clients share this process's clock).
//
//   node tools/fake-peers.mjs ws://127.0.0.1:8792/ws N [seconds] [rate] [face 0/1] [hello kB]
// (TOTAL=... in the environment when several run at once, each with N of the TOTAL; tools/fake-peers.sh)
//
// Prints one JSON line: { n, secs, sentPerSec, recvPerSecPerClient, kBpsPerClient (down), delay ms p50/p95/max }.
const [url = 'ws://127.0.0.1:8792/ws', N = '20', SECS = '10', RATE = '15', FACE = '1', HELLO_KB = '0'] = process.argv.slice(2);
// SPREAD: the people are over this many metres (by 0.6 of it); STILL: the part of them who stand still (and send twice a second, as pages do)
// AT=x,z: round where; BODIES=a,b: whom they look like
const AT = (process.env.AT || '0,0').split(',').map(Number), LOOKS = (process.env.BODIES || 'business_female_02').split(',');
const SPREAD = +(process.env.SPREAD || 100), STILL = +(process.env.STILL || 0);
const n = +N, secs = +SECS, rate = +RATE, face = FACE === '1';
const faceArr = () => Array.from({ length: 56 }, (_, i) => (i < 4 ? Math.round(Math.random() * 2000 - 1000) : Math.round(Math.random() * 100)));
// a hello as big as a real one with the 3D face (478 x 3 ints ≈ 8 kB) or photos (HELLO_KB more)
const shapeX = Array.from({ length: 478 * 3 }, () => Math.round(Math.random() * 4000 - 2000));
const pad = +HELLO_KB > 0 ? 'data:image/jpeg;base64,' + 'A'.repeat(+HELLO_KB * 1024) : null;
const delays = []; let recv = 0, bytes = 0, sent = 0, open = 0;
const clients = [];
for (let i = 0; i < n; i++) {
  const ws = new WebSocket(url);
  const c = { ws, still: i < n * STILL, p: [AT[0] + (Math.random() - 0.5) * SPREAD, 0, AT[1] + (Math.random() - 0.5) * SPREAD * 0.6], yaw: Math.random() * 6.28 };
  ws.onopen = () => {
    open++;
    ws.send(JSON.stringify({ type: 'hello', name: `fake${i}`, body: LOOKS[i % LOOKS.length], ...(process.env.LIGHT ? {} : { shape: { m: shapeX.slice(0, 400).map((v) => v % 4000), s: 1, x: shapeX } }), ...(pad ? { photo: { jpg: pad, lm: [] } } : {}) }));
  };
  ws.onmessage = (e) => {
    const s = typeof e.data === 'string' ? e.data : '';
    bytes += s.length;
    if (/^\{"type": ?"state"/.test(s)) { recv++; const t = +(/"t": ?(\d+)/.exec(s)?.[1]); if (t) delays.push(Date.now() - t); }
  };
  ws.onerror = () => {};
  clients.push(c);
}
await new Promise((r) => setTimeout(r, +(process.env.SETTLE || 1500 + n * 20)));          // everyone in (LIGHT=1: hellos without the 3D face; SETTLE=ms)
recv = 0; bytes = 0; delays.length = 0;
const t0 = Date.now();
const timer = setInterval(() => {
  for (const c of clients) {
    if (c.ws.readyState !== 1 || (c.still && (c.turn = (c.turn || 0) + 1) % Math.round(rate / 2))) continue;
    if (!c.still) c.yaw += (Math.random() - 0.5) * 0.2; if (!c.still) { c.p[0] += Math.sin(c.yaw) * 0.09; c.p[2] += Math.cos(c.yaw) * 0.09; }
    c.ws.send(JSON.stringify({ type: 'state', p: c.p.map((x) => +x.toFixed(3)), yaw: +c.yaw.toFixed(3), v: 1.3, t: Date.now(), ...(face ? { f: faceArr() } : {}) }));
    sent++;
  }
}, 1000 / rate);
await new Promise((r) => setTimeout(r, secs * 1000));
clearInterval(timer);
const el = (Date.now() - t0) / 1000;
delays.sort((a, b) => a - b);
const q = (f) => delays[Math.min(delays.length - 1, Math.floor(delays.length * f))] ?? null;
const total = +(process.env.TOTAL || n);          // (several processes at once: the peers in all of them)
const expected = n * (total - 1) * rate;
console.log(JSON.stringify({ n, open, secs: +el.toFixed(1), rate, face, sentPerSec: Math.round(sent / el), recvPerSecPerClient: Math.round(recv / el / n), expectedPerClient: (total - 1) * rate, delivered: +(recv / el / expected).toFixed(3), kBpsPerClient: +(bytes / el / n / 1024).toFixed(1), delayMs: { p50: q(0.5), p95: q(0.95), max: delays[delays.length - 1] ?? null } }));
for (const c of clients) c.ws.close();
setTimeout(() => process.exit(0), 300);
