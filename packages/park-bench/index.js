// Package "park-bench" (scenery-package/1): the park's bench, wooden slats on iron frames, two seats
// each (OMI_seat-like: back, knee and foot points). Moved from js/site.js unchanged (stage 1 of
// notes/castle-plan.md). Type furniture.seating.bench in the taxonomy (scaling study 11.3).
import { matYaw, yawToward, xf, composeTRS, multiply, srgb } from '../../js/site-kit.js';

const WOOD = srgb('#7a5434'), IRON = srgb('#26282b');
function buildBench(mesh, m) {
  // local frame: the sitter faces +z; seat 1.6 m wide, 0.45 m high, back toward -z
  for (const sx of [-0.7, 0.7]) {
    mesh.box([sx - 0.03, 0, -0.25], [sx + 0.03, 0.42, -0.19], IRON, m);
    mesh.box([sx - 0.03, 0, 0.13], [sx + 0.03, 0.62, 0.19], IRON, m);   // front leg, carried up as the arm rest's support
    mesh.box([sx - 0.03, 0.42, -0.25], [sx + 0.03, 0.86, -0.2], IRON, m);
    mesh.box([sx - 0.035, 0.62, -0.22], [sx + 0.035, 0.66, 0.22], IRON, m);   // arm rest
  }
  for (let k = 0; k < 4; k++) mesh.box([-0.8, 0.42, -0.2 + k * 0.1], [0.8, 0.45, -0.12 + k * 0.1], WOOD, m);
  // (the back's slats bolted on behind the uprights, clear of them: they had shared the uprights' back face, and
  // the two flickered seen from behind; Dave, 13 Dec)
  for (let k = 0; k < 3; k++) mesh.box([-0.8, 0.5 + k * 0.12, -0.285], [0.8, 0.59 + k * 0.12, -0.255], WOOD, m);
  // two seats (OMI_seat-like, in the bench frame)
  return [-0.4, 0.4].map((x) => ({ back: [x, 0.45, -0.2], knee: [x, 0.45, 0.2], foot: [x, 0, 0.35], angle: Math.PI / 2, offset: x, solid: { x: -x, hw: 0.8, front: 0.2, back: -0.285, top: 0.86, thick: 0.085 } }));
}

export const builders = {
  bench: {
    build(items, ctx) {
      const mesh = ctx.shared('furniture');
      for (const o of items) {
        const yaw = o.faceToward ? yawToward(o.at, o.faceToward) : (o.yaw ?? 0);
        const m = matYaw(o.at[0], o.at[1], yaw);
        for (const s of buildBench(mesh, m)) {
          // a bench's seat frame: its own position along the bench, facing as the bench faces
          const sm = multiply(m, composeTRS([s.back[0], 0, 0], [0, 0, 0, 1], [1, 1, 1]));
          ctx.seats.push({ name: `${o.id}/${s.offset < 0 ? 'left' : 'right'}`, group: o.id, label: `${ctx.label}: ${o.id}`, matrix: sm, back: [0, s.back[1], s.back[2]], knee: [0, s.knee[1], s.knee[2]], foot: [0, 0, s.foot[2]], angle: s.angle, solid: s.solid });
        }
        const a = xf(m, [-0.8, 0, -0.03]), b = xf(m, [0.8, 0, -0.03]);
        ctx.nav.capsules.push({ a: [a[0], a[2]], b: [b[0], b[2]], r: 0.3 });
      }
    }
  }
};
