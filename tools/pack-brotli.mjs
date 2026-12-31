// The pictures ready for the graphics chip packed once more with Brotli, a .br beside each, which py/serve.py sends to browsers that take it (all do, over
// https) and the browser unpacks as it comes (Dave, 31 Dec: "Yes, add it"). Run again when one changes: js/blocks.test.mjs says so.
//     node tools/pack-brotli.mjs
import { brotliCompress, brotliDecompressSync, constants as C } from 'node:zlib';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, existsSync, globSync, unlinkSync } from 'node:fs';
export const packable = (root) => globSync(['data/blocks/**/*.blocks', 'scenes/*/packed/*.astc'], { cwd: root }).filter((f) => !f.startsWith('data/blocks/figures/')).sort().map((f) => root + f);
export const same = (f) => existsSync(f + '.br') && brotliDecompressSync(readFileSync(f + '.br')).equals(readFileSync(f));
if (import.meta.main ?? process.argv[1]?.endsWith('pack-brotli.mjs')) {
  const root = new URL('../', import.meta.url).pathname, all = packable(root), todo = all.filter((f) => !same(f)); let was = 0, now = 0;
  for (const f of globSync(['data/blocks/**/*.br', 'scenes/*/packed/*.br'], { cwd: root }).filter((x) => !x.startsWith('data/blocks/figures/'))) if (!existsSync(root + f.slice(0, -3))) unlinkSync(root + f);   // (what it was made from is gone)
  for (let i = 0; i < todo.length; i += 4) await Promise.all(todo.slice(i, i + 4).map(async (f) => writeFileSync(f + '.br', await promisify(brotliCompress)(readFileSync(f), { params: { [C.BROTLI_PARAM_QUALITY]: 11, [C.BROTLI_PARAM_LGWIN]: 24 } }))));
  for (const f of all) { was += readFileSync(f).length; now += readFileSync(f + '.br').length; }
  console.log(`${todo.length} of ${all.length} packed anew: ${(was / 1048576).toFixed(1)} MB -> ${(now / 1048576).toFixed(1)} MB`);
}
