#!/usr/bin/env python3
"""A world's surface pictures packed for the graphics chip (ASTC, 4 x 4: iPads, iPhones, Macs, most phones): a quarter of the memory of the
unpacked, and nothing to unpack while loading (Dave, 30 Dec: "Yes to trying packed pictures"). On a Mac only: the packing is macOS's own
(ImageIO). Writes scenes/<world>/packed/<name>.astc (every size from full to 1 x 1, one after the other: 16 bytes for each 4 x 4) and
packed/index.json { name: { w, h, levels, of (the picture's sha256) } }; js/world.js reads them, where site.json says
"packed": true.

    python3 tools/pack-pictures.py castle          (needs numpy and Pillow, and Xcode's swiftc)
"""
import hashlib, json, os, subprocess, sys, tempfile
import numpy as np
from PIL import Image

SWIFT = '''
import Foundation
import ImageIO
let a = CommandLine.arguments
for f in a[1...] {
  let u = URL(fileURLWithPath: f), s = CGImageSourceCreateWithURL(u as CFURL, nil)!, i = CGImageSourceCreateImageAtIndex(s, 0, nil)!
  let o = u.deletingPathExtension().appendingPathExtension("astc")
  let d = CGImageDestinationCreateWithURL(o as CFURL, "org.khronos.astc" as CFString, 1, nil)!
  CGImageDestinationAddImage(d, i, [kCGImagePropertyASTCBlockSize: kCGImagePropertyASTCBlockSize4x4, kCGImageDestinationLossyCompressionQuality: 1.0] as CFDictionary)
  if !CGImageDestinationFinalize(d) { print("could not pack", f); exit(1) }
}
'''


def smaller(a, w, h):
    """Half the size, averaged in light and not in stored values, as the renderer's own smaller copies are."""
    f = Image.fromarray
    return np.stack([np.asarray(f(a[..., c]).resize((w, h), Image.BOX)) for c in range(3)], -1)


def main(world):
    root = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'scenes', world)
    names = json.load(open(os.path.join(root, 'site.json')))['surfaces']
    out = os.path.join(root, 'packed'); os.makedirs(out, exist_ok=True); index = {}
    with tempfile.TemporaryDirectory() as t:
        src, exe = os.path.join(t, 'pack.swift'), os.path.join(t, 'pack'); open(src, 'w').write(SWIFT); subprocess.check_call(['swiftc', '-O', src, '-o', exe])
        for name, d in names.items():
            p = os.path.join(root, d['image']); im = Image.open(p); w, h = im.size
            if im.mode != 'RGB' or w % 4 or h % 4:
                print(f'{name}: left as it is ({im.mode}, {w} x {h})'); continue
            v = np.asarray(im).astype(np.float32) / 255; lin = np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4).astype(np.float32)
            files, k, W, H = [], 0, w, h
            while True:
                s = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-9) ** (1 / 2.4) - 0.055)
                f = os.path.join(t, f'{name}-{k}.png'); Image.fromarray((np.clip(s, 0, 1) * 255 + 0.5).astype(np.uint8)[::-1]).save(f); files.append((f, W, H))   # (macOS writes the bottom row first)
                if W == H == 1: break
                W, H, k = max(1, W // 2), max(1, H // 2), k + 1; lin = smaller(lin, W, H)
            subprocess.check_call([exe, *[f for f, *_ in files]])
            data = b''
            for f, a, b in files:
                x = open(f[:-3] + 'astc', 'rb').read(); n = ((a + 3) // 4) * ((b + 3) // 4) * 16
                assert x[:6] == bytes([0x13, 0xAB, 0xA1, 0x5C, 4, 4]) and len(x) == 16 + n, (name, a, b, len(x)); data += x[16:]
            open(os.path.join(out, f'{name}.astc'), 'wb').write(data)
            index[name] = {'w': w, 'h': h, 'levels': len(files), 'of': hashlib.sha256(open(p, 'rb').read()).hexdigest()[:16]}
            print(f'{name}: {w} x {h}, {len(files)} sizes, {len(data) / 1048576:.2f} MB')
    json.dump(index, open(os.path.join(out, 'index.json'), 'w'), indent=1)
    mf = os.path.join(root, 'manifest.json'); m = json.load(open(mf)); keep = [c for c in m['components'] if not str(c.get('file', '')).startswith('packed/')]
    m['components'] = keep + [{'id': f'packed-{n}', 'kind': 'data' if n == 'index' else 'image', 'file': f'packed/{n}.' + ('json' if n == 'index' else 'astc'), 'author': f"derived from {names[n]['image'] if n in names else 'the pictures'} by tools/pack-pictures.py",
                               'licence': 'ours', 'title': 'what the packed pictures are' if n == 'index' else f'{n}, packed for the graphics chip'} for n in [*index, 'index']]
    json.dump(m, open(mf, 'w'), indent=2, ensure_ascii=False)
    print('now: python3 -B py/check_manifest.py scenes/' + world + ' --update')


main(sys.argv[1] if len(sys.argv) > 1 else 'castle')
