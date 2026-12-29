#!/bin/sh
# Builds all of the nun's pictures and pieces (from the repository's root; Dave, 13 Dec): her front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder. The garments first: the
# pictures are projected onto the body as they reshape it (her bun, bust and waist).
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Female_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -E "Error|Traceback|line |wrote|garments|veil|scapular|sleeve|skirt texture|belt|skin tone" || true; }
run py/blender/nun_garments.py -- $A/nun-front.png $A/nun-back.png $G $O
run py/blender/project_outfit.py -- $N $A/nun-front.png $A/nun-back.png $G $O/nun-body.png --side --skin-tone --moves $O/nun-garments.json
# (length, colour, flare and ease as js/avatar.js OUTFITS.nun.skirt)
run py/blender/skirt_texture.py -- $N $A/nun-front.png $A/nun-back.png $G $O/nun-skirt.png 0.96 0.007 0.007 0.007 0.055 0.02 --true-x --profile --flare-side 0.13
# (what the veil covers at her shoulders, black: they rise through it as her arms come down)
python3 -B py/nun_shoulders.py data/bodies/sports_female_01.mesh.bin $O/nun-body.png
