"""The clip library and each developer's own space (Dave, 16 Dec: "providing access to a library of clips, so that
developers don't need to start from scratch. When developers update a clip, this is saved on the server in their
personal space, rather than in the library. That way, the organisation can have a review process that checks
proposed clips before adding them to the library"). Used by py/serve.py; the page's side is js/clip-library.js.

Kept beside world.json, outside the app's own files (a deploy never touches it) and never served as files:

  clip-store/library/<id>.json        clips accepted on this server, at their newest version
  clip-store/library-old/<id>/<v>.json   the versions before
  clip-store/people/<name>/<id>.json  each developer's own clips
  clip-store/proposals/<name>/<id>.json   the clip as it was proposed: what the reviewer looks at is what is accepted

The starter library comes with the app: data/pose-clips/<id>.json, in the same form, so an accepted clip can be
copied there and committed. Where both have a clip, the higher version is the library's.

A record: { title, about, by, t (ms), version?, from?: { id, version } (the library clip it was made from), clip,
review?: { state: 'proposed' | 'accepted' | 'returned', t, note, by?, version? } }. A clip's id is made from its
title, so saving under the same title is an update and under another a new clip.

  GET  /clips                      { user, reviewer, canSave, library, mine, proposals }   (no clips in them, only what they are)
  GET  /clips/get?from=library|mine|proposals&id=…[&version=…]   the record   (a proposal's id: name/id)
  POST /clips/save     { title, about, clip, from?, t? }    t: the copy this one was made from; another since: 409
  POST /clips/delete   { id }          /clips/withdraw { id }
  POST /clips/propose  { id, note, group, licence, ownerUrl? }    its group in the library, the licence its maker gives it, a link for them
  POST /clips/review   { id: name/id, t, accept: true | false, note, anims? }  reviewers only; anims: { m, f: base64 }, the clip as
                       the worlds play it (.anim.bin, js/splat-format.js), made by the reviewer's page
  POST /clips/group    { name }       reviewers only: a new group in the library (Dave, 20 Dec: "Enable me to create new groups"),
                       kept in clip-store/groups.json, after the app's own (data/clips/catalogue.json) and before "Other". A
                       proposal can name a new group too: it is made when the clip is accepted
  POST /clips/retire   { id, note }   reviewers only: a clip accepted here taken out of the library, into library-old (kept, not
                       deleted; its maker sees why). One that came with the app is taken out in the app's own files
  GET  /clips/anim?id=…&body=m|f      that, for a world's avatar (js/avatar.js made_<id>); a clip that came with the app has
                       its own in data/clips/made. "worlds" in what is listed: which there are

  POST /clips/regroup  { id, group }  reviewers only: a clip of the library put in another group (Dave, 23 Dec: "this will allow
                       the reviewer to rationalise the library"), or in a new one, made then. One accepted here has it in its own
                       file; one that came with the app, or a recording, in groups.json ("placed": id -> group)
Recorded clips (data/clips/catalogue.json, tools/clip_catalogue.py) are listed by the page itself; that file also has the groups and
the licences. "bases" in what is listed: the recordings a clip is built on, whose own owners and licences the page shows with it.

Who someone is comes from their account (py/accounts.py).
"""
import base64, hashlib, os, re, threading, time, unicodedata
from accounts import NAME, Refused, read_json, write_json

ID = re.compile(r'[a-z0-9][a-z0-9-]{0,79}')
OFFERED = ('CC0-1.0', 'CC-BY-4.0', 'MIT')      # the licences a maker can choose
LINK = re.compile(r'https?://[A-Za-z0-9.-]+(?::[0-9]{1,5})?(?:/[^\s<>"]*)?')
MAX_ANIM = 4_000_000             # bytes of one clip as the worlds play it
MAX_OWN = 300                   # clips in one person's space
now_ms = lambda: int(time.time() * 1000)


def text(v, n):
    return ' '.join(''.join(c if c.isprintable() else ' ' for c in v).split())[:n] if isinstance(v, str) else ''


def slug(title):
    plain = unicodedata.normalize('NFKD', title)
    plain = ''.join(c for c in plain if not unicodedata.combining(c))
    s = re.sub(r'[^a-z0-9]+', '-', plain.casefold()).strip('-')[:60].strip('-')
    if not plain.isascii() or not s:                          # (letters left out: kept apart by a mark of the whole title)
        s = (s + '-' if s else 'clip-') + hashlib.sha256(title.casefold().encode()).hexdigest()[:8]
    return s


class ClipStore:
    def __init__(self, root, starter):
        self.root, self.starter, self.lock = os.path.join(root, 'clip-store'), starter, threading.RLock()
        cat = read_json(os.path.join(os.path.dirname(starter), 'clips', 'catalogue.json')) or {}
        self.base_groups = cat.get('groups') or ['Other']
        self.recorded = {c['id']: c.get('group', 'Other') for c in cat.get('clips') or [] if isinstance(c, dict) and isinstance(c.get('id'), str)}

    # ---- the library's groups: the app's own, then those made on this server (groups.json: { groups: [{ name, by, t }] }), "Other" last
    def made_groups(self):
        g = (read_json(os.path.join(self.root, 'groups.json')) or {}).get('groups')
        return [x for x in g if isinstance(x, dict) and isinstance(x.get('name'), str)] if isinstance(g, list) else []

    def keep_group(self, name, by):
        self.write_groups(groups=self.made_groups() + [{'name': name, 'by': by, 't': now_ms()}])

    def write_groups(self, **new):
        f = os.path.join(self.root, 'groups.json'); write_json(f, {**(read_json(f) or {}), **new})

    def placed(self):
        """Where a reviewer has put clips that are not files of this server's: the app's own and the recordings (id -> group)."""
        p = (read_json(os.path.join(self.root, 'groups.json')) or {}).get('placed')
        return {k: g for k, g in p.items() if isinstance(g, str)} if isinstance(p, dict) else {}

    def regroup(self, by, m):
        cid, group = m.get('id'), self.group_name(m.get('group'))
        if not isinstance(cid, str) or not (cid in self.recorded or ID.fullmatch(cid)): raise Refused(400, 'No such clip')
        if not group: raise Refused(400, 'Give the group a name (up to 40 letters)')
        with self.lock:
            rec = cid in self.recorded; d, at = (None, None) if rec else self.lib_at(cid)
            if not rec and not d: raise Refused(404, 'No such clip in the library')
            if group not in self.groups():
                if len(self.made_groups()) >= 100: raise Refused(413, 'There are 100 groups made here already')
                self.keep_group(group, by)
            put = self.placed(); put.pop(cid, None); own = not rec and at('m').startswith(self.root); was = self.recorded[cid] if rec else d.get('group')
            if own:                                      # (its maker's copy too, so that a new version is proposed for where it now is)
                write_json(self.path('library', cid), {**d, 'group': group})
                who = d.get('by'); mine = read_json(self.path('people', who, cid)) if isinstance(who, str) and NAME.fullmatch(who) else None
                if mine and mine.get('group') == was: write_json(self.path('people', who, cid), {**mine, 'group': group})
            elif group != was: put[cid] = group
            self.write_groups(placed=put)
        return {'ok': True, 'id': cid, 'group': group}

    def groups(self):
        own = [g for g in self.base_groups if g != 'Other']
        return own + [x['name'] for x in self.made_groups() if x['name'] not in own] + (['Other'] if 'Other' in self.base_groups else [])

    def group_name(self, v):
        """A group's name as given: one already there (its own spelling, whatever the case typed), or a new one; None if not a name."""
        name = text(v, 40)
        if not name or '"' in name: return None
        return next((g for g in self.groups() if g.casefold() == name.casefold()), name)

    def add_group(self, by, m):
        name = self.group_name(m.get('name'))
        if not name: raise Refused(400, 'Give the group a name (up to 40 letters)')
        with self.lock:
            if name in self.groups(): raise Refused(409, f'There is a group called “{name}” already')
            if len(self.made_groups()) >= 100: raise Refused(413, 'There are 100 groups made here already')
            self.keep_group(name, by)
        return {'ok': True, 'name': name, 'groups': self.groups()}

    # ---- the files
    def path(self, *parts): return os.path.join(self.root, *parts[:-1], parts[-1] + '.json')

    @staticmethod
    def ids(folder):
        try: names = os.listdir(folder)
        except OSError: return []
        return sorted(n[:-5] for n in names if n.endswith('.json') and ID.fullmatch(n[:-5]))

    def lib(self, cid):
        """The library's clip: the one accepted here or the one that came with the app, whichever is newer."""
        return self.lib_at(cid)[0]

    def lib_at(self, cid):
        """(that clip, where its .anim.bin files are: the start of their paths, to which m or f goes)"""
        a, b = read_json(self.path('library', cid)), read_json(os.path.join(self.starter, cid + '.json'))
        if not a or (b and b.get('version', 1) > a.get('version', 1)): return b, lambda k: os.path.join(os.path.dirname(self.starter), 'clips', 'made', f'{k}_{cid}.anim.bin')
        return a, lambda k: os.path.join(self.root, 'library', f'{cid}.{k}.anim.bin')

    def anim(self, cid, kind):
        """A library clip's movement for the men's (m) or the women's (f) figures, as bytes."""
        if ID.fullmatch(cid) and kind in ('m', 'f'):
            with self.lock:
                d, at = self.lib_at(cid)
                if d:
                    try:
                        with open(at(kind), 'rb') as f: return f.read()
                    except OSError: pass
        raise Refused(404, 'No such clip for the worlds')

    @staticmethod
    def anims(m):
        a, out = m.get('anims') or {}, {}
        if not isinstance(a, dict): raise Refused(400, 'Not a clip for the worlds')
        for k in ('m', 'f'):
            if k not in a: continue
            try: b = base64.b64decode(a[k], validate=True)
            except (TypeError, ValueError): b = b''
            if not b.startswith(b'ANIM') or len(b) > MAX_ANIM: raise Refused(400, 'Not a clip for the worlds')
            out[k] = b
        return out

    def lib_version(self, cid, v):
        for d in (self.lib(cid), read_json(self.path('library-old', cid, str(v))), read_json(os.path.join(self.starter, cid + '.json'))):
            if d and d.get('version', 1) == v: return d
        return None

    @staticmethod
    def meta(cid, d):
        c = d.get('clip') or {}
        return {'id': cid, **{k: d[k] for k in ('title', 'about', 'by', 't', 'version', 'from', 'review', 'note', 'group', 'licence', 'ownerUrl') if k in d},
                'bases': sorted({p['base'] for p in c.get('poses') or [] if isinstance(p, dict) and isinstance(p.get('base'), str)}),
                'figure': c.get('figure'), 'duration': c.get('duration'), 'poses': len(c.get('poses') or [])}

    def proposals(self):
        out, base = [], os.path.join(self.root, 'proposals')
        for who in sorted(os.listdir(base)) if os.path.isdir(base) else []:
            if not NAME.fullmatch(who): continue
            for cid in self.ids(os.path.join(base, who)):
                d = read_json(self.path('proposals', who, cid))
                if d: cur = self.lib(cid); out.append({**self.meta(f'{who}/{cid}', d), 'now': cur.get('version', 1) if cur else None})
        return sorted(out, key=lambda m: m.get('t', 0))

    # ---- what the page asks
    def index(self, user, reviewer):
        with self.lock:
            lib, put = [], self.placed()
            for i in sorted(set(self.ids(os.path.join(self.root, 'library'))) | set(self.ids(self.starter))):
                d, at = self.lib_at(i)
                here = bool(d) and at('m').startswith(self.root)
                if d: lib.append({**self.meta(i, d), **({'group': put[i]} if i in put and not here else {}), 'worlds': ''.join(k for k in ('m', 'f') if os.path.exists(at(k))), 'here': here})
            own = [self.meta(i, d) for i in self.ids(os.path.join(self.root, 'people', user)) if (d := read_json(self.path('people', user, i)))] if user else []
            return {'user': user, 'reviewer': reviewer, 'groups': self.groups(), 'placed': {k: g for k, g in put.items() if k in self.recorded}, 'library': sorted(lib, key=lambda m: m.get('title', '').casefold()),
                    'mine': sorted(own, key=lambda m: -m.get('t', 0)), 'proposals': self.proposals() if reviewer else []}

    def get(self, user, reviewer, src, cid, version=None):
        d = None
        with self.lock:
            if src == 'library' and ID.fullmatch(cid): d = self.lib_version(cid, int(version)) if version and re.fullmatch('[0-9]{1,6}', version) else self.lib(cid)
            elif src == 'mine' and user and ID.fullmatch(cid): d = read_json(self.path('people', user, cid))
            elif src == 'proposals' and reviewer:
                who, _, i = cid.partition('/')
                if NAME.fullmatch(who) and ID.fullmatch(i): d = read_json(self.path('proposals', who, i))
        if not d: raise Refused(404, 'No such clip')
        return {'id': cid, **d}

    @staticmethod
    def checked(c):
        num = lambda v, hi: isinstance(v, (int, float)) and not isinstance(v, bool) and 0 <= v <= hi
        if not isinstance(c, dict) or c.get('kind') != 'pose-clip' or c.get('version') != 1 or not isinstance(c.get('poses'), list) or not 1 <= len(c['poses']) <= 500: raise Refused(400, 'Not a clip from the pose tool')
        last = -1
        for p in c['poses']:
            if not isinstance(p, dict) or not num(p.get('t'), 3600) or p['t'] <= last or not isinstance(p.get('st'), dict) or not text(p.get('base'), 40) or p.get('hand') not in ('R', 'L'): raise Refused(400, 'Not a clip from the pose tool')
            last = p['t']
        out = {'kind': 'pose-clip', 'version': 1, 'name': text(c.get('name'), 60) or 'clip', 'figure': text(c.get('figure'), 40), 'loop': c.get('loop') is True, 'duration': last,
               'poses': [{'t': p['t'], 'base': text(p['base'], 40), 'hand': p['hand'], 'st': p['st']} for p in c['poses']]}
        # its events: named moments that activity scripts react to (notes/activity-workshop-plan.md), within the clip
        ev = c.get('events')
        if ev is not None:
            near = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and -5 <= v <= 5
            def one(e):     # a moment, or a contact: what arrives (by), where (at: m from where the figure starts), and the scene's point
                if not (isinstance(e, dict) and text(e.get('name'), 30) and '"' not in e['name'] and num(e.get('t'), last + 1e-6)): return None
                o = {'name': text(e['name'], 30), 't': e['t']}
                if 'by' in e:
                    if e['by'] not in ('tip', 'R', 'L'): return None
                    o['by'] = e['by']
                    if 'hold' in e:     # the hand takes hold of what is at the point, or lets it go (Dave, 20 Dec, "grasp a1")
                        if e['by'] not in ('R', 'L') or e['hold'] not in ('take', 'let go'): return None
                        o['hold'] = e['hold']
                    if 'at' in e:
                        if not (isinstance(e['at'], list) and len(e['at']) == 3 and all(near(v) for v in e['at'])): return None
                        o['at'], o['what'] = e['at'], text(e.get('what'), 40)
                        p = e.get('point')
                        if p is not None:
                            if not (isinstance(p, dict) and text(p.get('name'), 80) and num(p.get('miss'), 10000)): return None
                            o['point'] = {'name': text(p['name'], 80), 'miss': p['miss']}
                return o
            kept = [one(e) for e in ev] if isinstance(ev, list) and len(ev) <= 50 else [None]
            if None in kept: raise Refused(400, 'Its events are not as the pose tool makes them')
            if kept: out['events'] = sorted(kept, key=lambda e: e['t'])
        return out

    def save(self, user, m):
        title, clip = text(m.get('title'), 60), self.checked(m.get('clip'))
        if not title: raise Refused(400, 'Give the clip a name')
        cid, f = slug(title), m.get('from'); path = self.path('people', user, cid)
        with self.lock:
            old = read_json(path)
            if old and m.get('t') != old['t']: raise Refused(409, f'You already have a clip called “{old["title"]}”' if m.get('t') is None else f'“{old["title"]}” has been saved since, from another page', t=old['t'])
            if not old and len(self.ids(os.path.dirname(path))) >= MAX_OWN: raise Refused(413, f'Your space is full ({MAX_OWN} clips): delete some first')
            d = {'title': title, 'about': text(m.get('about'), 300) if 'about' in m else (old or {}).get('about', ''), 'by': user, 't': max(now_ms(), old['t'] + 1 if old else 0), 'clip': {**clip, 'name': title}}
            if isinstance(f, dict) and isinstance(f.get('id'), str) and ID.fullmatch(f['id']) and type(f.get('version')) is int: d['from'] = {'id': f['id'], 'version': f['version']}
            for k in ('review', 'group', 'licence', 'ownerUrl'):
                if old and old.get(k): d[k] = old[k]
            write_json(path, d)
        return {**self.meta(cid, d), 'new': not old}

    def own(self, user, m):
        cid = m.get('id')
        d = read_json(self.path('people', user, cid)) if isinstance(cid, str) and ID.fullmatch(cid) else None
        if not d: raise Refused(404, 'No such clip')
        return cid, d

    def drop(self, *parts):
        try: os.remove(self.path(*parts))
        except FileNotFoundError: pass

    def delete(self, user, m):
        with self.lock: cid, _ = self.own(user, m); self.drop('proposals', user, cid); self.drop('people', user, cid)
        return {'ok': True}

    def propose(self, user, m):
        with self.lock:
            cid, d = self.own(user, m); note, url = text(m.get('note'), 500), text(m.get('ownerUrl'), 300)
            group = self.group_name(m.get('group'))
            if not group: raise Refused(400, 'Choose its group')
            if m.get('licence') not in OFFERED: raise Refused(400, 'Choose its licence')
            if url and not LINK.fullmatch(url): raise Refused(400, 'A link starts with https://')
            d.update(group=group, licence=m['licence'], ownerUrl=url)
            write_json(self.path('proposals', user, cid), {**{k: d[k] for k in ('title', 'about', 'by', 't', 'from', 'clip', 'group', 'licence', 'ownerUrl') if k in d}, 'note': note})
            d['review'] = {'state': 'proposed', 't': d['t'], 'note': note}; write_json(self.path('people', user, cid), d)
        return self.meta(cid, d)

    def withdraw(self, user, m):
        with self.lock:
            cid, d = self.own(user, m); self.drop('proposals', user, cid)
            if d.get('review', {}).get('state') == 'proposed': del d['review']; write_json(self.path('people', user, cid), d)
        return self.meta(cid, d)

    def review(self, by, m):
        who, _, cid = (m['id'] if isinstance(m.get('id'), str) else '').partition('/')
        if not NAME.fullmatch(who) or not ID.fullmatch(cid) or not isinstance(m.get('accept'), bool): raise Refused(400, 'No such proposal')
        note, anims = text(m.get('note'), 500), self.anims(m) if m['accept'] else {}
        with self.lock:
            p = read_json(self.path('proposals', who, cid))
            if not p: raise Refused(404, 'That proposal is gone: withdrawn, or already reviewed')
            if p['t'] != m.get('t'): raise Refused(409, 'It has been proposed again, changed, since you looked: look at it once more')
            r = {'state': 'accepted' if m['accept'] else 'returned', 't': p['t'], 'note': note, 'by': by}
            if m['accept']:
                g = p.get('group')                       # (a new group named with it is made now)
                if isinstance(g, str) and g not in self.groups() and self.group_name(g) == g: self.keep_group(g, by)
                cur = self.lib(cid); v = cur.get('version', 1) + 1 if cur else self.last_old(cid) + 1
                if cur: write_json(self.path('library-old', cid, str(v - 1)), cur)
                # (what it is: said by its maker when it was first proposed, and kept after)
                about = p.get('about') or (cur or {}).get('about') or p.get('note', '')
                write_json(self.path('library', cid), {'title': p['title'], 'about': about, 'by': p['by'], **{k: p[k] for k in ('group', 'licence', 'ownerUrl') if p.get(k)}, 'clip': p['clip'], 't': now_ms(), 'version': v, 'accepted': {'by': by, 'note': note}}); r['version'] = v
                for k in ('m', 'f'):
                    f = os.path.join(self.root, 'library', f'{cid}.{k}.anim.bin')
                    if k in anims:
                        with open(f + '.new', 'wb') as o: o.write(anims[k])
                        os.replace(f + '.new', f)
                    elif os.path.exists(f): os.remove(f)
            mine = read_json(self.path('people', who, cid))
            if mine:
                mine['review'] = r
                if m['accept']: mine['from'] = {'id': cid, 'version': r['version']}
                write_json(self.path('people', who, cid), mine)
            self.drop('proposals', who, cid)
        return {'ok': True, **r}

    def last_old(self, cid):
        """The newest version kept in library-old (one taken out and later accepted again goes on from it)."""
        return max([int(v) for v in self.ids(os.path.join(self.root, 'library-old', cid)) if v.isdigit()] or [0])

    def retire(self, by, m):
        """A reviewer takes a clip accepted here out of the library (Dave, 18 Dec: "the reviewer has no means to delete the
        old one once approved"): it goes into library-old with its movement for the worlds, kept and not deleted, and its
        maker sees that it was taken out and why."""
        cid, note = m.get('id'), text(m.get('note'), 500)
        if not isinstance(cid, str) or not ID.fullmatch(cid): raise Refused(400, 'No such clip')
        with self.lock:
            d = read_json(self.path('library', cid))
            if not d:
                if read_json(os.path.join(self.starter, cid + '.json')): raise Refused(409, 'That one came with the app: it is taken out in the app\'s own files')
                raise Refused(404, 'No such clip in the library')
            v = d.get('version', 1)
            write_json(self.path('library-old', cid, str(v)), {**d, 'retired': {'by': by, 'note': note, 't': now_ms()}})
            for k in ('m', 'f'):
                f = os.path.join(self.root, 'library', f'{cid}.{k}.anim.bin')
                if os.path.exists(f): os.replace(f, os.path.join(self.root, 'library-old', cid, f'{v}.{k}.anim.bin'))
            self.drop('library', cid)
            who = d.get('by'); mine = read_json(self.path('people', who, cid)) if isinstance(who, str) and NAME.fullmatch(who) else None
            if mine and (mine.get('review') or {}).get('state') == 'accepted':
                mine['review'] = {'state': 'retired', 't': mine['review'].get('t', mine.get('t')), 'note': note, 'by': by, 'version': v}
                write_json(self.path('people', who, cid), mine)
            now = self.lib(cid)
        return {'ok': True, 'version': v, 'now': now.get('version', 1) if now else None}

    def post(self, what, user, reviewer, m):
        if what in ('review', 'retire', 'group', 'regroup'):
            if not reviewer: raise Refused(403, 'Only reviewers can do that')
            return {'review': self.review, 'retire': self.retire, 'group': self.add_group, 'regroup': self.regroup}[what](user or 'admin', m)
        f = {'save': self.save, 'delete': self.delete, 'propose': self.propose, 'withdraw': self.withdraw}.get(what)
        if not f: raise Refused(404, 'No such request')
        if not user: raise Refused(401, 'Sign in first')
        return f(user, m)
