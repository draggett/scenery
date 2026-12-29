// Text chat in a meeting (Dave, 4 Dec: "simple chat with a named user or named group of users"): a
// panel, bottom right, with the messages, who they go to (everyone here, one person, or a named group)
// and a line to type in, with a few common emoji to put in. The server relays them (py/serve.py, "chat")
// and keeps them by name (there are no accounts yet: a name is who you are), so on joining you get
// those from and to your name, a group's while you were away too. Groups are lists of names kept in
// this browser (localStorage); a message to a group carries its name and members, so the others can
// answer the whole group (and keep it).

const KEY = 'scenery.chatGroups', SEEN = 'scenery.chatSeen';
const EMOJI = ['😊', '😂', '🙂', '😉', '😍', '🤔', '😮', '😢', '😡', '👍', '👎', '👏', '🙏', '👋', '🎉', '❤️', '🔥', '✅', '❌', '❓', '☕', '🍰', '🌳', '⏰'];
const CSS = `
#chat-show { position: fixed; right: 16px; bottom: 16px; z-index: 26; display: none; font-size: 13px; padding: 7px 13px;
  background: rgba(15,20,30,.88); border: 1px solid rgba(255,255,255,.18); color: #e2e8f0; border-radius: 9px; }
#chat-show .badge { display: none; margin-left: 6px; min-width: 18px; padding: 0 5px; border-radius: 9px; background: #0284c7; color: #fff; font-weight: 700; font-size: 11px; line-height: 18px; text-align: center; }
#chat { position: fixed; right: 16px; bottom: 16px; z-index: 27; width: min(330px, calc(100vw - 16px)); display: none; flex-direction: column;
  max-height: min(420px, 60dvh); background: rgba(15,20,30,.92); border: 1px solid rgba(255,255,255,.14); border-radius: 12px;
  box-shadow: 0 12px 32px rgba(0,0,0,.55); font: 12px -apple-system, system-ui, sans-serif; color: #e2e8f0; touch-action: pan-y; }
#chat .bar { display: flex; align-items: center; justify-content: space-between; padding: 7px 8px 5px 12px; font-weight: 600; font-size: 13px; }
#chat .bar span { font-weight: 400; font-size: 10.5px; color: #94a3b8; margin-left: 6px; }
#chat .emo { padding: 4px 7px; font-size: 15px; line-height: 20px; }
#chat .emoji { display: none; grid-template-columns: repeat(8, 1fr); gap: 2px; padding: 0 10px 8px; }
#chat .emoji button { padding: 3px 0; font-size: 18px; line-height: 24px; background: transparent; border: 1px solid transparent; }
#chat .emoji button:hover { background: rgba(56,189,248,.2); border-color: rgba(56,189,248,.5); }
#chat .msg.old { opacity: .8; }
#chat .bar button { padding: 0 8px; font-size: 16px; line-height: 22px; background: transparent; border: 0; color: #cbd5e1; }
#chat .log { flex: 1; overflow-y: auto; padding: 2px 12px 6px; min-height: 90px; overscroll-behavior: contain; }
#chat .msg { margin: 4px 0; line-height: 1.35; overflow-wrap: anywhere; cursor: pointer; }
#chat .msg .who { color: #7dd3fc; font-weight: 600; }
#chat .msg.mine .who { color: #a7f3d0; }
#chat .msg .t { color: #64748b; font-size: 10px; margin-right: 5px; }
#chat .msg.note { color: #94a3b8; font-style: italic; cursor: default; }
#chat .row { display: flex; gap: 6px; padding: 0 10px 8px; align-items: center; }
#chat .row label { color: #94a3b8; }
#chat select, #chat input[type=text] { flex: 1; min-width: 0; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.14); color: #e2e8f0; border-radius: 7px; font-size: 12.5px; padding: 6px 8px; }
#chat select option, #chat select optgroup { background: #0f141e; }
#chat button.go { background: #0284c7; border-color: #38bdf8; color: #fff; font-weight: 600; padding: 6px 12px; }
#chat .groups { display: none; padding: 6px 12px 8px; border-top: 1px solid rgba(255,255,255,.1); }
#chat .groups .people { max-height: 120px; overflow-y: auto; margin: 6px 0; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 8px; }
#chat .groups .people label { display: flex; gap: 5px; align-items: center; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#chat .groups .people label.away { color: #94a3b8; }
@media (max-width: 600px), (max-height: 500px) { #chat-show, #chat { right: 8px; bottom: 8px; } #chat { background: rgb(15,20,30); } #chat-show { font-size: 15px; padding: 9px 15px; } }
`;

export class Chat {
  /** presence: js/presence.js; people(): [{ id, name }] the others here now; myName(): mine;
   *  onClose(): give the keys back to the scene. */
  constructor({ presence, people, myName, onClose }) {
    Object.assign(this, { presence, people, myName, onClose });
    this.open = false; this.unread = 0; this.received = new Map();   // groups from others' messages, by name
    try { this.groups = JSON.parse(localStorage.getItem(KEY) || '[]').filter((g) => g && typeof g.name === 'string' && Array.isArray(g.members)); } catch { this.groups = []; }
    const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    this.btn = el('button', { id: 'chat-show', title: 'Chat (Enter)' }, ['💬 Chat', this.badge = el('span', { className: 'badge' })]);
    this.el = el('div', { id: 'chat' }, [
      el('div', { className: 'bar' }, [el('div', {}, ['Chat', el('span', {}, ['kept by name'])]), this.closeBtn = el('button', { title: 'Hide the chat (Esc)' }, ['×'])]),
      this.log = el('div', { className: 'log' }),
      el('div', { className: 'row' }, [el('label', {}, ['To']), this.to = el('select', { 'aria-label': 'To' }), this.grpBtn = el('button', { title: 'Make or change a named group' }, ['Groups…'])]),
      this.emoji = el('div', { className: 'emoji' }, EMOJI.map((e) => el('button', { title: e, type: 'button' }, [e]))),
      el('div', { className: 'row' }, [this.emoBtn = el('button', { className: 'emo', title: 'Emoji', type: 'button' }, ['😊']), this.text = el('input', { type: 'text', maxLength: 500, placeholder: 'Message', 'aria-label': 'Message', autocomplete: 'off', enterKeyHint: 'send' }), this.sendBtn = el('button', { className: 'go' }, ['Send'])]),
      this.groupsEl = el('div', { className: 'groups' }, [
        el('div', { className: 'row', style: 'padding:0' }, [this.gName = el('input', { type: 'text', maxLength: 30, placeholder: 'Group name', 'aria-label': 'Group name', autocomplete: 'off' }), this.gPick = el('select', { 'aria-label': 'Change a group', style: 'flex:0 0 96px' })]),
        this.gPeople = el('div', { className: 'people' }),
        el('div', { className: 'row', style: 'padding:0' }, [this.gSave = el('button', { className: 'go' }, ['Save']), this.gDel = el('button', {}, ['Delete']), this.gDone = el('button', {}, ['Close'])]),
      ]),
    ]);
    document.body.append(this.btn, this.el);
    this.btn.onclick = () => this.show(true);
    this.closeBtn.onclick = () => this.show(false);
    this.sendBtn.onclick = () => this.send();
    // emoji: put in where the cursor is (the line keeps its place and focus)
    this.emoBtn.onmousedown = (e) => e.preventDefault();
    this.emoBtn.onclick = () => { this.emoji.style.display = this.emoji.style.display === 'grid' ? 'none' : 'grid'; this.text.focus(); };
    this.emoji.onmousedown = (e) => e.preventDefault();
    this.emoji.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const t = this.text, a = t.selectionStart ?? t.value.length, z = t.selectionEnd ?? a, e2 = b.textContent;
      if (t.value.length + e2.length > t.maxLength) return;
      t.value = t.value.slice(0, a) + e2 + t.value.slice(z); t.focus(); t.setSelectionRange(a + e2.length, a + e2.length);
    };
    this.text.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); this.send(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.show(false); }
    });
    this.grpBtn.onclick = () => this.editGroups(this.to.value.startsWith('g:') ? this.to.value.slice(2) : '');
    this.gPick.onchange = () => this.editGroups(this.gPick.value);
    this.gDone.onclick = () => { this.groupsEl.style.display = 'none'; };
    this.gSave.onclick = () => this.saveGroup();
    this.gDel.onclick = () => this.deleteGroup();
    this.log.addEventListener('click', (e) => { const m = e.target.closest('.msg'); if (m?.dataset.reply) { this.refresh(m.dataset.reply); this.text.focus(); } });
    // Enter (not typing anywhere) opens the chat and its line
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !this.available || e.metaKey || e.ctrlKey || e.altKey || isField(e.target)) return;
      e.preventDefault(); this.show(true);
    });
    this.available = false;
    this.refresh();
  }

  /**
   * Shown only while connected to a meeting (and not in the lobby). Open or not is kept while away
   * (Dave, 6 Dec: on Android the chat vanished when the connection dropped and stayed closed after).
   */
  setAvailable(on) {
    if (on === this.available) return;
    this.available = on;
    if (!on) { this.el.style.display = 'none'; this.btn.style.display = 'none'; }
    else this.show(this.open || this.wantBack);
    this.wantBack = false;
  }

  /**
   * Bring the chat back if it has gone (Dave, 6 Dec: the panel's Hide and ☰ buttons do this): open it
   * if it was open, or if neither it nor its button is on screen; not yet connected, once it is.
   */
  restore() {
    if (!this.available) { this.wantBack = true; return; }
    const onScreen = (e) => { if (e.style.display === 'none') return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth; };
    if (this.open ? !onScreen(this.el) : !onScreen(this.btn)) this.show(true);
  }

  show(open) {
    this.open = open && this.available;
    this.el.style.display = this.open ? 'flex' : 'none';
    this.btn.style.display = this.available && !this.open ? 'block' : 'none';
    if (this.open) { this.unread = 0; this.badge.style.display = 'none'; this.seen(); this.refresh(); this.log.scrollTop = this.log.scrollHeight; this.text.focus(); }
    else { this.text.blur(); this.onClose?.(); }
  }

  /** The To list: everyone, each person here, each group (mine, then ones others sent to me). */
  refresh(want = this.to.value || 'all') {
    const ppl = this.people().slice().sort((a, b) => a.name.localeCompare(b.name));
    const gs = this.allGroups();
    this.to.replaceChildren(el('option', { value: 'all' }, [`Everyone here (${ppl.length})`]));
    if (ppl.length) this.to.append(el('optgroup', { label: 'One person' }, ppl.map((p) => el('option', { value: `p:${p.id}` }, [p.name]))));
    if (gs.length) this.to.append(el('optgroup', { label: 'Group' }, gs.map((g) => el('option', { value: `g:${g.name}` }, [`${g.name} (${this.here(g).length} here)`]))));
    this.to.value = [...this.to.options].some((o) => o.value === want) ? want : 'all';
  }

  allGroups() { return [...this.groups, ...[...this.received.values()].filter((g) => !this.groups.some((m) => m.name === g.name))]; }
  /** A group's people here now (by name; never me). */
  here(g) { const me = this.myName(); return this.people().filter((p) => g.members.includes(p.name) && p.name !== me); }

  send() {
    const text = this.text.value.trim();
    if (!text) return;
    const v = this.to.value;
    let to = 'all', group = null;
    if (v.startsWith('p:')) {
      const id = +v.slice(2);
      if (!this.people().some((p) => p.id === id)) { this.note('They have left.'); this.refresh(); return; }
      to = [id];
    } else if (v.startsWith('g:')) {
      const g = this.allGroups().find((x) => x.name === v.slice(2));
      if (!g) { this.refresh(); return; }
      to = this.here(g).map((p) => p.id);
      if (!to.length) this.note(`Nobody in ${g.name} is here just now: they will see it when they come.`);
      group = { name: g.name, members: [...new Set([...g.members, this.myName()])] };
    } else if (!this.people().length) { this.note('Nobody else is here yet.'); return; }
    if (this.presence.chat(to, text, group)) this.text.value = '';
    else this.note('Not connected.');
  }

  /** From the server: a message (someone's, or mine coming back), mine refused, or on joining, those
   *  kept from and to my name. */
  receive(m) {
    if (m.type === 'chat-refused') { this.note(m.why || 'Not sent.'); return; }
    if (m.type === 'chat-history') {
      const list = Array.isArray(m.messages) ? m.messages : [];
      if (!list.length) return;
      this.log.replaceChildren();
      this.note(`Earlier (${list.length}):`);
      const seen = +(localStorage.getItem(SEEN) || 0);
      for (const r of list) this.line({ name: r.from, toNames: r.to, all: r.all, group: r.group, text: r.text, t: r.t }, true, r.t > seen);
      this.note('Now:');
      return;
    }
    this.line({ ...m, all: m.to === 'all' }, false, true);
  }

  /** One message in the log: { name (the sender's), toNames, all, group, text, t }. */
  line(m, old, count) {
    const me = fold(this.myName()), mine = fold(m.name || '') === me;
    const byName = (n) => this.people().find((p) => fold(p.name) === fold(n));
    if (m.group && !this.groups.some((g) => g.name === m.group.name)) { this.received.set(m.group.name, { name: m.group.name, members: m.group.members }); this.refresh(); }
    let target, reply = '';
    if (m.group) { target = m.group.name; reply = `g:${m.group.name}`; }
    else if (m.all) { target = 'everyone'; reply = 'all'; }
    else if (mine) { const to = m.toNames || []; target = to.join(', ') || 'nobody'; const p = to.length === 1 && byName(to[0]); if (p) reply = `p:${p.id}`; }
    else { target = 'you'; const p = byName(m.name); if (p) reply = `p:${p.id}`; }
    const d = new Date(m.t || Date.now()), today = new Date().toDateString() === d.toDateString();
    const t = `${today ? '' : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} `}${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    const row = el('div', { className: `msg${mine ? ' mine' : ''}${old ? ' old' : ''}`, title: reply ? 'Answer' : '' }, [
      el('span', { className: 't' }, [t]), el('span', { className: 'who' }, [`${mine ? 'You' : m.name || '?'} → ${target}:`]), ` ${m.text}`]);
    if (reply) row.dataset.reply = reply;
    this.add(row, count && !mine);
    if (this.open) this.seen(m.t);
  }

  /** The newest message I have seen (for the unread count next time). */
  seen(t) {
    const v = t || Date.now();
    try { if (v > +(localStorage.getItem(SEEN) || 0)) localStorage.setItem(SEEN, String(v)); } catch { /* storage off */ }
  }

  note(text) { this.add(el('div', { className: 'msg note' }, [text]), false); }

  add(line, count) {
    const atEnd = this.log.scrollHeight - this.log.scrollTop - this.log.clientHeight < 30;
    this.log.append(line);
    while (this.log.children.length > 200) this.log.firstChild.remove();
    if (atEnd || !this.open) this.log.scrollTop = this.log.scrollHeight;
    if (count && !this.open) { this.unread++; this.badge.textContent = this.unread; this.badge.style.display = 'inline-block'; }
  }

  /** A person arrived or left: the To list again (and a note in the log). */
  peopleChanged(note) { this.refresh(); if (note && this.available) this.note(note); }

  // ---- groups: a name and its people, by name (those here now, and members away)
  editGroups(name) {
    this.groupsEl.style.display = 'block';
    const gs = this.allGroups(), g = gs.find((x) => x.name === name);
    this.gPick.replaceChildren(el('option', { value: '' }, ['New group']), ...gs.map((x) => el('option', { value: x.name }, [x.name])));
    this.gPick.value = g ? g.name : '';
    this.gName.value = g ? g.name : '';
    const me = this.myName(), herePeople = [...new Set(this.people().map((p) => p.name))].filter((n) => n !== me).sort();
    const away = (g?.members || []).filter((n) => n !== me && !herePeople.includes(n));
    this.gPeople.replaceChildren(...[...herePeople.map((n) => [n, false]), ...away.map((n) => [n, true])].map(([n, isAway]) => {
      const cb = el('input', { type: 'checkbox', checked: !!g?.members.includes(n) }); cb.dataset.name = n;
      return el('label', { className: isAway ? 'away' : '', title: isAway ? `${n} (not here now)` : n }, [cb, n]);
    }));
    if (!this.gPeople.children.length) this.gPeople.append(el('div', { style: 'color:#94a3b8' }, ['Nobody else is here to add.']));
    this.gName.focus();
  }

  saveGroup() {
    const name = this.gName.value.trim().slice(0, 30), members = [...this.gPeople.querySelectorAll('input:checked')].map((c) => c.dataset.name);
    if (!name) { this.gName.focus(); return; }
    if (!members.length) { this.note('Tick at least one person for the group.'); return; }
    const old = this.gPick.value;
    this.groups = this.groups.filter((g) => g.name !== name && g.name !== old);
    this.groups.push({ name, members: [...members, this.myName()] });
    this.received.delete(name);
    this.store(); this.refresh(`g:${name}`); this.groupsEl.style.display = 'none';
    this.note(`Group ${name}: ${members.join(', ')} and you.`);
  }

  deleteGroup() {
    const name = this.gPick.value; if (!name) return;
    this.groups = this.groups.filter((g) => g.name !== name); this.received.delete(name);
    this.store(); this.refresh(); this.editGroups('');
  }

  store() { try { localStorage.setItem(KEY, JSON.stringify(this.groups)); } catch { /* storage off */ } }
}

const fold = (n) => String(n).split(/\s+/).filter(Boolean).join(' ').toLowerCase();
const isField = (t) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(t.tagName));
function el(tag, props = {}, kids = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'style') e.style.cssText = v; else if (k.includes('-')) e.setAttribute(k, v); else e[k] = v; }
  e.append(...kids);
  return e;
}
