#!/usr/bin/env python3
"""Add the per-figure measurements made in the page (tools/measure-figures.js, saved by /dev/capture as
captures/<time>/capture.json) to data/head-landmarks.json, data/head-anchors.json and data/hair-paint.json.

    python3 -B tools/merge-figures.py captures/<time>/capture.json [--replace]

A body already there is left alone unless --replace.
"""
import json, os, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
cap = json.load(open(sys.argv[1]))
replace = '--replace' in sys.argv
for name, key in (('head-landmarks', 'landmarks'), ('head-anchors', 'anchors'), ('hair-paint', 'paint')):
    p = os.path.join(HERE, 'data', name + '.json')
    d = json.load(open(p))
    added = []
    for body, v in (cap.get(key) or {}).items():
        if body in d['bodies'] and not replace:
            continue
        d['bodies'][body] = v
        added.append(body)
    with open(p, 'w') as f:
        json.dump(d, f, separators=(',', ':'))
    print(f'{name}: {", ".join(added) or "nothing added"}')
