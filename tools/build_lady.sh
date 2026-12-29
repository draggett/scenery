#!/bin/sh
# Builds all of the lady's pictures and pieces, in the order they depend on each other (from the repository's root).
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; O=$PWD/data/outfits; N=Sports_Female_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -E "Error|Traceback|line |painted|texels|garments|moved|shaped|skirt texture" || true; }
# (the pieces first: the pictures are projected on the body as they reshape it)
run py/blender/lady_garments.py -- $A/lady-front.jpeg $A/lady-back.jpeg $A/guides $O
run py/blender/project_outfit.py -- $N $A/lady-front.jpeg $A/lady-back.jpeg $A/guides $O/lady-body.png --under-veil --moves $O/lady-garments.json
run py/blender/paint_shoes.py -- $N $O/lady-body.png 0.33 0.22 0.16
python3 py/blender/paint_hair.py data/bodies/sports_female_01_1.jpg $O/lady-head.png 94 72 53
# (length, colour, flare and ease as js/avatar.js OUTFITS.lady.skirt)
run py/blender/skirt_texture.py -- $N $A/lady-front.jpeg $A/lady-back.jpeg $A/guides $O/lady-skirt.png 1.08 0.016 0.037 0.1 0.21 0.005 --true-x --sides
