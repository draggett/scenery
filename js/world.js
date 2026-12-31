// A world from its site plan and the packages it uses (stage 1 of docs/castle-plan.md). The castle is
// built this way. The park still uses js/site.js buildSite (Dave, 8 Dec: the park demo stays as it is
// until the scaling work); ?world=1 builds the park through here too, to check that the packages give
// the same park.
//
// The core does what every world needs: the material map and the ground, beds and paths for the walker,
// spawns, doors. Everything placed on the site comes from a package's builder, found in the registry by
// the object's type (with fallback to a parent type in the taxonomy). The order of building follows
// the builders' `order` (hedges 10, furniture 20, beds 30, trees 40, buildings 50), as js/site.js did.
//
// Returns the same model as buildSite.
import { rasterise, doorController, sunDirection } from './site.js';
import { bitmapOf, sourceOf, spent } from './pixels.js';
import { outline, smooth, Mesh, plain, matYaw, identity } from './site-kit.js';
import { Nav } from './nav.js';
import { Packed, packedPictures } from './packed.js';

/** The items a builder entry takes from the site: its objects, the hedges, or regions of a type. */
function itemsFor(site, e, objects) {
  if (e.from === 'hedges') return site.hedges || [];
  if (e.from === 'terrain') return site.terrain ? [site.terrain] : [];
  if (e.from === 'regions') return (site.regions || []).filter((r) => r.type === e.regionType);
  return objects.get(e) || [];
}

export async function buildWorld(site, registry, opts = {}) {
  if (site.format !== 'scenery-site/1') throw new Error(`site format ${site.format}`);
  const dropped = [], fallbacks = [];
  // each object to the builder of its type
  const objects = new Map();
  for (const o of site.objects || []) {
    const hit = registry.resolve(o.type);
    if (!hit) { dropped.push(`${o.id} (no package builds ${o.type})`); continue; }
    if (!hit.exact) fallbacks.push(`${o.id}: ${o.type} → ${hit.entry.type} (${hit.entry.pkg})`);
    if (!objects.has(hit.entry)) objects.set(hit.entry, []);
    objects.get(hit.entry).push(o);
  }
  const entries = [...registry.entries].map((e, i) => ({ e, i })).sort((a, b) => a.e.order - b.e.order || a.i - b.i).map((x) => x.e);

  // regions some objects bring with them (a building's plot), before the material map is drawn
  const extra = [];
  for (const e of entries) if (e.impl.regions) extra.push(...e.impl.regions(itemsFor(site, e, objects)));
  const map = rasterise({ ...site, regions: [...(site.regions || []), ...extra] });
  let image;
  if (map.worn) {                                          // (worn ways: the map's alpha, 255 where nobody walks much)
    const { width: W, height: H } = map.canvas, im = map.canvas.getContext('2d').getImageData(0, 0, W, H), way = map.worn.getContext('2d').getImageData(0, 0, W, H).data;
    for (let i = 0; i < way.length; i += 4) im.data[i + 3] = 255 - way[i];
    map.worn.width = map.worn.height = 0; image = await bitmapOf(im);
  } else image = await createImageBitmap(map.canvas, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const [mx0, mz0, mw, mh] = map.rect;

  // the world's surface textures (site "surfaces": { name: { image, tile (m) } }): each as a picture
  // for draws of its own (ctx.surfaces[name].image, uv scaled by its tile) and as a layer of the
  // renderer's shared set (model.surfaces, 1024 square; the terrain's paving and meadow): only those whose `layer`
  // is asked for while the world is built (the castle's ground takes a few of 25: 5.6 MB each on the graphics chip)
  const surfaces = {}, asked = [], base = new URL(opts.base || './', location.href), packed = opts.packed && site.packed ? await packedPictures(base) : () => null;   // (js/packed.js)
  for (const [name, d] of Object.entries(site.surfaces || {})) {
    try {
      const p = await packed(name), layerOf = (x) => { const i = asked.indexOf(x); return i < 0 ? asked.push(x) - 1 : i; };
      if (p) { p.from = new URL(d.image, base); surfaces[name] = { ...d, image: p, get layer() { return layerOf(p); } }; continue; }
      const r = await fetch(new URL(d.image, base));
      if (!r.ok) { dropped.push(`surface ${name} (${d.image}: HTTP ${r.status})`); continue; }
      const blob = await r.blob();
      const image = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      surfaces[name] = { ...d, image, get layer() { return layerOf(blob); } };
    } catch (e) { dropped.push(`surface ${name} (${e.message})`); }
  }

  const primitives = [];
  // the ground (as js/site.js): a 2 km quad shaded from the material map; with a backdrop, stopping
  // opts.groundMargin beyond the bounds, with a street beyond. A site with "terrain" (the castle) has
  // a package draw the ground instead (shading the same material map inside its flat part).
  const G = 1000, gm = site.terrain ? null : opts.groundMargin;
  if (!site.terrain) {
    const [gx0, gz0, gx1, gz1] = gm == null ? [-G, -G, G, G] : [site.bounds[0][0] - gm, site.bounds[0][1] - gm, site.bounds[1][0] + gm, site.bounds[1][1] + gm];
    primitives.push({
      position: new Float32Array([gx0, 0, gz0, gx0, 0, gz1, gx1, 0, gz1, gx1, 0, gz0]), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      uv: null, colour: null, indices: new Uint32Array([0, 1, 2, 0, 2, 3]), vertexCount: 4, matrix: identity(),
      materialData: plain({ image, linear: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' } }),
      procId: 1, params: [mx0, mz0, 1 / mw, 1 / mh], noShadow: true
    });
    if (gm != null) {
      const y = -0.12;
      primitives.push({
        position: new Float32Array([-G, y, -G, -G, y, G, G, y, G, G, y, -G]), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
        uv: null, colour: null, indices: new Uint32Array([0, 1, 2, 0, 2, 3]), vertexCount: 4, matrix: identity(),
        materialData: plain({ baseColor: [0.16, 0.16, 0.17, 1] }), procId: 8, part: 'street', noShadow: true
      });
    }
  }

  // what the builders share: shared meshes (one draw for all furniture-like boxes) are added after each
  // order group, so the draws come in the same order as before
  const sharedMeshes = new Map();
  const ctx = {
    site, map, groundImage: image, base: opts.base, surfaces, primitives, seats: [], dropped, doors: [], nav: new Nav(), model: {}, state: {},
    label: (site.name || 'park').toLowerCase(),
    shared(name) { if (!sharedMeshes.has(name)) sharedMeshes.set(name, new Mesh()); return sharedMeshes.get(name); }
  };
  const flush = () => {
    for (const m of sharedMeshes.values()) if (m.i.length) primitives.push(m.primitive({ materialData: plain() }));
    sharedMeshes.clear();
  };
  for (let k = 0; k < entries.length; k++) {
    const e = entries[k];
    await e.impl.build(itemsFor(site, e, objects), ctx);
    if (k === entries.length - 1 || entries[k + 1].order !== e.order) flush();
  }

  // beds and paths for the walker (core: they are regions of the site)
  const { nav } = ctx;
  for (const r of site.regions || []) {
    if (r.type === 'bed') {
      const pts = outline(r);
      nav.polys.push({ pts, bbox: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] });
    }
    if (r.type === 'path') {
      const pts = r.circle ? Array.from({ length: 97 }, (_, i) => { const a = (2 * Math.PI * i) / 96; return [r.circle[0] + r.circle[2] * Math.cos(a), r.circle[1] + r.circle[2] * Math.sin(a)]; }) : smooth(r.line, 10);
      nav.paths.push({ id: r.id, pts, width: r.width ?? 2 });
    }
  }
  // then what needs every obstacle known (tree trunks; places in the buildings)
  for (const e of entries) if (e.impl.finish) e.impl.finish(itemsFor(site, e, objects), ctx);

  // (one texture holds them all: packed only if every one is, and of its size)
  const allPacked = asked.every((x) => x instanceof Packed && x.width === 1024 && x.height === 1024), blobOf = async (x) => (x instanceof Packed ? (await fetch(x.from)).blob() : x);
  const layers = allPacked ? [...asked] : await Promise.all(asked.map(async (x) => createImageBitmap(await blobOf(x), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', resizeWidth: 1024, resizeHeight: 1024, resizeQuality: 'high' })));
  const spawns = (site.spawns || []).map((s) => ({ name: s.id, title: s.id, matrix: matYaw(s.at[0], s.at[1], s.yaw ?? 0, s.y ?? 0) }));      // (y: a raised spot, the wall-walk)
  let triangles = 0;
  for (const p of primitives) triangles += p.indices.length / 3;
  const M = ctx.model;
  return {
    primitives, materials: [], spawns, seats: ctx.seats, triangles, dropped, fallbacks, nav,
    danceFloors: [], trees: [], leafCards: 0, plants: 0, buildings: 0, roomLights: [], places: [], mirrors: [], openings: [],
    buildingAt: () => null, roomAt: () => null, lightsAt: () => null,
    ...M,
    surfaces: layers,
    /** Once drawn from the graphics chip: the pictures' own copies let go (the castle's: 200 MB in Safari's engine, which stops a page that needs too much; Dave, 30 Dec: the iPad froze). */
    letGo() { for (const p of new Set([image, ...layers, ...Object.values(surfaces).map((x) => x.image)])) { spent(sourceOf(p)); p.close?.(); } layers.length = 0; for (const x of Object.values(surfaces)) x.image = null; },
    pictures: surfaces,                 // (by name: { image, tile }; for draws of their own, e.g. an activity's props)
    doors: doorController(ctx.doors),
    packages: registry.packages,
    materialMap: { rect: map.rect, width: map.canvas.width, height: map.canvas.height },
    sunDirection: sunDirection(site.sun), sky: site.sky || {},
    bounds: [[site.bounds[0][0], 0, site.bounds[0][1]], [site.bounds[1][0], 30, site.bounds[1][1]]]
  };
}
