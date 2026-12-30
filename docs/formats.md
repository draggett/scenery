# The binary files: figures and movements

Little-endian throughout. `js/avatar.js` and `js/splat-format.js` read them in the page; `py/figures/anim_io.py` and `py/figures/retarget_bodies.py` in Python; `py/figures/body_export.py` writes both from Rocketbox's FBX files, in Blender. A reader checks the first four letters and the version, and refuses anything else.

- **Matrices**: 16 `f32`, column by column. **Turns**: quaternions (x, y, z, w).
- **A bone's own transform**: scale, then turn, then move, from its parent.
- **Names**: for each a `u16` length and UTF-8 bytes; the whole list filled up with zeros to a multiple of 4.
- **`snorm16`**: −1 to 1 as an `i16`, times 32767. **`unorm8`**: 0 to 1 as a `u8`, times 255.

## A figure: `.mesh.bin`

| | type | |
| --- | --- | --- |
| letters, version | `char[4]`, `u32` | `MESH`, 1 |
| V, I, B, M | `u32` × 4 | vertices, indices, bones, materials |
| modelMat | `f32[16]` | from the file's own space (Blender's: z up, metres) to the display's: y up, feet on y = 0 |
| bones | B × 172 bytes | below |
| bone names | names | |
| materials | M × 3 `u32` | first index, how many, flags: 1 head, 2 cut out by its alpha (hair cards, lashes) |
| material names, pictures | two lists of names | the pictures' paths from the file's own folder; empty: none |
| positions | `f32[V×3]` | |
| normals | `u32[V]` | octahedral, two `snorm16`, as WGSL's `unpack2x16snorm` |
| texture places | `f32[V×2]` | v goes down, as a picture's rows |
| bones, weights | `u32[V]` each | four `u8` numbers; four `unorm8` that add up to 255 |
| indices | `u32[I]` | triangles, material by material |

A bone, 172 bytes: `i32` parent (−1: none); at rest, its place `f32[3]`, turn `f32[4]` and scale `f32[3]`; the inverse of its matrix in the file's space, `f32[16]`; for a bone without a parent, the matrix of what it hangs from, `f32[16]`.

**Drawn:** `S = modelMat · world · inverse` for each bone, and each vertex moved by its four bones' `S`, by their weights.

## A movement: `.anim.bin`

| | type | |
| --- | --- | --- |
| letters, version | `char[4]`, `u32` | `ANIM`, 1 |
| B, F | `u32` × 2 | bone names, frames (at least 2) |
| duration | `f32` | seconds, from the first frame to the last |
| nRot, nPos, nScl | `u32` × 3 | how many bones turn, move, change size |
| bone names | names | |
| which bones | `u16` × (nRot + nPos + nScl) | then zeros to a multiple of 4 |
| turns | `i16[F × nRot × 4]` | `snorm16`; frame by frame; then zeros to a multiple of 4 |
| places | `f32[F × nPos × 3]` | |
| sizes | `f32[F × nScl × 3]` | |

- **Bones are found by name.** A name the figure lacks is passed over, so one clip plays on every figure with the same names.
- **Only what differs from the figure at rest is kept.** The rest stays as the figure has it.
- Between two frames, turns are blended straight and made a unit again: signs are kept steady from frame to frame.

## Out to other tools: glTF

`wardrobe-trial.html` has **Save as glTF (.glb)**: the figure as it is dressed, with its hat, skin tone and hair colour, and one movement, all those on the page's list, or none. Blender opens it with File > Import > glTF 2.0; each movement is an action. The code is `js/gltf-export.js`: `writeGlb` works from plain data, in Node too.

It is plain glTF 2.0, without extensions, in metres, y up, the feet on y = 0. What differs from the figure in our pages:

- **The skirt isn't simulated.** It is hung once, and then follows the skin nearest it. Put a cloth simulation on it in Blender for more.
- **Strands of hair are left out**; hair made of cards is there.
- Under a gown to the floor, the legs aren't there either.
- Credits and licences are in the file (`asset.copyright`, `asset.extras`; a movement's in its own `extras`). A movement whose licence isn't known to allow it is left out, and the page says so.
- With your own face on it, the file holds your likeness.

The other way, from glTF into the project, isn't made yet: clothes, faces, hair and seats all count on Rocketbox's skeleton.

## The 22 joints in between

Recordings from different makers go to one plain skeleton first (`py/figures/retarget.py`, `CANONICAL`), then to the figures': hips, three of the spine, neck, head; on each side shoulder, upper arm, forearm, hand, thigh, calf, foot, toe. It stands in a T, faces +z, 0.95 m at the hips. Its clips are `.anim.bin` too, with those names.
