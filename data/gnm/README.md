# Google's GNM Head model, re-encoded

`gnm_head.bin` holds the weights of [GNM Head v3.0](https://github.com/google/GNM) (Google; Ploumpis et al., "GNM Head: A Generative aNthropometric Model of the human head", 2026), under the Apache License 2.0 (`LICENSE` here).

**Changed:** written again in another layout, its bases rounded to 8 bits. The head's shape model is Google's.

`face-correspondence.json` says which of the model's points each of MediaPipe's 478 face points lies on. It is derived from the GNM demo in Google's [XR Blocks](https://github.com/google/xrblocks) (Apache License 2.0). **Changed:** the lips matched again, and written as JSON.

Only the tools that make bald heads read them: `tools/bald-heads.mjs`, `tools/bald-donor.mjs`, `tools/gnm-fit.mjs`. The pages do not.
