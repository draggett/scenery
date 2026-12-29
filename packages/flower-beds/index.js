// Package "flower-beds" (scenery-package/1): beds planted with crossed plant cards from one atlas
// (js/flowers.js), in drifts, only where the material map still shows soil. The same steps as
// js/site.js buildSite (stage 1 of notes/castle-plan.md); builds the site's regions of type "bed".
import { flowerAtlas, plantBed } from '../../js/flowers.js';
import { outline, Merged, plain } from '../../js/site-kit.js';

export const builders = {
  bed: {
    async build(items, ctx) {
      const flowers = new Merged();
      let plants = 0;
      for (const r of items) {
        if (!r.flowers?.length) continue;
        plants += plantBed(outline(r), r.flowers[0], r.seed ?? 1, ctx.map.sample, flowers);
      }
      ctx.model.plants = (ctx.model.plants || 0) + plants;
      if (!flowers.i.length) return;
      const image = await createImageBitmap(flowerAtlas(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      ctx.primitives.push(flowers.primitive({
        materialData: plain({ image, alphaCutoff: 0.5, doubleSided: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' } }),
        procId: 3, part: 'flowers', group: 'scene'
      }));
    }
  }
};
