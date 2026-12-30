// Package "buildings" (scenery-package/1): procedural buildings from a spec in the site plan (js/buildings.js:
// storeys, rooms, doors, stairs, windows, roof, furniture, lamps; PLAN.md S0q). The same steps as
// js/site.js buildSite (stage 1 of docs/castle-plan.md):
//   regions: each building's footprint with its gravel surround, before the material map is drawn;
//   build:   the building's primitives, lamps as room lights, mirrors, doors (swinging leaves), seats (chairs
//            as their own draws), openings, and a nav zone (walls, floors, stairs, closed doors);
//   finish:  places to go to (every room, at a free spot near its middle), after every obstacle is known;
//   and the model's buildingAt, roomAt and lightsAt.
import { buildBuilding, footprint, MATERIALS, TWO_SIDED } from '../../js/buildings.js';
import { doorMatrix, darkDoorway, splitInside } from '../../js/site.js';
import { xf, xfDir, norm3, identity, multiply, matYawRad, plain } from '../../js/site-kit.js';

const roomName = (id) => ({ cafe: 'café', wc: 'WC', meeting: 'meeting room', sitting: 'sitting area', bedroom2: 'second bedroom', living: 'living room' }[id] || id);

export const builders = {
  building: {
    regions(items) {
      return items.map((o) => ({ id: `${o.id}-plot`, type: 'footprint', polygon: footprint(o), surround: o.surround ?? { surface: 'gravel', width: 2 } }));
    },
    build(items, ctx) {
      const builtList = (ctx.state.builtList = []), lightRanges = (ctx.state.lightRanges = []);
      const { nav, primitives, seats } = ctx, doors = ctx.doors;
      const M = ctx.model, roomLights = (M.roomLights ||= []), mirrors = (M.mirrors ||= []), openings = (M.openings ||= []);
      for (const o of items) {
        const b = buildBuilding(o);
        // its lamps, ground storey first, then the upper ones; each group of primitives tests only its own
        const ranges = {};
        for (const grp of ['scene', 'upper']) {
          const first = roomLights.length;
          for (const l of b.lamps) {
            if (!l.box || (grp === 'scene') !== (l.storey === 0)) continue;
            roomLights.push({ pos: xf(b.M, l.pos), range: l.range ?? 6, colour: l.colour || [1.0, 0.84, 0.62], intensity: l.intensity, flicker: l.flicker || 0,
              box: l.box, frame: [b.M[12], b.M[14], Math.cos(b.yaw), Math.sin(b.yaw)] });
          }
          ranges[grp] = [first, roomLights.length - first];
        }
        ranges.roof = ranges.upper;
        lightRanges.push({ at: [b.M[12], b.M[14]], c: Math.cos(b.yaw), s: Math.sin(b.yaw), W: b.W, D: b.D, ranges, high: b.lofts.length && b.storeys === 1 ? b.yTop : 0 });   // (high: up on a gallery it is still the ground storey's lamps)
        // mirrors (Dave, 2 Dec: the one over the café's basin showed nothing): a quad just in front of the
        // chrome, drawn from a reflection view (scene-player.html updateMirror; mesh-gpu.js procId 9)
        for (const m of b.mirrors) {
          const c = xf(b.M, m.c), n = norm3(xfDir(b.M, m.n)), u = norm3(xfDir(b.M, m.u)), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
          const [hu, hv] = m.half, id = `${b.id}/mirror${mirrors.length}`;
          const P = (a, bb) => [c[0] + u[0] * a + v[0] * bb, c[1] + u[1] * a + v[1] * bb, c[2] + u[2] * a + v[2] * bb];
          const q = [P(-hu, -hv), P(hu, -hv), P(hu, hv), P(-hu, hv)];
          // wound to face n
          const e1 = q[1].map((x, k) => x - q[0][k]), e2 = q[2].map((x, k) => x - q[0][k]), fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          const idx = fn[0] * n[0] + fn[1] * n[1] + fn[2] * n[2] > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
          primitives.push({ id, position: new Float32Array(q.flat()), normal: new Float32Array([...n, ...n, ...n, ...n]), uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
            colour: null, indices: new Uint32Array(idx), vertexCount: 4, matrix: identity(), materialData: plain(), procId: 9, part: 'mirror', noShadow: true,
            group: m.storey > 0 ? 'upper' : 'scene' });
          mirrors.push({ id, c, n, u, v, half: m.half, building: b.id, storey: m.storey, floor: xf(b.M, [0, m.floor, 0])[1] });
        }
        for (const g of b.builder.groups.values()) {
          if (!g.i.length) continue;
          const mark = /[*~^]$/.exec(g.mat)?.[0], tinted = !!mark, mat = tinted ? g.mat.slice(0, -1) : g.mat;   // ('oak*': the world's oak, the colours given kept as a tint; '^' the same, old stone outdoors, its uv already parts of the picture; '~' a floor whose colours are its marks: js/buildings.js marksOf)
          const m = MATERIALS[mat] || MATERIALS.furniture;
          const prim = {
            position: new Float32Array(g.p), normal: new Float32Array(g.n), uv: new Float32Array(g.uv), colour: new Float32Array(g.c),
            indices: new Uint32Array(g.i), vertexCount: g.p.length / 3, matrix: b.M, group: g.group
          };
          const tex = !m.glass && ctx.surfaces?.[mat];
          if (tex) {
            // a material the world gives a picture (site "surfaces"; the castle's flagstones, timber):
            // shaded as plain, uv in metres → tiles (the picture upright on walls), lit as indoors
            const t = tex.tile ?? 2;
            if (mark !== '^') for (let k = 0; k < prim.uv.length; k += 2) { prim.uv[k] /= t; prim.uv[k + 1] /= -t; }
            if (!tex.keepColour && !tinted) prim.colour.fill(1);
            // (glow: lit from behind, drawn as bright as the picture whatever the light in the room: the
            // castle chapel's stained glass; Dave, 9 Dec)
            if (tex.glow) { prim.unlit = true; prim.colour.fill(tex.glow); for (let k = 3; k < prim.colour.length; k += 4) prim.colour[k] = 1; }
            Object.assign(prim, { materialData: plain({ image: tex.image, doubleSided: TWO_SIDED.has(g.mat) }), procId: 5, ...(tex.decal ? { blend: true, noShadow: true } : {}), params: [(tex.vary ? 32 : 0) + (tex.cutout ? 64 : 0) + (tex.decal ? 128 : 0), tex.indoor === false ? 0 : 0.45, ...(g.group === 'roof' && b.storeys === 1 ? ranges.scene : ranges[g.group])] });
          } else if (m.glass) Object.assign(prim, { materialData: plain({ baseColor: [0.6, 0.7, 0.75, 0.25], doubleSided: true, alphaCutoff: 0.001 }), procId: 6, noShadow: true });
          else Object.assign(prim, { materialData: plain({ doubleSided: TWO_SIDED.has(g.mat), emissive: m.emissive || [0, 0, 0] }), procId: 5, params: [m.pattern, m.indoor ? 0.45 : 0, ...(g.mat === 'ceiling' ? ranges.scene : ranges[g.group])], ...(m.blend ? { noShadow: true, blend: true } : {}) });
          if (tex && mark === '~') prim.params[0] += 512;
          if (tex && mark === '^') prim.params = [prim.params[0] + 256, 0, 9, 1];   // (trodden: no lichen, less moss)
          primitives.push(...(prim.params?.[1] > 0 ? splitInside(prim, b) : [prim]));
        }
        // its fires (the castle's hearths), in the world: heard crackling (js/fire-sound.js)
        for (const f of b.fires || []) (M.fires ||= []).push({ pos: xf(b.M, f.pos), building: b.id, storey: f.storey });
        // its galleries: where a tap from below on the rail leads
        for (const l of b.lofts || []) { const [p, q] = l.tap.map((v) => xf(b.M, v)); (M.lofts ||= []).push({ building: b.id, y: l.y, stand: xf(b.M, l.stand), tap: [p.map((v, k) => Math.min(v, q[k])), p.map((v, k) => Math.max(v, q[k]))] }); }
        for (const d of b.doors) {
          const g = d.leaf.groups.values().next().value;
          d.M = b.M; d.world = xf(b.M, d.centre);
          // (a leaf of a world surface tiled in metres, as its walls are: the stalls' oak half door)
          const uv = new Float32Array(g.uv), tile = d.uvTile && ctx.surfaces?.[g.mat]?.tile;
          if (tile) for (let k = 0; k < uv.length; k += 2) { uv[k] /= tile; uv[k + 1] /= -tile; }
          primitives.push({
            id: d.id, position: new Float32Array(g.p), normal: new Float32Array(g.n), uv, colour: new Float32Array(g.c),
            indices: new Uint32Array(g.i), vertexCount: g.p.length / 3, matrix: doorMatrix(d), group: d.group,
            materialData: plain({ image: ctx.surfaces?.[g.mat]?.image || null }), procId: 5, params: [0, 0.45, ...ranges[d.group]]
          });
          doors.push(d);
        }
        for (const st of b.seats) {
          const m = multiply(b.M, matYawRad(st.frame.o, st.frame.yaw));
          const seat = { name: st.name, group: st.group, label: st.label, matrix: m, back: st.back, knee: st.knee, foot: st.foot, angle: Math.PI / 2, table: st.table, solid: st.solid };
          if (st.chair) {
            // the chair as its own draw, moved along the seat's back-front line (js/seating.js)
            const g = st.chair.groups.values().next().value;
            seat.chair = { id: `${st.name}/chair`, offset: 0 };
            primitives.push({
              id: seat.chair.id, position: new Float32Array(g.p), normal: new Float32Array(g.n), uv: new Float32Array(g.uv), colour: new Float32Array(g.c),
              indices: new Uint32Array(g.i), vertexCount: g.p.length / 3, matrix: m, group: st.chairGroup,
              materialData: plain(), procId: 5, params: [0, 0.45, ...ranges[st.chairGroup]]
            });
          }
          seats.push(seat);
        }
        builtList.push(b);
        // its windows and outside doors in the world (whether the outside shows from within)
        for (const o of b.openings) {
          const pts = o.pts.map((q) => xf(b.M, q));
          const op = { building: b.id, back: o.back?.map((q) => xf(b.M, q)), storey: o.storey, door: o.door, pts, c: [0, 1, 2].map((k) => (pts[0][k] + pts[2][k]) / 2) };
          openings.push(op); if (o.door) primitives.push(darkDoorway(op));
        }
        const bdoors = b.doors;
        nav.addZone({ at: [b.M[12], b.M[14]], yaw: b.yaw, size: [b.W, b.D], blockers: b.nav.blockers, surfaces: b.nav.surfaces, yTop: b.yTop,
          dynamic: () => bdoors.filter((d) => Math.abs(d.angle) < 0.5).map((d) => d.closedBox) });
      }
      ctx.model.buildings = (ctx.model.buildings || 0) + items.length;
      const extend = this.extend(builtList, lightRanges);
      Object.assign(ctx.model, extend);
    },
    finish(items, ctx) {
      const { nav } = ctx, builtList = ctx.state.builtList, places = (ctx.model.places ||= []);
      // places to go to (Dave: switch easily between the park, the café, the meeting room…): every room,
      // standing at a free spot near its middle, facing the middle
      for (const b of builtList) {
        const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), toW = (lx, lz) => [b.M[12] + c * lx + sn * lz, b.M[14] - sn * lx + c * lz];
        for (const r of b.rooms) {
          const [x0, z0, x1, z1] = r.rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
          let best = null;
          for (let lx = x0 + 0.6; lx <= x1 - 0.6; lx += 0.3) {
            for (let lz = z0 + 0.6; lz <= z1 - 0.6; lz += 0.3) {
              const [wx, wz] = toW(lx, lz), d = Math.hypot(lx - cx, lz - cz);
              if (best && d >= best.d) continue;
              if (nav.isFree(wx, r.y, wz, 0.45)) best = { d, lx, lz, wx, wz };
            }
          }
          if (!best) continue;
          const [mx, mz] = toW(cx, cz);
          const yaw = best.d > 0.3 ? Math.atan2(mx - best.wx, mz - best.wz) : Math.atan2(c * 0 + sn * 1, c * 1);
          const nice = roomName(r.id);
          places.push({ group: b.label, label: `${nice}${b.storeys > 1 ? (r.storey ? ' (upstairs)' : ' (downstairs)') : ''}`, pos: [best.wx, r.y, best.wz], yaw, storey: r.storey, building: b.id });
        }
        for (const l of b.lofts || []) { const p = xf(b.M, l.stand); places.push({ group: b.label, label: l.id, pos: p, yaw: b.yaw + l.yaw, storey: l.storey, building: b.id }); }
      }
    },
    extend(builtList, lightRanges) {
      return {
        /** The building a world point is inside (its footprint, between the ground and the top of its walls), as { id, storey }, or null. */
        buildingAt(p) {
          for (const b of builtList) {
            const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), dx = p[0] - b.M[12], dz = p[2] - b.M[14];
            const lx = c * dx - sn * dz, lz = sn * dx + c * dz;
            if (lx < 0 || lz < 0 || lx > b.W || lz > b.D || p[1] < 0 || p[1] > b.yTop) continue;
            const ys = b.rooms.map((r) => r.y).filter((y) => y <= p[1] + 0.05);
            return { id: b.id, storey: ys.length ? b.rooms.find((r) => r.y === Math.max(...ys)).storey : 0 };
          }
          return null;
        },
        /** The room at a world position (feet): { name, building, storey }, or null outside (Dave: show room names). */
        roomAt(p) {
          for (const b of builtList) {
            const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), dx = p[0] - b.M[12], dz = p[2] - b.M[14];
            const lx = c * dx - sn * dz, lz = sn * dx + c * dz;
            if (lx < 0 || lz < 0 || lx > b.W || lz > b.D) continue;
            for (const r of b.rooms) {
              if (p[1] < r.y - 1.2 || p[1] > r.y + (r.high || 0) + 1.2) continue;   // (high: up on its gallery too, and on the stair)
              const [x0, z0, x1, z1] = r.rect;
              if (lx >= x0 && lx <= x1 && lz >= z0 && lz <= z1) return { name: roomName(r.id), building: b.label, storey: r.storey };
            }
          }
          return null;
        },
        /** Indoors at a world position (feet): { indoor: ambient factor, lights: [first, count] }, or null outdoors. */
        lightsAt(p) {
          for (const L of lightRanges) {
            const dx = p[0] - L.at[0], dz = p[2] - L.at[1], lx = L.c * dx - L.s * dz, lz = L.s * dx + L.c * dz;
            if (lx < 0 || lz < 0 || lx > L.W || lz > L.D || p[1] < 0.05) continue;
            return { indoor: 0.45, lights: p[1] > (L.high || 2.0) ? L.ranges.upper : L.ranges.scene };
          }
          return null;
        }
      };
    }
  }
};
