// Signing in, registering by email, and choosing a password from the emailed link: the page's side of py/accounts.py.
// Real forms with the usual names, so the browser's password manager saves and fills them.

/** An element: el('button', { textContent: 'x', onclick }, child, 'text'…). Text is only ever set as text. */
export function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k.includes('-')) e.setAttribute(k, v); else e[k] = v;
  e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e;
}

/** A request: its answer, or an Error with the server's own words ({ status, ...what it sent }). */
export async function ask(path, body) {
  let r, o = {};
  try { r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw Object.assign(new Error('The server cannot be reached'), { status: 0 }); }
  try { o = await r.json(); } catch { /* (not from the API) */ }
  if (!r.ok) throw Object.assign(new Error(o.why || `The server answered ${r.status}`), { status: r.status, ...o });
  return o;
}

/** The code in an emailed link (…#join=code), taken out of the address. */
export function joinCode() {
  const m = /^#join=([\w-]+)$/.exec(location.hash); if (m) history.replaceState(null, '', location.pathname + location.search);
  return m ? m[1] : null;
}

/** Fills `box` with the form to show: 'signin', 'register', 'forgot' or 'join' (with its code). done(): signed in. */
export function accountForm(box, { mode = 'signin', code = null, canRegister = true, done }) {
  const show = (m) => accountForm(box, { mode: m, canRegister, done });
  const field = (label, name, type, auto, hint) => el('label', { className: 'f' }, el('span', {}, label), el('input', { name, type, autocomplete: auto, required: true, autocapitalize: 'none', spellcheck: false, ...(type === 'password' && mode === 'join' ? { minLength: 8 } : {}) }), hint ? el('small', {}, hint) : null);
  const F = {
    signin: { title: 'Sign in to keep clips in your own space', go: 'sign in', fields: [field('name or email', 'user', 'text', 'username'), field('password', 'password', 'password', 'current-password')], send: (v) => ask('/account/signin', v), links: canRegister ? [['register', 'new here? register'], ['forgot', 'forgotten password']] : [] },
    register: { title: 'Register', go: 'email me a link', fields: [field('email', 'email', 'email', 'email', 'your ID, and where the link goes; never shown to others'), field('name', 'name', 'text', 'nickname', 'shown on clips you propose: letters a to z, digits, hyphens')], send: (v) => ask('/account/register', v), sent: 'An email is on its way. Open its link to choose your password (look in the spam folder too). Links work once, for a day.', links: [['signin', 'I have an account']] },
    forgot: { title: 'Choose a new password', go: 'email me a link', fields: [field('email', 'email', 'email', 'email')], send: (v) => ask('/account/forgot', v), sent: 'If that address has an account, an email with a link is on its way.', links: [['signin', 'back to signing in']] },
    join: { title: 'Choose your password to finish', go: 'activate', fields: [field('password', 'password', 'password', 'new-password', 'at least 8 characters'), field('again', 'again', 'password', 'new-password')], send: (v) => { if (v.password !== v.again) throw new Error('The two are different'); return ask('/account/join', { code, password: v.password }); }, links: canRegister ? [['register', 'ask for another link']] : [] }
  }[mode];
  const say = el('p', { className: 'say', role: 'status' }), go = el('button', { type: 'submit', className: 'go' }, F.go);
  const form = el('form', { className: 'account', onsubmit: async (e) => {
    e.preventDefault(); go.disabled = true; say.textContent = '';
    try { await F.send(Object.fromEntries(new FormData(form))); if (F.sent) { form.replaceChildren(el('h4', {}, F.title), el('p', { role: 'status' }, F.sent), el('p', {}, ...F.links.map(link))); } else await done(); }
    catch (err) { say.textContent = err.message; } finally { go.disabled = false; }
  } });
  function link([m, text]) { return el('button', { type: 'button', className: 'link', onclick: () => show(m) }, text); }
  form.append(el('h4', {}, F.title), ...F.fields, el('p', {}, go, ...F.links.map(link)), say);
  if (mode === 'signin' && !canRegister) form.append(el('p', { className: 'hint' }, 'Registering needs the server to send email, which is not set up yet. Its owner can give you a link instead.'));
  box.replaceChildren(form);
}
