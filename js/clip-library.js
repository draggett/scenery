// The clips window of the pose tool: the library, my own clips, and the clips proposed for the library; the page's side of
// py/clip_store.py. A library clip opens as a copy: saving goes to one's own space, never to the library; from there it
// can be proposed, and a reviewer adds it or sends it back with a note. The library is in named groups that fold (Dave, 16 Dec),
// the clips made with the tool and the recorded ones (data/clips/catalogue.json) together, each with its owner and licence.
import { el, ask, accountForm, joinCode } from './account.js';

const secs = (d) => `${(+d || 0).toFixed(1)} s`;
const link = (text, url) => (/^https?:\/\//.test(url || '') ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : text);
const OFFERED = ['CC0-1.0', 'CC-BY-4.0', 'MIT'];
const b64 = (bytes) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => rej(r.error); r.readAsDataURL(new Blob([bytes])); });
const day = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** host: { current(): { clip, title, src } | null, open(record, src), openRecording(c), saved(src, title), openFile(), saveFile(), bake(record) → the clip
 *  as the worlds play it { m, f }, figureLabel(k),
 *  catalogue: { groups, licences, sources, clips } | null }.
 *  src says where a clip came from: { in: 'library' | 'mine' | 'proposals', id, t, version?, from?: { id, version } }. */
export function clipLibrary(dialog, host) {
  let state = null, pending = null, message = '', tab = 'library', filter = '', join = joinCode(), busy = false;
  const body = el('div', { className: 'lib' }); dialog.replaceChildren(body);
  const C = host.catalogue || { groups: ['Other'], licences: {}, sources: {}, clips: [] }, recs = new Map(C.clips.map((c) => [c.id, c]));
  const OPEN = 'pose-tool:groups'; let opened = new Set(), scrolls = {};
  try { opened = new Set(JSON.parse(localStorage.getItem(OPEN)) || []); } catch { /* (none kept) */ }
  const keepOpened = () => { try { localStorage.setItem(OPEN, JSON.stringify([...opened])); } catch { /* (private window) */ } };
  const G = () => state?.groups || C.groups;            // (the library's groups: the app's own and those made on this server)
  const licence = (k) => (C.licences[k] ? link(C.licences[k].label, C.licences[k].url) : 'licence not chosen yet');
  /** Whose a clip is and on what terms, with links; and, for one made here, the same of the recordings it moves by. */
  function credit(m, own) {
    const out = [], src = (k, url) => { const S = C.sources[k]; return S ? [link(S.owner, url || S.url), ' (', link(S.title, S.url), ') · ', licence(S.licence)] : []; };
    if (m.source) out.push(el('div', { className: 'credit' }, 'by ', ...src(m.source, m.url)));
    else {
      if (!own) out.push(el('div', { className: 'credit' }, 'by ', link(m.by, m.ownerUrl), ' · ', licence(m.licence)));
      const from = new Map(); for (const b of m.bases || []) { const c = recs.get(b === 'standing' ? 'style_neutral' : b); if (c) from.set(c.source, c); }
      if (from.size) out.push(el('div', { className: 'credit' }, 'recorded movement by ', ...[...from.keys()].flatMap((k, i) => [i ? '; ' : '', ...src(k)])));
    }
    return out;
  }
  const say = (t) => { message = t; draw(); };
  const load = async () => { const [a, c] = await Promise.all([ask('/account'), ask('/clips')]); state = { ...a, ...c }; };
  /** Do something with the server, say how it went, and show what is there now. */
  async function act(f, ok) {
    if (busy) return; busy = true;
    try { const r = await f(); await load(); message = typeof ok === 'function' ? ok(r) : ok || ''; }
    catch (e) { message = e.message; if (e.status === 401 || e.status === 404 || e.status === 409) await load().catch(() => {}); } finally { busy = false; draw(); }
  }
  async function show(t) {
    if (t) tab = t; message = ''; if (!dialog.open) dialog.showModal();
    try { await load(); } catch (e) { state = { none: true, library: [], mine: [], proposals: [] }; tab = 'library'; message = e.status === 404 ? 'This server keeps no clips of your own: save to a file, below.' : e.message; }
    draw();
  }
  async function openFrom(where, m) {
    try {
      const d = await ask(`/clips/get?from=${where}&id=${encodeURIComponent(m.id)}`);
      const src = { in: where, id: d.id, t: d.t, title: d.title, by: d.by, ...(where === 'library' ? { version: d.version || 1, from: { id: d.id, version: d.version || 1 } } : d.from ? { from: d.from } : {}) };
      await host.open(d, src); dialog.close();
    } catch (e) { say(e.message); }
  }

  async function openRec(c) { try { await host.openRecording(c); dialog.close(); } catch (e) { say(e.message); } }
  /** The library's list: its groups, each opened or closed by its name; while something is looked for, those that have it, open. */
  function groups(all, q) {
    const by = new Map(G().map((g) => [g, []])); for (const m of all) (by.get(m.group) || by.get('Other') || by.set('Other', []).get('Other')).push(m);
    return [...by].filter(([, ms]) => ms.length || !q).map(([g, ms]) => {   // (a group with none in it yet shown too, unless something is looked for)
      const rows = el('div', { className: 'rows' }), b = el('button', { className: 'gr' }), box = el('section', {}, b, rows);
      const show = (on) => { b.replaceChildren(el('span', { className: 'tri' }, on ? '▾' : '▸'), g, el('span', { className: 'n' }, String(ms.length))); b.setAttribute('aria-expanded', on); rows.replaceChildren(...(on ? (ms.length ? ms.map((m) => row('library', m)) : [el('p', { className: 'hint' }, 'None in it yet: propose a clip for it.')]) : [])); };
      b.onclick = () => { const on = b.getAttribute('aria-expanded') !== 'true'; show(on); if (!q) { if (on) opened.add(g); else opened.delete(g); keepOpened(); } };
      show(!!q || opened.has(g)); return box;
    });
  }

  // saving: to one's own space. The clip keeps the time of the copy it came from, so that a copy saved meanwhile from
  // another page (or another clip of the same name) is never written over unasked
  async function save(over) {
    const c = host.current(); if (!c) return;
    try { if (!state || state.none) await load(); } catch (e) { if (e.status === 404) { host.saveFile(); return; } await show('mine'); return; }
    if (!state.user) { pending = () => save(over); tab = 'mine'; await show(); return; }
    const mine = c.src?.in === 'mine' && c.src.title === c.title ? c.src : null;
    try {
      const r = await ask('/clips/save', { title: c.title, clip: c.clip, ...(c.src?.from ? { from: c.src.from } : {}), ...(over !== undefined ? { t: over } : mine ? { t: mine.t } : {}) });
      host.saved({ in: 'mine', id: r.id, t: r.t, title: r.title, ...(r.from ? { from: r.from } : {}) }, r.title, r.new); if (dialog.open) dialog.close();
    } catch (e) {
      if (e.status === 401) { state = null; pending = () => save(over); tab = 'mine'; await show(); return; }
      await show('mine'); message = e.message;
      draw(e.status === 409 && e.t !== undefined ? [el('button', { onclick: () => save(e.t) }, 'replace it with this one'), el('button', { onclick: () => dialog.close() }, 'keep it (save this under another name)')] : []);
    }
  }

  function row(where, m) {
    const btn = (text, onclick, title = '') => el('button', { onclick, title }, text), acts = [btn(where === 'proposals' ? 'look at it' : 'open', () => (m.source ? openRec(m) : openFrom(where, m)))], lines = [];
    const d = m.duration, what = m.source ? ['recorded', typeof d === 'object' ? `${secs(d.f)} (women), ${secs(d.m)} (men)` : secs(d), ...(m.for ? [`${m.for === 'f' ? "women's" : "men's"} figures only`] : [])] : [host.figureLabel(m.figure), `${m.poses} pose${m.poses === 1 ? '' : 's'}`, secs(d)];
    if (where === 'library') { if (!m.source) what.push(`version ${m.version || 1}`); if (m.about) lines.push(el('div', {}, m.about)); if (m.worlds) lines.push(el('div', { className: 'credit' }, 'in the worlds: ', el('code', {}, `made_${m.id}`), m.worlds === 'mf' ? '' : ` (${m.worlds === 'f' ? "women's" : "men's"} figures only)`));
      if (state?.reviewer) acts.push(btn('group…', () => regrouping(m), 'move it to another group of the library'));
      // a reviewer can take a clip accepted here out again: kept on the server, not deleted (Dave, 18 Dec: "the reviewer has
      // no means to delete the old one once approved")
      if (state?.reviewer && m.here) acts.push(btn('take out…', () => asking(m, `Take “${m.title}” out of the library? It is kept on the server, and ${m.by || 'its maker'} is told why.`, 'take it out', (note) => act(() => ask('/clips/retire', { id: m.id, note }), `“${m.title}” is out of the library.`)), 'take it out of the library'));
    }
    lines.push(...credit(m, where === 'mine'));
    if (where === 'mine') {
      what.push(`saved ${day(m.t)}`); const r = m.review, changed = r && m.t !== r.t;
      const st = !r ? '' : r.state === 'proposed' ? `proposed for the library, waiting for a reviewer${changed ? '; you have changed it since' : ''}` : r.state === 'accepted' ? `in the library as version ${r.version}${changed ? '; you have changed it since' : ''}` : r.state === 'retired' ? `taken out of the library by ${r.by}` : `sent back by ${r.by}${changed ? '; you have changed it since' : ''}`;
      if (st) lines.push(el('div', { className: `st ${r.state}` }, st)); if (r?.note && r.state !== 'proposed') lines.push(el('div', { className: 'note' }, `“${r.note}”`));
      if (!r || changed || r.state === 'returned' || r.state === 'retired') acts.push(btn(r?.state === 'proposed' ? 'propose the new one' : 'propose…', () => proposing(m), 'ask for it to go into the library'));
      if (r?.state === 'proposed') acts.push(btn('withdraw', () => act(() => ask('/clips/withdraw', { id: m.id }), 'Withdrawn.')));
      acts.push(btn('delete', () => asking(m, `Delete “${m.title}” from your space? This cannot be undone.`, 'delete it', () => act(() => ask('/clips/delete', { id: m.id }), `“${m.title}” is deleted.`), false)));
    }
    if (where === 'proposals') {
      what.push(day(m.t), `for “${m.group}”${G().includes(m.group) ? '' : ' (a new group, made if you add it)'}`); lines.push(el('div', { className: 'st proposed' }, m.now === null ? 'a new clip' : `would replace version ${m.now} in the library${m.from?.id === m.id.split('/')[1] && m.from.version !== m.now ? `, but was made from version ${m.from.version}` : m.from?.id === m.id.split('/')[1] ? '' : ', and was not made from it'}`));
      if (m.note) lines.push(el('div', { className: 'note' }, `“${m.note}”`));
      const rev = (accept) => (note) => act(async () => {
        const anims = {};                              // (as the worlds play it, made by the reviewer's page from the very clip)
        if (accept) {
          const d = await ask(`/clips/get?from=proposals&id=${encodeURIComponent(m.id)}`); if (d.t !== m.t) throw new Error('It has been proposed again, changed, since you looked: look at it once more');
          const B = await host.bake(d); for (const k of ['m', 'f']) if (B[k]) anims[k] = await b64(B[k]);
        }
        return ask('/clips/review', { id: m.id, t: m.t, accept, note, ...(accept ? { anims } : {}) });
      }, accept ? `“${m.title}” is in the library.` : `“${m.title}” is sent back to ${m.by}.`);
      acts.push(btn('add to the library', () => asking(m, 'A note with it (if you like)', 'add it', rev(true))), btn('send back…', () => asking(m, `What should ${m.by} change?`, 'send it back', rev(false))));
    }
    const e = el('div', { className: 'clip' }, el('div', { className: 'what' }, el('b', {}, m.title), el('div', { className: 'hint' }, what.join(' · ')), ...lines), el('div', { className: 'acts' }, ...acts));
    e.dataset.id = m.id; return e;
  }
  /** The choice of a group, or of a new one with its name: { parts: what to show, value() }. */
  function groupChoice(v) {
    const NEW = '\u0000new', g = el('select', { 'aria-label': 'group', required: true }, ...(v ? [] : [new Option('choose…', '')]), ...G().map((x) => new Option(x, x)));
    if (v && !G().includes(v)) g.add(new Option(v, v)); g.add(new Option('a new group…', NEW)); if (v) g.value = v;
    const named = el('input', { type: 'text', maxLength: 40, placeholder: 'its name', 'aria-label': 'the new group\'s name', hidden: true }), row = el('label', { className: 'f', hidden: true }, el('span', {}, 'new group'), named);
    g.onchange = () => { const on = g.value === NEW; row.hidden = named.hidden = !on; named.required = on; if (on) named.focus(); };
    return { parts: [el('label', { className: 'f' }, el('span', {}, 'group'), g), row], value: () => (g.value === NEW ? named.value.trim() : g.value) };
  }
  /** A reviewer puts a clip of the library in another group (Dave, 23 Dec: "to rationalise the library"). */
  function regrouping(m) {
    const c = groupChoice(m.group || 'Other');
    asking(m, `Which group should “${m.title}” be in?`, 'move it', () => { const g = c.value(); act(() => ask('/clips/regroup', { id: m.id, group: g }), (r) => { opened.add(r.group); keepOpened(); return `“${m.title}” is in “${r.group}”.`; }); }, false, c.parts);
  }
  /** A question under a clip, with a note to write or only a button. */
  function proposing(m) {
    const was = state.library.find((l) => l.id === m.id), pick = (label, values, v) => { const e = el('select', { 'aria-label': label, required: true }, ...(v ? [] : [new Option('choose…', '')]), ...values.map(([k, l]) => new Option(l, k))); if (v) e.value = v; return [el('label', { className: 'f' }, el('span', {}, label), e), e]; };
    const [l, lic] = pick('licence', OFFERED.filter((k) => C.licences[k]).map((k) => [k, C.licences[k].label]), m.licence || was?.licence);
    const c = groupChoice(m.group || was?.group);        // (or one of its own: Dave, 20 Dec: "Enable me to create new groups"; made when a reviewer adds the clip)
    const url = el('input', { type: 'url', maxLength: 300, placeholder: 'https://… (if you like)', value: m.ownerUrl || '' });
    asking(m, was ? 'What did you change? (for the reviewer)' : 'What is it? (for the reviewer, and shown with it in the library)', 'propose', (note) => act(() => ask('/clips/propose', { id: m.id, note, group: c.value(), licence: lic.value, ownerUrl: url.value.trim() }), `“${m.title}” is proposed: a reviewer will look at it.`), true, [...c.parts, l, el('label', { className: 'f' }, el('span', {}, 'a page about you'), url)]);
  }
  /** A reviewer makes a new group in the library (Dave, 20 Dec): its name asked for under the search box. */
  function newGroup() {
    body.querySelector('.asking')?.remove(); const at = body.querySelector('.find'); if (!at) return;
    const t = el('input', { type: 'text', maxLength: 40, required: true, 'aria-label': 'the new group\'s name', placeholder: 'e.g. Playing chess' });
    const form = el('form', { className: 'asking', onsubmit: (e) => { e.preventDefault(); const name = t.value.trim(); act(() => ask('/clips/group', { name }), (r) => { opened.add(r.name); keepOpened(); return `The group “${r.name}” is in the library: propose clips for it.`; }); } },
      el('div', {}, 'The new group\'s name'), t, el('button', { type: 'submit', className: 'go' }, 'make it'), el('button', { type: 'button', onclick: () => form.remove() }, 'no'));
    at.after(form); t.focus();
  }
  function asking(m, q, go, f, noted = true, more = []) {
    body.querySelector('.asking')?.remove(); const at = [...body.querySelectorAll('.clip')].find((x) => x.dataset.id === m.id); if (!at) return;
    const t = noted ? el('input', { type: 'text', maxLength: 500, 'aria-label': q }) : null;
    const form = el('form', { className: 'asking', onsubmit: (e) => { e.preventDefault(); f(t?.value || ''); } }, el('div', {}, q), t, ...more, el('button', { type: 'submit', className: 'go' }, go), el('button', { type: 'button', onclick: () => form.remove() }, 'no'));
    at.after(form); (t || form.querySelector('.go')).focus();
  }
  function draw(extra = []) {
    const S = state, head = el('div', { className: 'head' }, el('h3', {}, 'Clips'), el('span', { className: 'me' }));
    const me = head.lastChild; if (S.user) me.append(S.user === 'local' ? 'on this computer' : `signed in as ${S.user}`, S.user === 'local' ? '' : el('button', { className: 'link', onclick: () => act(() => ask('/account/signout', {}), 'Signed out.') }, 'sign out'));
    else if (!S.none) me.append(el('button', { className: 'link', onclick: () => { join = null; tab = 'mine'; say(''); } }, 'sign in or register'));
    head.append(el('button', { onclick: () => dialog.close(), 'aria-label': 'close', title: 'close' }, '✕'));
    const parts = [head];
    if (join) {
      const box = el('div'); accountForm(box, { mode: 'join', code: join, canRegister: S.canRegister, done: async () => { join = null; tab = 'mine'; await show(); say('Your account is ready, and you are signed in.'); } });
      parts.push(box);
    } else {
      const put = S.placed || {}, full = [...S.library, ...C.clips.map((c) => (put[c.id] ? { ...c, group: put[c.id] } : c))],   // (a recording where a reviewer has put it)
        tabs = [['library', `library (${full.length})`], ['mine', S.user ? `my clips (${S.mine.length})` : 'my clips'], ...(S.reviewer ? [['proposals', `for review (${S.proposals.length})`]] : [])];
      if (!tabs.some(([k]) => k === tab)) tab = 'library';
      if (!S.none) parts.push(el('div', { className: 'tabs' }, ...tabs.map(([k, l]) => el('button', { className: k === tab ? 'on' : '', 'aria-pressed': String(k === tab), onclick: () => { tab = k; say(''); } }, l))));
      if (message || extra.length) parts.push(el('div', { className: 'msg', role: 'status' }, message, ...extra));
      const list = el('div', { className: 'list' });
      if (tab === 'mine' && !S.user) accountForm(list, { canRegister: S.canRegister, done: async () => { const f = pending; pending = null; await show('mine'); if (f) await f(); } });
      else {
        const all = tab === 'library' ? full : S[tab], words = (m) => `${m.title} ${m.about || ''} ${m.by || ''} ${m.group || ''} ${m.source ? `${C.sources[m.source]?.title} ${C.sources[m.source]?.owner}` : host.figureLabel(m.figure)}`.toLowerCase();
        const fill = () => {
          const q = filter.trim().toLowerCase().split(/\s+/).filter(Boolean), some = all.filter((m) => { const t = words(m); return q.every((x) => t.includes(x)); });
          list.replaceChildren(...(tab === 'library' ? groups(some, q.length) : some.map((m) => row(tab, m))), ...(some.length ? [] : [el('p', { className: 'hint' }, all.length ? 'None with those words.' : { library: 'The library is empty.', mine: 'None yet. Open a clip from the library or make your own, then press save: it is kept here.', proposals: 'Nothing is waiting for review.' }[tab])]));
        };
        if (all.length > 5) {
          const find = el('div', { className: 'find' }, el('input', { type: 'search', placeholder: 'find a clip', 'aria-label': 'find a clip', value: filter, oninput: (e) => { filter = e.target.value; fill(); } }));
          if (tab === 'library') for (const [l, on] of [['open all', true], ['close all', false]]) find.append(el('button', { onclick: () => { opened = new Set(on ? G() : []); keepOpened(); fill(); } }, l));
          if (tab === 'library' && S.reviewer) find.append(el('button', { onclick: () => newGroup(), title: 'a new group in the library, for clips to be proposed for' }, 'new group…'));
          parts.push(find);
        } else filter = '';
        fill(); const t = tab; list.onscroll = () => { scrolls[t] = list.scrollTop; };
        if (tab === 'library') parts.push(el('div', { className: 'hint' }, 'Opens as a copy: what you save goes to your own clips, and the library stays as it is.'));
      }
      parts.push(list);
    }
    parts.push(el('div', { className: 'files' }, el('button', { onclick: () => { dialog.close(); host.openFile(); } }, 'open a file…'), host.current() ? el('button', { onclick: () => { host.saveFile(); dialog.close(); } }, 'save to a file') : null));
    body.replaceChildren(...parts);
    const list = body.querySelector('.list'); if (list && scrolls[tab]) list.scrollTop = scrolls[tab];
  }
  dialog.addEventListener('close', () => { pending = null; });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  if (join) show();
  addEventListener('hashchange', () => { const c = joinCode(); if (c) { join = c; show(); } });   // (the link put into a page already open)
  return { show, save };
}
