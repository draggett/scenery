#!/usr/bin/env python3
"""Check a scene's manifest (PLAN.md section 3, format scenery-manifest/1 or /2).

    python3 py/check_manifest.py [scenes/room ...]      # default: every scenes/*/ with a manifest
    python3 py/check_manifest.py scenes/room --update   # fill in missing/changed sha256 of our own files

Checks: every file in the scene folder (except manifest.json, scene.json, site.json) is listed;
every listed file exists and its sha256 matches; every licence is allowed. Exit status 1 on any
problem. Allowed: CC0-1.0, PDDL-1.0, public-domain marks, and our own work ("ours"). Permissive
licences that need attribution (CC-BY-4.0, MIT, Apache-2.0) are allowed only for components whose
"approved" field records Dave's agreement.

Format 2 (docs/castle-plan.md, stage 1) adds "uses": the shared packages the world loads, each pinned by
its id ({"package": name, "id": sha256}); each must exist, be unchanged (py/packages.py) and match its
pin. --update re-pins them to the current ids.
"""
import argparse, glob, hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import packages as pkgs

ALLOWED = {'CC0-1.0', 'PDDL-1.0', 'PD', 'ours'}
ATTRIBUTION = {'CC-BY-4.0', 'CC-BY-3.0', 'MIT', 'Apache-2.0'}
SKIP = {'manifest.json', 'scene.json', 'site.json'}
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''): h.update(chunk)
    return h.hexdigest()


def check(folder, update=False):
    path = os.path.join(folder, 'manifest.json')
    man = json.load(open(path))
    problems = []
    if man.get('format') not in ('scenery-manifest/1', 'scenery-manifest/2'): problems.append(f'format is {man.get("format")!r}')
    if man.get('uses'):
        if man.get('format') != 'scenery-manifest/2': problems.append('"uses" needs format scenery-manifest/2')
        pprobs, ids = pkgs.check(False)
        for u in man['uses']:
            name = u.get('package')
            if name not in ids: problems.append(f'uses {name!r}: no such package'); continue
            problems += [p for p in pprobs if p.startswith(f'{name}:')]
            if u.get('id') != ids[name]:
                if update: u['id'] = ids[name]
                else: problems.append(f'uses {name}: pinned {str(u.get("id"))[:12]}..., the package is now {ids[name][:12]}... (run with --update)')
    listed = set()
    for c in man.get('components', []):
        cid, lic = c.get('id', '?'), c.get('licence')
        if lic not in ALLOWED and not (lic in ATTRIBUTION and c.get('approved')):
            problems.append(f'{cid}: licence {lic!r} not allowed' + (' without approval' if lic in ATTRIBUTION else ''))
        if lic in ATTRIBUTION and not c.get('author'): problems.append(f'{cid}: {lic} needs an author for attribution')
        if c.get('kind') == 'generator':      # code, relative to the project root
            if not os.path.exists(os.path.join(ROOT, c['file'])): problems.append(f'{cid}: generator {c["file"]} missing')
            continue
        f = os.path.join(folder, c['file']); listed.add(os.path.normpath(f))
        if not os.path.exists(f):
            problems.append(f'{cid}: {c["file"]} missing' + (f' (fetch from {c.get("source")})' if c.get('source') else '')); continue
        h = sha256(f)
        if c.get('sha256') != h:
            if update and lic == 'ours': c['sha256'] = h
            else: problems.append(f'{cid}: sha256 mismatch for {c["file"]}')
    for f in glob.glob(os.path.join(folder, '**', '*'), recursive=True):
        if os.path.isfile(f) and os.path.basename(f) not in SKIP and not os.path.basename(f).startswith('.') \
                and os.path.normpath(f) not in listed and not (f.endswith('.br') and os.path.normpath(f[:-3]) in listed):   # (.br: the same, packed: tools/pack-brotli.mjs)
            problems.append(f'{os.path.relpath(f, folder)} is not in the manifest')
    if update: json.dump(man, open(path, 'w'), indent=2); open(path, 'a').write('\n')
    return problems


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('folders', nargs='*')
    ap.add_argument('--update', action='store_true')
    a = ap.parse_args()
    folders = a.folders or sorted(os.path.dirname(p) for p in glob.glob(os.path.join(ROOT, 'scenes', '*', 'manifest.json')))
    bad = 0
    for d in folders:
        probs = check(d, a.update)
        print(f'{os.path.relpath(d, ROOT)}: ' + ('ok' if not probs else f'{len(probs)} problem(s)'))
        for p in probs: print('   ', p)
        bad += bool(probs)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
