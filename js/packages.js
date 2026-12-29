// Packages: shared scenery generators (and later behaviours), loaded the same way by every world
// (stage 1 of notes/castle-plan.md; the design is the scaling study's section 11.1).
//
// A package is a folder packages/<name>/ with a package.json (format scenery-package/1):
//   { name, version, kind, runtime, entry, builds: [{ object, type, from?, order? }], files: [{ path, sha256 }],
//     requires, licence, credits }
// Its id is the sha256 of its canonical package.json (keys sorted, no spaces; py/packages.py computes the
// same); package.json lists the sha256 of every file, so the id covers the whole contents. A world pins
// ids in its manifest ("uses"); packages/index.json is the catalogue of what is here.
//
// The entry module exports `builders`: for each object it builds, { regions?(items, ctx), build(items, ctx),
// finish?(items, ctx) } (js/world.js calls them). `type` places the object in the taxonomy (scaling study
// 11.3), e.g. furniture.seating.bench: an object asking for a type nobody builds falls back to the nearest
// parent type that someone does (furniture.seating.bench.trestle → furniture.seating.bench).

const ROOT = new URL('../', import.meta.url);           // the project root (packages/ and js/ live here)

/** JSON with keys sorted at every level and no spaces: the form a package's id is the hash of. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

export async function sha256(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class Registry {
  constructor() { this.packages = []; this.entries = []; this.problems = []; }

  add(pkg, mod, id) {
    this.packages.push({ name: pkg.name, version: pkg.version, id, licence: pkg.licence, credits: pkg.credits });
    for (const b of pkg.builds || []) {
      const impl = mod.builders?.[b.object];
      if (!impl) { this.problems.push(`${pkg.name}: no builder for ${b.object}`); continue; }
      this.entries.push({ object: b.object, type: b.type || b.object, from: b.from || 'objects', regionType: b.regionType,
        order: b.order ?? 50, pkg: pkg.name, impl });
    }
  }

  /**
   * The builder for an object type: by its object name or its taxonomy type; failing that, the nearest
   * parent type (dropping the last part of a dotted type, then again). Returns { entry, exact } or null.
   */
  resolve(type) {
    const hit = (t) => this.entries.find((e) => e.from === 'objects' && (e.object === t || e.type === t));
    let t = type;
    for (;;) {
      const e = hit(t);
      if (e) return { entry: e, exact: t === type };
      const i = t.lastIndexOf('.');
      if (i < 0) return null;
      t = t.slice(0, i);
    }
  }
}

/** The catalogue of packages here: { packages: [{ name, id }] }. */
export async function catalogue() {
  const r = await fetch(new URL('packages/index.json', ROOT));
  if (!r.ok) throw new Error(`packages/index.json: HTTP ${r.status}`);
  return r.json();
}

/**
 * Load the packages a world uses ([{ package: name, id }]) into a Registry. Each package.json is
 * checked against its pinned id and each file against its sha256; a mismatch is reported (in
 * registry.problems and the console) but the package still loads, since files change while we work on
 * them (py/packages.py --update re-pins). verify: false skips the file checks.
 */
export async function loadPackages(uses, { verify = true } = {}) {
  const reg = new Registry();
  const loaded = await Promise.all(uses.map(async (u) => {
    const url = new URL(`packages/${u.package}/package.json`, ROOT);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`package ${u.package}: HTTP ${r.status}`);
    const pkg = await r.json();
    if (pkg.format !== 'scenery-package/1') throw new Error(`package ${u.package}: format ${pkg.format}`);
    const id = await sha256(canonical(pkg));
    if (u.id && u.id !== id) reg.problems.push(`${u.package}: id ${id.slice(0, 12)}… is not the pinned ${u.id.slice(0, 12)}…`);
    if (verify) {
      for (const f of pkg.files || []) {
        const fr = await fetch(new URL(f.path, ROOT));
        if (!fr.ok) { reg.problems.push(`${u.package}: ${f.path} missing`); continue; }
        if ((await sha256(await fr.arrayBuffer())) !== f.sha256) reg.problems.push(`${u.package}: ${f.path} changed since it was packaged`);
      }
    }
    const mod = await import(new URL(pkg.entry, ROOT).href);
    return { pkg, mod, id };
  }));
  for (const { pkg, mod, id } of loaded) reg.add(pkg, mod, id);     // (in the order the world lists them)
  if (reg.problems.length) console.warn('packages:', reg.problems.join('; '), '(py/packages.py --update re-packages them)');
  return reg;
}
