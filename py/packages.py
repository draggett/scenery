#!/usr/bin/env python3
"""Packages: shared scenery generators (and later behaviours), stage 1 of notes/castle-plan.md.

    python3 py/packages.py            # check every packages/*/package.json: files' sha256, ids; and the catalogue
    python3 py/packages.py --update   # fill in the files' sha256, write packages/index.json (the catalogue)

A package's id is the sha256 of its canonical package.json (keys sorted, no spaces, UTF-8), the same as
js/packages.js computes in the page; package.json lists every file's sha256, so the id covers the whole
contents. Worlds pin ids in their manifest ("uses"); py/check_manifest.py checks those pins.
"""
import glob, hashlib, json, os, sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
PKG_DIR = os.path.join(ROOT, 'packages')


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def package_id(pkg):
    return hashlib.sha256(canonical(pkg).encode('utf-8')).hexdigest()


def file_sha(path):
    with open(os.path.join(ROOT, path), 'rb') as f: return hashlib.sha256(f.read()).hexdigest()


def load_all():
    out = {}
    for p in sorted(glob.glob(os.path.join(PKG_DIR, '*', 'package.json'))):
        with open(p, encoding='utf-8') as f: out[os.path.basename(os.path.dirname(p))] = (p, json.load(f))
    return out


def check(update=False):
    problems, cat = [], []
    for name, (path, pkg) in load_all().items():
        if pkg.get('name') != name: problems.append(f'{name}: name is {pkg.get("name")!r}')
        if pkg.get('licence') not in ('ours', 'CC0-1.0', 'PDDL-1.0', 'PD'): problems.append(f'{name}: licence {pkg.get("licence")!r}')
        if pkg.get('entry') not in [f['path'] for f in pkg.get('files', [])]: problems.append(f'{name}: entry not among its files')
        for f in pkg.get('files', []):
            if not os.path.exists(os.path.join(ROOT, f['path'])): problems.append(f'{name}: {f["path"]} missing'); continue
            h = file_sha(f['path'])
            if f.get('sha256') != h:
                if update: f['sha256'] = h
                else: problems.append(f'{name}: {f["path"]} changed (run with --update)')
        if update:
            with open(path, 'w', encoding='utf-8') as fh: json.dump(pkg, fh, indent=2, ensure_ascii=False); fh.write('\n')
        cat.append({'name': name, 'version': pkg.get('version'), 'id': package_id(pkg), 'builds': [b.get('type') for b in pkg.get('builds', [])]})
    idx = os.path.join(PKG_DIR, 'index.json')
    want = {'format': 'scenery-catalogue/1', 'packages': cat}
    if update:
        with open(idx, 'w', encoding='utf-8') as fh: json.dump(want, fh, indent=2, ensure_ascii=False); fh.write('\n')
    elif not os.path.exists(idx) or json.load(open(idx, encoding='utf-8')) != want:
        problems.append('packages/index.json is out of date (run with --update)')
    return problems, {c['name']: c['id'] for c in cat}


if __name__ == '__main__':
    probs, ids = check('--update' in sys.argv)
    for n, i in ids.items(): print(f'{n:12s} {i}')
    for p in probs: print('  ', p)
    sys.exit(1 if probs else 0)
