"""The pose tool's catalogue of recorded clips: data/clips/catalogue.json, from the files there are (Dave, 16 Dec: "introduced
named groups with unfold/fold buttons? I would like to include a broad range of clips, and to provide each with a link for its
owner and license").   python3 tools/clip_catalogue.py [RAW, where tools/export_library.py and library_walks.py left the speeds]

{ groups: [names, in order], licences: { key: { label, url } }, sources: { key: { title, owner, ownerUrl, url, licence } },
  clips: [{ id, title, group, source, duration, for?: 'f' | 'm' (only for women's or men's figures), loop?, about?, url? }] }
id: what Avatar.clipSet takes. The clips made with the pose tool (data/pose-clips) name their group themselves; whose movement they are
built on is told from the start poses they use.
"""
import glob, json, os, re, struct, sys
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); C = os.path.join(HERE, 'data', 'clips'); L = os.path.join(C, 'library')
GROUPS = ['Greetings and manners', 'Standing', 'Moods and gestures', 'Talking', 'Listening', 'Sitting down and getting up', 'Sitting on a chair', 'Sitting at a table', 'Playing chess', 'Crouching and reaching',
          'At work', 'Holding and carrying', 'Phone, paper and camera', 'Turning', 'Walking', 'Running', 'Dancing', 'Other']
LICENCES = {'MIT': {'label': 'MIT', 'url': 'https://github.com/microsoft/Microsoft-Rocketbox/blob/master/LICENSE.md'},
            'CC-BY-4.0': {'label': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'},
            'CC0-1.0': {'label': 'CC0 1.0', 'url': 'https://creativecommons.org/publicdomain/zero/1.0/'},
            'CMU': {'label': 'free to use (CMU)', 'url': 'http://mocap.cs.cmu.edu/faqs.php'}}
SOURCES = {
    'rocketbox': {'title': 'Microsoft Rocketbox Avatar Library', 'owner': 'Microsoft', 'url': 'https://github.com/microsoft/Microsoft-Rocketbox', 'licence': 'MIT'},
    '100style': {'title': '100STYLE', 'owner': 'Ian Mason, Sebastian Starke and Taku Komura', 'url': 'https://www.ianxmason.com/100style/', 'licence': 'CC-BY-4.0'},
    'cmu': {'title': 'CMU Graphics Lab Motion Capture Database', 'owner': 'Carnegie Mellon University', 'url': 'http://mocap.cs.cmu.edu/', 'licence': 'CMU'}}
# Rocketbox's names: the first rule that fits gives the group and the title ({} what is left of the name)
RULES = [
    (r'wave', 'Greetings and manners', 'Waving'), (r'invite_sit', 'Greetings and manners', 'Inviting someone to sit'), (r'claphands', 'Greetings and manners', 'Clapping'),
    (r'gestic_presentation_(left|right)', 'Talking', 'Presenting, to the {0}'), (r'moderate', 'Talking', 'Hosting, speaking to a room'),
    (r'sit_down_(chair|table)(_left|_right)?', 'Sitting down and getting up', 'Sitting down {0}{1}'), (r'sit_stand_up_(chair|table)(_left|_right)?', 'Sitting down and getting up', 'Getting up {0}{1}'),
    (r'sit_(chair|table)_(?:idle_|gestic_)?(.+)', None, 'Sitting: {1}'),
    (r'cheer', 'Moods and gestures', 'Cheering'), (r'(?:drunk_gestic)', 'Moods and gestures', 'Drunk, gesturing'),
    (r'gestic_laugh_(.+)', 'Moods and gestures', 'Laughing: {0}'), (r'gestic_shrug', 'Moods and gestures', 'Shrugging'), (r'gestic_thoughtful', 'Moods and gestures', 'Thoughtful'),
    (r'gestic_talk_(.+)', 'Talking', 'Talking: {0}'), (r'gestic_listen_(.+)', 'Listening', 'Listening: {0}'),
    (r'listen_door', 'At work', 'Listening at a door'), (r'trolley_(.+)', 'Holding and carrying', 'With a trolley: {0}'), (r'umbrella_(.+)', 'Holding and carrying', 'Under an umbrella: {0}'),
    (r'hold_bag_(.+)', 'Holding and carrying', 'Holding a bag: {0}'), (r'documentfile_(.+)', 'Holding and carrying', 'Holding a file: {0}'), (r'documents_in', 'At work', 'Paper: putting it away'), (r'documents_out', 'At work', 'Paper: taking it out'),
    (r'documents_(.+)', 'At work', 'Paper: {0}'), (r'newspaper_(arm|hand)_idle', 'Phone, paper and camera', 'Newspaper: in the {0}'), (r'cell_phone_(.+)', 'Phone, paper and camera', 'Phone: {0}'),
    (r'headphones_idle', 'Phone, paper and camera', 'Listening to headphones'), (r'take_picture', 'Phone, paper and camera', 'Taking a picture'), (r'social_loafing_(left|right)', 'Walking', 'Dawdling along, stopping now and then'),
    (r'waiting_walk', 'Standing', 'Waiting, pacing'), (r'idle_angry', 'Moods and gestures', 'Angry'), (r'idle_(.+)', 'Standing', 'Standing: {0}'),
    (r'turn_(left|right)_(\d+)_to_walk', 'Turning', 'Turning {0} {1}°, into a walk'), (r'turn_(left|right)_(\d+)', 'Turning', 'Turning {0} {1}°'),
    (r'(walk|run)_(start|stop)', None, '{0}: {1}'), (r'walk_to_run', 'Running', 'From a walk to a run'), (r'run_to_walk', 'Walking', 'From a run to a walk'),
    (r'walk_(.+)', 'Walking', 'Walking: {0}'), (r'run_(.+)', 'Running', 'Running: {0}'), (r'dancing_(.+)', 'Dancing', 'Dancing: {0}')]
WORDS = {'femalestressed': 'stressed', 'self assured': 'self-assured', 'finger nail': 'looking at the nails', 'dust': 'dusting off', 'breathe': 'breathing', 'cough': 'coughing', 'yawn': 'yawning', 'look around': 'looking around', 'roll head': 'rolling the head',
         'scratch head': 'scratching the head', 'shake arms': 'shaking the arms', 'shake leg': 'shaking a leg', 'stretch arms': 'stretching the arms', 'touch face': 'touching the face', 'touch hair': 'touching the hair', 'move leg': 'moving a leg', 'move': 'moving about',
         'textmessage': 'writing a message', 'listen': 'listening', 'talk': 'talking', 'idle': 'standing', 'check': 'reading it over', 'note': 'writing a note', 'accept': 'agreeing', 'deny': 'disagreeing', 'gestic': 'gesturing', 'shrug': 'shrugging', 'loud': 'loudly', 'low': 'quietly',
         'extreme': 'helplessly', 'left': 'turned left', 'right': 'turned right', 'funny': 'comically', 'cool': 'cool', 'start': 'starting', 'stop': 'stopping', 'affective': 'with feeling'}
# the castle's own twelve and the rest that were here before
OWN = [('crouch_in', 'Crouching down', 'Crouching and reaching'), ('crouch_idle', 'Crouching', 'Crouching and reaching'), ('crouch_gestic', 'Crouching, a hand busy', 'Crouching and reaching'), ('crouch_out', 'Getting up from a crouch', 'Crouching and reaching'),
       ('work_table', 'Working at a table', 'At work'), ('work_mid', 'Working at chest height', 'At work'), ('documents_take', 'Paper: taking one offered', 'At work'), ('knock_door', 'Knocking at a door', 'At work'),
       ('try_door_inwards', 'Trying a door, inwards', 'At work'), ('try_door_outwards', 'Trying a door, outwards', 'At work'), ('drink_drinking', 'Drinking', 'Holding and carrying'), ('drink_idle', 'Holding a drink', 'Holding and carrying')]
# recordings brought in from elsewhere (py/bring_bvh.py --id NAME): NAME: (title, group, its key in SOURCES)
OTHERS = {}
STYLES = {'neutral': ('Standing: at ease', 'Standing'), 'akimbo': ('Standing: hands on hips', 'Standing'), 'armsfolded': ('Standing: arms folded', 'Standing'), 'handsinpockets': ('Standing: hands in pockets', 'Standing'), 'waving': ('Waving, standing', 'Greetings and manners'),
          'proud': ('Standing: proud', 'Standing'), 'elated': ('Elated', 'Moods and gestures'), 'onphoneleft': ('Phone: at the left ear', 'Phone, paper and camera'), 'old': ('Standing: old', 'Standing'), 'wigglehips': ('Wiggling the hips', 'Dancing'), 'robot': ('As a robot', 'Dancing'), 'zombie': ('As a zombie', 'Moods and gestures')}
WALKS = {'bentforward': 'bent forward', 'bigsteps': 'big steps', 'cat': 'like a cat', 'gracefularms': 'graceful arms', 'highknees': 'high knees', 'inthedark': 'feeling the way in the dark', 'limpleft': 'limping', 'march': 'marching', 'monk': 'as a monk', 'skip': 'skipping', 'sweep': 'sweeping the floor',
         'tiptoe': 'on tiptoe', 'walkingstickright': 'with a walking stick', 'waving': 'waving', 'zombie': 'as a zombie'}


def length(p):
    with open(p, 'rb') as f: return struct.unpack('<f', f.read(20)[16:20])[0]


def goes(p):
    """How far the hips are over the floor at the end from where they began (their file's z is up), in metres."""
    with open(p, 'rb') as f: d = f.read()
    B, F = struct.unpack('<2I', d[8:16]); nr, np_, ns = struct.unpack('<3I', d[20:32]); o = 32
    for _ in range(B): o += 2 + struct.unpack('<H', d[o:o + 2])[0]
    o += -o % 4; o += 2 * (nr + np_ + ns); o += -o % 4; o += 8 * F * nr; o += -o % 4
    if np_ != 1: return 0
    a, b = struct.unpack('<3f', d[o:o + 12]), struct.unpack('<3f', d[o + 12 * (F - 1):o + 12 * F]); return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 / 100


def title(n):
    num = re.search(r'_0?(\d+)$', n) if not re.match(r'turn_', n) else None; base = n[:num.start()] if num else n
    for rx, group, t in RULES:
        m = re.fullmatch(rx, base)
        if not m: continue
        a = [(g or '').replace('_', ' ').strip() for g in m.groups()]
        if base.startswith(('sit_down', 'sit_stand')): a = [{'chair': 'on a chair' if 'down' in base else 'from a chair', 'table': 'at a table' if 'down' in base else 'from a table'}[a[0]], f', from the {a[1]}' if a[1] and 'down' in base else f', to the {a[1]}' if a[1] else '']
        elif base.startswith('sit_'): group = 'Sitting on a chair' if a[0] == 'chair' else 'Sitting at a table'; a = [a[0], WORDS.get(a[1], a[1])]
        elif re.fullmatch(r'(walk|run)_(start|stop)', base): group = {'walk': 'Walking', 'run': 'Running'}[a[0]]; a = [{'walk': 'Walking', 'run': 'Running'}[a[0]], WORDS[a[1]]]
        elif '{0}' in t and not re.match('turn|newspaper|social|gestic_pres', base): a = [WORDS.get(x, x) for x in a]
        return t.format(*a), group
    return n.replace('_', ' ').capitalize(), 'Other'


def main():
    raw = sys.argv[1] if len(sys.argv) > 1 else None; old = {}
    try:
        with open(os.path.join(C, 'catalogue.json')) as f: old = {c['id']: c for c in json.load(f)['clips']}
    except OSError: pass
    speeds = {}
    for f in ('speeds.json', 'speeds-100style.json'):
        if raw and os.path.exists(os.path.join(raw, f)): speeds.update(json.load(open(os.path.join(raw, f))))
    out = []
    def add(cid, files, t, group, source, **more):
        has = {k: p for k, p in files.items() if os.path.exists(p)}
        if not has: print('no file', cid); return
        d = {k: round(length(p), 2) for k, p in has.items()}
        c = {'id': cid, 'title': t, 'group': group, 'source': source, 'duration': d if len(set(d.values())) > 1 else next(iter(d.values()))}
        if len(has) == 1: c['for'] = next(iter(has))
        v = [speeds[k + '_' + cid[4:]] for k in 'fm' if k + '_' + cid[4:] in speeds]
        far = [goes(p) for p in has.values()] if source == 'rocketbox' and cid.startswith('lib_') and not v else [0]
        if max(far) > 0.4: more['about'] = f'Goes {min(far):.1f} to {max(far):.1f} metres.' if max(far) - min(far) > 0.15 else f'Goes {max(far):.1f} metres.'
        if v: more['about'] = f'In place; {sum(v) / len(v):.1f} metres a second.'
        elif old.get(cid, {}).get('about') and not raw: more.setdefault('about', old[cid]['about'])
        if old.get(cid, {}).get('loop'): c['loop'] = True
        out.append({**c, **more})
    two = lambda folder, n: {k: os.path.join(folder, f'{k}_{n}.anim.bin') for k in 'fm'}
    for n in sorted({os.path.basename(p)[2:-9] for p in glob.glob(os.path.join(L, '*.anim.bin'))}):
        if n.startswith('style_walk_'): s = n[11:]; add('lib_' + n, two(L, n), 'Walking: ' + WALKS.get(s, s), 'Walking', '100style')
        elif n in OTHERS: add('lib_' + n, two(L, n), *OTHERS[n])
        else: add('lib_' + n, two(L, n), *title(n), 'rocketbox')
    for n, t, g in OWN: add(n, two(C, n), t, g, 'rocketbox')
    for s, (t, g) in STYLES.items(): add('style_' + s, two(os.path.join(HERE, 'data', 'bodies', 'clips'), 'style_' + s), t, g, '100style')
    for c in json.load(open(os.path.join(C, 'walks.json')))['clips']: add(c['id'], two(C, c['id']), 'Walking: ' + c['label'].split(': ')[1], 'Walking', '100style', about=f'In place; {sum(c["speed"].values()) / 2:.1f} metres a second.')
    for c in json.load(open(os.path.join(C, 'dances.json')))['clips']:
        if '_cmu_' in c['id']: add(c['id'], two(C, c['id']), 'Dancing: ' + re.sub(r' \(.*', '', c['label'].split(': ')[1]), 'Dancing', 'cmu', **({'url': c['url']} if '_cmu_' in c['id'] else {}))
    for c in json.load(open(os.path.join(C, 'actions.json')))['clips']: t = re.sub(r' \(CMU.*', '', c['label']); add(c['id'], two(C, c['id']), t[0].upper() + t[1:], 'Crouching and reaching', 'cmu', url=c['url'])
    # titles that come more than once, numbered
    by = {}
    for c in out: by.setdefault((c['group'], c['title']), []).append(c)
    for (_, t), cs in by.items():
        if len(cs) > 1:
            for i, c in enumerate(cs): c['title'] = f'{t} {i + 1}'
    num = lambda t: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', t)]
    out.sort(key=lambda c: (GROUPS.index(c['group']), num(c['title'])))
    with open(os.path.join(C, 'catalogue.json'), 'w') as f:
        f.write('{"groups": ' + json.dumps(GROUPS) + ',\n"licences": ' + json.dumps(LICENCES) + ',\n"sources": ' + json.dumps(SOURCES) + ',\n"clips": [\n' + ',\n'.join(json.dumps(c, ensure_ascii=False) for c in out) + '\n]}\n')
    print(len(out), 'clips', {g: sum(c['group'] == g for c in out) for g in GROUPS})


if __name__ == '__main__': main()
