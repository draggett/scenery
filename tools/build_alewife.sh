#!/bin/sh
# Builds all of the alewife's pictures and pieces (from the repository's root; Dave, 23 Dec): from her front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder. The garments first: the
# pictures are projected onto the body as they reshape it (her bun and bust).
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Female_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|Device|$|[0-9:. ]+\|)" || true; }
# (length, colour, flare and ease, and the apron's TO and SHARE, as js/avatar.js OUTFITS.alewife.skirt)
run py/blender/skirt_texture.py -- $N $A/alewife-front.jpeg $A/alewife-back.jpeg $G $O/alewife-skirt.png 1.008 0.11 0.115 0.04 0.062 0.03 --true-x --profile --flare-side 0.1 --apron 0.714,0.7,466,918 --hang 0.048 --gain 0.9 &
run py/blender/alewife_garments.py -- $A/alewife-front.jpeg $G $O
run py/blender/project_outfit.py -- $N $A/alewife-front.jpeg $A/alewife-back.jpeg $G $O/alewife-body.png --side --skin-tone --neckline --cuffs --feet 0.3,0.17,0.1 --gain 0.9 --moves $O/alewife-garments.json &
wait
