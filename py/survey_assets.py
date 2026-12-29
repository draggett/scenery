#!/usr/bin/env python3
"""Survey of public-domain (CC0) assets for the park (PLAN.md S0p step 0).

    python3 py/survey_assets.py            # writes docs/asset-survey.json (metadata only)
    python3 py/survey_assets.py --castle   # the castle's candidates: docs/castle-asset-survey.json

Reads public metadata APIs (Poly Haven, Sketchfab search/model, ambientCG); downloads no assets.
The candidates are a curated list below; the script fills in names, authors, licences, triangle
counts, sizes and thumbnail URLs, and checks each licence is CC0. docs/asset-survey.html shows the
result so Dave can choose; only what he picks gets downloaded (and listed in the scene manifest).
"""
import json, os, sys, urllib.request, urllib.parse

UA = {'User-Agent': 'scenery-survey'}
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'docs', 'asset-survey.json')


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
        return json.load(r)


# group -> list of (source, id, note). Notes say why it is here and what to watch for.
CANDIDATES = {
    'Trees: oak': [
        ('sketchfab', '61913902ec864f1aa867b19cdfd3980c', 'AI-generated (TRELLIS.2) then retouched; check the crown up close'),
    ],
    'Trees: birch': [
        ('sketchfab', '13ab011ed10946b2ba91757113feac1c', 'AI-generated (TRELLIS.2)'),
        ('sketchfab', '7f339cdaff014536b495a5d31c1f7eb9', 'AI-generated (TRELLIS.2)'),
    ],
    'Trees: willow': [
        ('sketchfab', '7e0cd3af901c40ba87a559d579418e39', 'AI-generated (TRELLIS.2)'),
    ],
    'Trees: maple': [
        ('sketchfab', 'd425a7d09e5f4e86a467f0ac4f5bc5d0', 'AI-generated (TRELLIS.2), summer green'),
    ],
    'Trees: flowering': [
        ('polyhaven', 'jacaranda_tree', 'scanned; purple blossom; 24 m tall as scanned, rescale'),
        ('sketchfab', 'd36203f4561b4ead9444f68bfe00b08e', 'AI-generated apple tree'),
    ],
    'Trees: conifer': [
        ('sketchfab', 'a2b4fc5e884d44519775ecb2bfd90d6d', 'AI-generated Scots pine'),
        ('sketchfab', '3f9626c61b2b4d2389a39885969d0262', 'AI-generated noble fir'),
        ('polyhaven', 'fir_sapling', 'scanned young fir, 2.7 m'),
        ('polyhaven', 'fir_tree_01', 'full-size fir, 7.9 M triangles: would need heavy decimation'),
    ],
    'Trees: other': [
        ('polyhaven', 'island_tree_02', 'broadleaf, 8.5 m; 1.8 M triangles'),
        ('polyhaven', 'tree_small_02', 'small broadleaf, 4.6 m; 4.7 M triangles'),
    ],
    'Shrubs and bed plants': [
        ('polyhaven', 'shrub_01', ''), ('polyhaven', 'shrub_02', ''), ('polyhaven', 'shrub_03', ''), ('polyhaven', 'shrub_04', ''),
        ('polyhaven', 'flower_gazania', 'low triangle count; good for scattering'),
        ('polyhaven', 'flower_ursinia', ''), ('polyhaven', 'flower_empodium', 'very light (5.8 k)'),
        ('polyhaven', 'periwinkle_plant', ''), ('polyhaven', 'dandelion_01', ''),
    ],
    'Benches and seats': [
        ('polyhaven', 'painted_wooden_bench', 'very light (630)'),
        ('polyhaven', 'wooden_picnic_table', ''),
        ('polyhaven', 'modular_street_seating', 'modern urban seating'),
        ('sketchfab', 'd551b0790d874218a746c4af2f4b558d', 'AI-generated'),
        ('sketchfab', '376fbb3610724245a1c969540675b3f5', 'AI-generated'),
        ('sketchfab', '7846ee1992de42ada56aedc7e3b5e46d', 'low-poly, stylised'),
    ],
    'Lamps, gates, other park furniture': [
        ('polyhaven', 'street_lamp_01', ''), ('polyhaven', 'street_lamp_02', ''),
        ('polyhaven', 'large_iron_gate', 'a park gate'),
        ('polyhaven', 'stone_fire_pit', ''),
        ('sketchfab', 'e0ffe6efc1a745c78151d7bca2d93724', 'scanned fountain (Vienna), ~0.5 M faces'),
    ],
    'Buildings (S0q, later)': [
        ('sketchfab', 'c5f4088ac04c45e491be44ff666474b6', 'low-poly cottage, stylised'),
        ('sketchfab', '75811f72c1d54c609a3c2e1778d4066d', 'scanned Irish thatched cottage'),
        ('sketchfab', 'd052ced61340496890eda53122c02d67', 'scanned wooden cottage (Kraków)'),
    ],
    'Textures: grass': [
        ('polyhaven', 'leafy_grass', ''), ('polyhaven', 'sparse_grass', ''), ('polyhaven', 'grass_path_2', 'grass worn by a path'),
        ('ambientcg', 'Grass001', ''), ('ambientcg', 'Grass004', ''), ('ambientcg', 'Grass005', ''),
    ],
    'Textures: gravel': [
        ('polyhaven', 'gravel', ''), ('polyhaven', 'bicolour_gravel', ''), ('polyhaven', 'clean_pebbles', ''),
        ('polyhaven', 'leaf_scattered_gravel', ''), ('ambientcg', 'Gravel022', ''), ('ambientcg', 'Gravel040', ''),
    ],
    'Textures: paths and paving': [
        ('polyhaven', 'brick_pavement', ''), ('polyhaven', 'stone_pathway_02', ''), ('polyhaven', 'cobblestone_floor_01', ''),
        ('polyhaven', 'patterned_concrete_pavers_03', ''), ('polyhaven', 'park_dirt', 'unpaved park path'),
        ('ambientcg', 'Pathway004', ''),
    ],
    'Textures: bed soil and mulch': [
        ('polyhaven', 'raked_dirt', ''), ('polyhaven', 'brown_mud', ''), ('polyhaven', 'wood_chips', 'bark mulch'),
        ('polyhaven', 'forest_leaves_02', 'leaf litter'),
    ],
    'Sky photographs (HDRI, alternative to the sky shader)': [
        ('polyhaven_hdri', 'kloppenheim_01', ''), ('polyhaven_hdri', 'kloppenheim_05', ''),
        ('polyhaven_hdri', 'sunny_rose_garden', 'a garden, sunny with clouds'),
    ],
}

# The castle in the mountains (Dave, 8 Dec; notes/castle-plan.md): a second set, written to
# docs/castle-asset-survey.json with --castle, shown by docs/asset-survey.html?set=castle.
CASTLE = {
    'Stone walls (curtain wall, towers, keep)': [
        ('polyhaven', 'castle_wall_slates', 'coursed slate-like blocks; the main wall candidate'),
        ('polyhaven', 'castle_wall_varriation', 'larger blocks, more variety'),
        ('polyhaven', 'defense_wall', 'fortress wall, aged'),
        ('polyhaven', 'defense_wall_02', ''),
        ('polyhaven', 'castle_brick_07', 'loose, gappy: for ruined or rough parts'),
        ('polyhaven', 'broken_wall', 'stacked rubble stone'),
        ('ambientcg', 'Bricks097', 'grey stone wall'),
        ('ambientcg', 'Bricks085', ''),
    ],
    'Floors: courtyard and interiors': [
        ('polyhaven', 'cobblestone_floor_001', 'muddy medieval cobbles: the courtyard'),
        ('polyhaven', 'cobblestone_large_01', 'large cobbles, dry mud'),
        ('polyhaven', 'floor_pattern_01', 'mossy castle paving'),
        ('polyhaven', 'castle_brick_02_white', 'whitewashed rough stone: interior walls'),
        ('polyhaven', 'dark_wooden_planks', 'great hall floorboards'),
        ('ambientcg', 'PavingStones128', 'flagstones: hall and chapel floors'),
        ('ambientcg', 'RoofingTiles003', 'slate roof'),
    ],
    'Rock, scree and mountain ground': [
        ('polyhaven', 'cliff_side', 'rock face: the crag under the walls'),
        ('polyhaven', 'aerial_rocks_02', 'mossy rock from above: slopes'),
        ('polyhaven', 'aerial_grass_rock', 'grass breaking through rock'),
        ('polyhaven', 'dark_rock_02', 'stratified dark rock'),
        ('polyhaven', 'forrest_ground_03', 'pine needles and soil: under the conifers'),
        ('polyhaven', 'gravel_road', 'the approach road'),
        ('ambientcg', 'Rock030', ''), ('ambientcg', 'Rock035', ''),
        ('ambientcg', 'Snow006', 'snow for the high slopes'), ('ambientcg', 'Snow010A', ''),
    ],
    'Rocks and outcrops (models)': [
        ('polyhaven', 'rock_face_01', 'a small cliff face; 20 k tris'),
        ('polyhaven', 'rock_face_02', '30 k tris'),
        ('polyhaven', 'rock_07', 'boulder, 28 k'), ('polyhaven', 'rock_09', 'boulder, 23 k'),
        ('polyhaven', 'boulder_01', 'lichen boulder, 124 k: decimate'),
        ('polyhaven', 'rock_moss_set_01', 'scatter of mossy stones'),
        ('polyhaven', 'mountainside', 'a cliff, 288 k: decimate; could form the crag'),
    ],
    'Conifers (else our own procedural spruce, fir, larch)': [
        ('polyhaven', 'fir_sapling', 'young fir, 433 k: heavy decimation'),
        ('polyhaven', 'pine_sapling_small', '398 k'),
        ('polyhaven', 'fir_tree_01', 'full-size fir, 7.9 M: far too heavy, shown for comparison'),
        ('sketchfab', '3f9626c61b2b4d2389a39885969d0262', 'AI-generated noble fir'),
        ('sketchfab', 'a2b4fc5e884d44519775ecb2bfd90d6d', 'AI-generated Scots pine'),
        ('polyhaven', 'tree_stump_01', 'stump, 41 k'), ('polyhaven', 'dead_tree_trunk', 'fallen trunk'),
    ],
    'Castle pieces and props': [
        ('polyhaven', 'large_castle_door', 'a fortified gate door, 13 k: the gatehouse'),
        ('polyhaven', 'modular_fort_01', 'modular colonial fort walls: compare with procedural walls'),
        ('polyhaven', 'wooden_barrels_01', 'barrels for the cellar or courtyard'),
        ('polyhaven', 'wine_barrel_01', ''),
        ('polyhaven', 'wooden_crate_01', ''),
        ('polyhaven', 'treasure_chest', '103 k: decimate'),
        ('polyhaven', 'Lantern_01', '34 k'),
        ('polyhaven', 'wooden_candlestick', 'for the high table'),
        ('polyhaven', 'Chandelier_02', 'too ornate? a wheel chandelier would be procedural'),
        ('polyhaven', 'gothic_statue', 'for the chapel or a niche'),
        ('polyhaven', 'cannon_01', 'later than a medieval castle; for a gun platform if wanted'),
        ('polyhaven', 'stone_fire_pit', 'a brazier stand-in in the courtyard'),
    ],
    'Seating and tables (OMI_seat added on import)': [
        ('polyhaven', 'painted_wooden_bench', '630 tris: trestle-bench stand-in'),
        ('polyhaven', 'wooden_table_02', '196 tris: plain table'),
        ('polyhaven', 'GothicBed_01', 'bedchamber, 19 k'),
        ('polyhaven', 'GreenChair_01', 'gothic chair'),
        ('polyhaven', 'WoodenChair_01', 'gothic chair, 20 k'),
        ('polyhaven', 'round_wooden_table_02', ''),
        ('polyhaven', 'wooden_stool_02', ''),
    ],
    'Scanned castles (CC0) for the distance, not to walk into': [
        ('sketchfab', 'f08747faa13348d99a7f5bd2a824f2c2', 'Renvyle Castle, a ruined tower house (Galway), 363 k: on a far hill'),
        ('sketchfab', 'b91f93d6d4fd431eb4310038dca4b56c', 'Montroi Castle ruins on a hill (Spain), 560 k'),
        ('sketchfab', '9052084011464a62b5cd667fe007a34b', 'Aledua Castle ruins (Spain), 742 k'),
    ],
    'Low-poly castle kit (stylised; probably not our style)': [
        ('sketchfab', '824bba5c2db147b695826abda094a4d0', 'round tower base'),
        ('sketchfab', '58a31251b3cf4929899d73a61054d046', 'portcullis'),
    ],
    'Mountain sky photographs (HDRI): backdrop or reference': [
        ('polyhaven_hdri', 'alps_field', 'Alpine valley, mountains, forest'),
        ('polyhaven_hdri', 'champagne_castle_1', 'mountains with a path'),
        ('polyhaven_hdri', 'drakensberg_solitary_mountain', 'a lone mountain over a valley'),
        ('polyhaven_hdri', 'clarens_midday', 'mountain lookout'),
        ('polyhaven_hdri', 'autumn_hill_view', 'valley view'),
    ],
}

CASTLE_LINKS = [
    dict(name='Our own procedural terrain and mountains', url='https://en.wikipedia.org/wiki/Fractal_landscape', licence='ours',
         note='ridged fractal noise for the peaks, a hand-shaped crag and road under the castle from site.json, snow by height and slope; no download, deterministic by seed like the trees'),
    dict(name='Real elevation data: NASA SRTM (30 m) or USGS 3DEP', url='https://www.earthdata.nasa.gov/data/instruments/srtm', licence='public domain',
         note='a real valley (Alps, Rockies, Scottish Highlands) as the far terrain; heights only, textured by our shader'),
    dict(name='A generated mountain panorama (as for the city)', url='backdrop2-walk-north.jpg', licence='ours',
         note='Dave generates a 360-degree panorama of peaks; py/make_backdrop.py cuts the sky out as it did for the city'),
    dict(name='Kenney: Castle Kit', url='https://kenney.nl/assets/castle-kit', licence='CC0-1.0', note='stylised low-poly'),
    dict(name='Quaternius: Medieval Village / Fantasy props', url='https://quaternius.com', licence='CC0-1.0', note='stylised low-poly'),
]

LINKS = [
    dict(name='ffish.asia / floraZia (Sketchfab)', url='https://sketchfab.com/ffishAsia-and-floraZia', licence='CC0-1.0',
         note='many CC0 plant scans (oak, maple, cherry, rose, azalea), but they are specimens (a sprig, leaves, an acorn), not whole plants: not usable as park trees'),
    dict(name='Quaternius: Ultimate Nature / Stylized Nature packs', url='https://quaternius.com', licence='CC0-1.0',
         note='stylised low-poly trees, bushes, flowers; glTF; no API, shown as a link'),
    dict(name='Kenney: Nature Kit', url='https://kenney.nl/assets/nature-kit', licence='CC0-1.0', note='stylised low-poly'),
    dict(name='Blender Sapling Tree Gen (ships with Blender)', url='https://docs.blender.org/manual/en/latest/addons/add_curve/sapling.html',
         licence='output is ours', note='procedural trees with species presets (birch, willow, maple, pine, aspen…) made offline in headless Blender, as the head project does with FBX; naturalistic branch structure, leaves as cards'),
    dict(name='ez-tree (Dan Greenheck)', url='https://github.com/dgreenheck/ez-tree', licence='MIT',
         note='procedural tree generator for three.js; could be ported to our own JS (attribution under MIT)'),
]


def polyhaven(aid, hdri=False):
    info = get(f'https://api.polyhaven.com/info/{aid}')
    files = get(f'https://api.polyhaven.com/files/{aid}')
    size = None
    try:
        if hdri: size = files['hdri']['2k']['hdr']['size']
        elif 'gltf' in files: size = files['gltf']['1k']['gltf']['size'] + sum(v['size'] for v in files['gltf']['1k']['gltf']['include'].values())
        else:
            b = files.get('Diffuse') or files.get('diff') or {}
            size = sum(f.get('size', 0) for k, f in files.items() if k in ('Diffuse', 'nor_gl', 'Rough', 'Displacement') for f in [f.get('1k', {}).get('jpg', {})])
    except (KeyError, TypeError):
        pass
    d = info.get('dimensions')
    kind = 'hdri' if hdri else ('model' if info.get('type') == 2 else 'texture')
    return dict(source='Poly Haven', name=info['name'], author=', '.join(info.get('authors', {}).keys()),
                licence='CC0-1.0', url=f'https://polyhaven.com/a/{aid}',
                thumb=f'https://cdn.polyhaven.com/asset_img/thumbs/{aid}.png?width=320&height=320',
                triangles=info.get('polycount'), size_m=round(max(d) / 1000, 1) if d else None,
                download_bytes=size, kind=kind, made='scanned or modelled by Poly Haven')


def sketchfab(uid):
    m = get(f'https://api.sketchfab.com/v3/models/{uid}')
    lic = (m.get('license') or {}).get('label', '?')
    thumbs = sorted(m['thumbnails']['images'], key=lambda t: abs(t['width'] - 320))
    desc = (m.get('description') or '').lower()
    made = 'AI-generated (stated by author)' if ('trellis' in desc or 'ai tools' in desc or 'ai-generated' in desc) else (
        'photogrammetry' if any(w in desc for w in ('photogrammetry', 'scan', 'reality capture', 'metashape')) or 'ffish' in m['user']['displayName'] else '')
    return dict(source='Sketchfab', name=m['name'], author=m['user']['displayName'],
                licence='CC0-1.0' if lic.startswith('CC0') else lic, url=m['viewerUrl'], thumb=thumbs[0]['url'],
                triangles=m.get('faceCount'), size_m=None, download_bytes=None, kind='model', made=made)


def ambientcg(aid):
    d = get(f'https://ambientcg.com/api/v2/full_json?id={aid}&include=imageData,downloadData')
    a = d['foundAssets'][0]
    prev = a.get('previewImage', {})
    thumb = prev.get('256-PNG') or prev.get('256-JPG-242424') or next(iter(prev.values()), None)
    size = None
    try:
        for f in a['downloadFolders']['default']['downloadFiletypeCategories']['zip']['downloads']:
            if f['attribute'] == '1K-JPG': size = f['size']
    except (KeyError, TypeError):
        pass
    return dict(source='ambientCG', name=aid, author='ambientCG (Lennart Demes)', licence='CC0-1.0',
                url=f'https://ambientcg.com/view?id={aid}', thumb=thumb, triangles=None, size_m=None,
                download_bytes=size, kind='texture', made='photographed')


def main():
    castle = '--castle' in sys.argv
    cands, links = (CASTLE, CASTLE_LINKS) if castle else (CANDIDATES, LINKS)
    out_path = os.path.join(HERE, '..', 'docs', 'castle-asset-survey.json') if castle else OUT
    groups = []
    for group, items in cands.items():
        out = []
        for src, aid, note in items:
            try:
                rec = {'polyhaven': polyhaven, 'sketchfab': sketchfab, 'ambientcg': ambientcg,
                       'polyhaven_hdri': lambda a: polyhaven(a, hdri=True)}[src](aid)
            except Exception as e:      # keep going; report
                print(f'  {group}: {aid}: {e}', file=sys.stderr); continue
            rec.update(id=f'{src}:{aid}', note=note)
            if rec['licence'] != 'CC0-1.0':
                print(f'  {aid}: licence {rec["licence"]} - dropped', file=sys.stderr); continue
            out.append(rec)
        groups.append(dict(group=group, items=out))
        print(f'{group}: {len(out)}')
    json.dump(dict(generated='2026-12-08' if castle else '2026-12-01', groups=groups, links=links), open(out_path, 'w'), indent=1)
    print('wrote', os.path.relpath(out_path))


if __name__ == '__main__':
    main()
