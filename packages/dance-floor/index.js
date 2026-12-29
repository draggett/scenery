// Package "dance-floor" (scenery-package/1): iron bollards round a paved circle where a group dances
// (Dave, 4 Dec). Moved from js/site.js unchanged (stage 1 of notes/castle-plan.md). The dancing itself
// is scenes/park/parts/dance.js (a behaviour, in the runtime for now); this package gives the place: the model's
// danceFloors and the bollards as obstacles.
import { matYaw, srgb, DEG } from '../../js/site-kit.js';

const IRON = srgb('#26282b');
/**
 * A dance floor (Dave, 4 Dec: a group of dancers in the park): a paved circle (a 'paving' region in
 * site.json) ringed by short iron bollards, with gaps where paths come in (o.gaps: compass yaws, degrees).
 * Returns the bollards' places [x, z] (for the walkable map).
 */
function danceBollards(o) {
  const n = o.bollards ?? 12, r = o.radius + 0.25, gaps = (o.gaps || []).map((g) => g * DEG), out = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / n;                   // a compass yaw: 0 toward +z, 90° toward +x
    if (gaps.some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.32)) continue;
    out.push([o.at[0] + r * Math.sin(a), o.at[1] + r * Math.cos(a)]);
  }
  return out;
}
function buildDanceFloor(mesh, o) {
  for (const [x, z] of danceBollards(o)) {
    const m = matYaw(x, z, 0);
    mesh.box([-0.07, 0, -0.07], [0.07, 0.62, 0.07], IRON, m);
    mesh.box([-0.1, 0.62, -0.1], [0.1, 0.68, 0.1], IRON, m);
  }
}


export const builders = {
  dancefloor: {
    build(items, ctx) {
      const mesh = ctx.shared('furniture');
      ctx.model.danceFloors ||= [];
      for (const o of items) {
        buildDanceFloor(mesh, o);
        ctx.model.danceFloors.push({ id: o.id, label: o.label || o.id, at: [o.at[0], 0, o.at[1]], radius: o.radius, gaps: o.gaps || [] });
        for (const p of danceBollards(o)) ctx.nav.capsules.push({ a: p, b: p, r: 0.12 });
      }
    }
  }
};
