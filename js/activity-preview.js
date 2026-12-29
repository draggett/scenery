// Pictures of an activity being made, for its author and their AI agent to judge (Dave, 26 Dec: the bell trial showed that what was wrong could only
// be seen). In the preview room (scene-player.html?scene=preview&activities=draft:<id>) each thing is tapped, and at each stage drawn three ways: as the
// visitor sees it, from the side a few paces away, and the whole of it from further off. What was said and heard is listed too. Run by
// tools/preview-activity.mjs, or in a browser: await __previewActivity().
import { fade } from './activity-sound.js';

const W = 420, H = 300, LABEL = 24, COLS = ['as the visitor sees it', 'the hands, close', 'from the side', 'the whole of it'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), len = (v) => Math.hypot(...v);

export async function previewActivity(S, { taps = null, stages = taps ? [0.6, 2.4, 6] : [0.4, 2.4, 5.5, 17], most = 3 } = {}) {
  for (let i = 0; i < 300 && !S.me; i++) await wait(100);
  if (S.inLobby) { document.getElementById('lobby-enter').click(); for (let i = 0; i < 100 && (S.inLobby || S.cam.flight); i++) await wait(100); }
  const host = S.activities, act = host.acts[0]; if (!act) throw new Error(document.getElementById('status').textContent || 'no activity loaded: activities=draft:<id>');
  const page = host.page, G = document.getElementById('gpucanvas'), out = window.__preview = { id: act.id, sheets: [], report: [], now: 'starting' }, t0 = () => performance.now();
  const targets = act.stage.targets(act.ctx, act.state), seen = new Set(), missing = (taps || []).filter((k) => !targets.some((t) => t.id === k)); if (missing.length) throw new Error(`nothing to tap called ${missing.join(', ')} (${targets.map((t) => t.id).join(', ')})`);
  // (taps: the things to tap, in the order they are to be done: a jug taken, filled, poured from)
  const things = taps ? taps.map((k) => targets.find((t) => t.id === k)) : targets.filter((t) => { const k = t.thing?.kind ?? t.id; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, most);
  if (!things.length) out.report.push('nothing can be tapped');
  /** How big all that is drawn of it is: { c, r }. */
  const extent = () => {
    const B = [...(S.renderer.drawIds || [])].filter(([k]) => k.startsWith(`act:${act.id}:`)).map(([, i]) => S.renderer.draws[i]?.ball).filter((b) => b && b[3] > 0.005 && b[1] > -50 && len(b.slice(0, 3)) < 1e3); if (!B.length) return null;
    const lo = [0, 1, 2].map((k) => Math.min(...B.map((b) => b[k] - b[4 + k]))), hi = [0, 1, 2].map((k) => Math.max(...B.map((b) => b[k] + b[4 + k])));
    return { c: lo.map((v, k) => (v + hi[k]) / 2), r: len(hi.map((v, k) => v - lo[k])) / 2 };
  };
  for (const target of things) {
    out.now = `about to tap ${target.id}`;
    const at = target.pos, start = page.whereOf(act.manifest.where) ?? [at[0], 0, at[2] + 3], C = Object.assign(document.createElement('canvas'), { width: W * COLS.length, height: 30 + (stages.length + 1) * (H + LABEL) }), x = C.getContext('2d');
    x.fillStyle = '#10151f'; x.fillRect(0, 0, C.width, C.height); x.fillStyle = '#fff'; x.font = '600 16px sans-serif'; x.fillText(`${act.manifest.title}: tap “${act.stage.card?.(act.ctx, act.state, target)?.buttons?.[0]?.label || target.verb || 'Do it'}” on ${target.label || target.id}`, 10, 21);
    { const d = Math.hypot(at[0] - start[0], at[2] - start[2]); if (d < 0.8) out.report.push(`LOOK: "where" is only ${d.toFixed(2)} m from ${target.id}: put it a few steps away`); }
    if (!taps || !out.sheets.length) { S.cam.setWalk([start[0], start[1], start[2]], Math.atan2(at[0] - start[0], at[2] - start[2]), 1.6); await wait(1200); }   // (its later steps: from where the last one ended)
    const draw = (row, col, eye, to) => {
      const cam = S.cam, was = cam.mode, hide = S.meGpu.hideMain, flight = cam.flight;
      if (eye) { const d = add(eye, to, -1), D = len(d); cam.flight = null; cam.mode = 'orbit'; cam.setOrbit({ target: to, distance: D, yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(d[1] / D) }); S.meGpu.hideMain = false; }
      const V = cam.view(); const arms = !eye && !S.meGpu.hideMain && !cam.flight && !cam.outside && S.meGpu.arms; if (arms) S.renderer.setSkin(S.meGpu, arms); S.renderer.render(V, S.outdoorOpts(V, 'main', performance.now())); if (arms) S.renderer.setSkin(S.meGpu, S.me.skin); cam.mode = was; cam.flight = flight; S.meGpu.hideMain = hide;
      const w = Math.min(G.width, (G.height * W) / H), h = (w * H) / W; x.drawImage(G, (G.width - w) / 2, (G.height - h) / 2, w, h, col * W, 30 + row * (H + LABEL) + LABEL, W - 4, H - 2);
    };
    const row = (n, label) => {
      const me = S.me.pos, d = [at[0] - me[0], 0, at[2] - me[2]], l = len(d), u = l > 0.05 ? d.map((v) => v / l) : [0, 0, 1], perp = [u[2], 0, -u[0]], mid = [me[0] + d[0] * 0.4, me[1] + 1.1, me[2] + d[2] * 0.4], E = extent() ?? { c: at, r: 1 }, R = Math.max(1.2, E.r) * 2.5;
      x.fillStyle = '#9fb4d0'; x.font = '13px sans-serif'; COLS.forEach((c, k) => x.fillText(`${k ? '' : `${label}: `}${k === 3 ? `${c} (${(2 * E.r).toFixed(1)} m across)` : c}`, k * W + 8, 30 + n * (H + LABEL) + 17));
      // (indoors: no further than the wall, and from the side with more room)
      const nav = S.model?.nav, room = (p) => { const r = [0, 1, 2].map((d) => S.model?.roomAt?.([p[0], p[1] - d, p[2]])).find(Boolean); return r ? `${r.building}/${r.name}` : ''; };
      const out = (o, dir, most) => { if (!nav || !room(me) || room([o[0], me[1], o[2]]) !== room(me)) return most; const b = page.site()?.objects?.find((q) => room(me).startsWith(`${q.id}/`)), th = (b?.walls?.thickness ?? 0.2) + 0.35; let d = 0.3; while (d < most && room([o[0] + dir[0] * (d + th), me[1], o[2] + dir[2] * (d + th)]) === room(me)) d += 0.1; d = Math.min(d, most); while (d > 0.8 && !nav.isFree(o[0] + dir[0] * d, me[1], o[2] + dir[2] * d)) d -= 0.1; return d; };   // (nor in a chimney or a table)
      const side = [1, -1].map((s) => { const p = perp.map((v) => v * s); return { p, d: out(mid, p, 3.5) }; }).sort((a, b) => b.d - a.d || 0)[0], hand = [me[0] + d[0] * 0.6, Math.max(at[1], me[1] + 0.3) + 0.08, me[2] + d[2] * 0.6];
      draw(n, 0); draw(n, 1, add(add(hand, side.p, Math.min(0.95, side.d)), [0, 0.8, 0]), hand); draw(n, 2, add(add(mid, side.p, side.d), [0, 0.5, 0]), mid);
      const away = add(u.map((v) => -v), side.p, 0.8), al = len(away), aw = away.map((v) => v / al), D = out(E.c, aw, R), from = add(add(E.c, aw, D), [0, Math.min(R * 0.12, 1), 0]); from[1] = Math.max(me[1] + 0.6, from[1]); draw(n, 3, from, E.c);
    };
    for (let i = 0; i < 120 && act.ctx.script?.runs.size; i++) await wait(100);   // (the last one's doings over: another tap would cut them short)
    const said = [], heard = []; let T = t0(); const since = () => ((t0() - T) / 1000).toFixed(1), say = page.setStatus, sound = page.sound;
    page.setStatus = (t) => { said.push(`${since()} s: ${t}`); say(t); }; page.sound = (s) => { heard.push({ t: since(), s }); sound?.(s); };
    const card = () => document.getElementById('act-card'), words = () => (card()?.classList.contains('on') ? card().innerText.replace(/\s*\n\s*/g, ' / ') : 'none');
    try {
      row(0, 'before'); const state = () => JSON.stringify(act.entries), was = state(), n0 = said.length;
      act.stage.use(act.ctx, target); let idle = 0; out.now = `waiting for ${target.id} to take effect`; while (t0() - T < 15000 && state() === was && idle < 20) { await wait(50); idle = act.ctx.script && !act.ctx.script.runs.size && said.length > n0 ? idle + 1 : 0; }   // (refused, with a word why: no more to wait for)
      const changed = state() !== was; out.report.push(`${target.id}: ${changed ? `took effect ${since()} s after the tap` : 'NOTHING CHANGED after the tap'}`);
      { await wait(400); const V = S.cam.view(), f = [-V.view[2], -V.view[6], -V.view[10]], g = add(at, V.eye, -1), a = (Math.acos(f.reduce((s, v, k) => s + v * g[k], 0) / (len(f) * len(g))) * 180) / Math.PI;
        if (changed && a > 32) out.report.push(`  LOOK: as it took effect the visitor wasn't looking at it (it is ${a.toFixed(0)} degrees from the middle of their view)`); }
      const T1 = t0() - 400; let n = 1; out.now = `taking pictures of ${target.id}`; for (const s of stages) { await wait(Math.max(0, T1 + s * 1000 - t0())); row(n++, `${s} s after it took effect`); out.report.push(`  ${s} s: card "${words()}"; list "${act.stage.status(act.ctx, act.state)}"`); }
      const me = S.me.pos; out.report.push(`  the visitor stood at [${me.map((v) => v.toFixed(2)).join(', ')}], ${Math.hypot(me[0] - at[0], me[2] - at[2]).toFixed(2)} m from it`);
      const msgs = said.slice(n0); out.report.push(`  said: ${msgs.length ? msgs.join(' | ') : 'nothing'}`);
      const kinds = new Map(); for (const h of heard) { const k = h.s.make || h.s.url.split('/').pop(); (kinds.get(k) ?? kinds.set(k, []).get(k)).push(h); }
      if (!kinds.size) out.report.push('  heard: nothing');
      for (const [k, l] of kinds) { const s = l[0].s, up = (d) => Math.round(100 * (s.level ?? 0.5) * fade(d, s.reach ?? 40)); out.report.push(`  heard: ${k}, ${l.length} time${l.length > 1 ? 's' : ''}, first at ${l[0].t} s; loudness ${up(5)}% at 5 m, ${up(20)}% at 20 m, ${up(60)}% at 60 m`); }
    } finally { page.setStatus = say; page.sound = sound; }
    const nth = out.sheets.filter((s) => s.thing.replace(/-again\d*$/, '') === target.id).length;
    out.sheets.push({ thing: nth ? `${target.id}-again${nth > 1 ? nth : ''}` : target.id, jpeg: C.toDataURL('image/jpeg', 0.86) });
  }
  out.now = 'done'; return out;
}
