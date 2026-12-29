#!/bin/sh
# Builds all of the castle guard's pictures and pieces (from the repository's root; Dave, 26 Dec): from his front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Male_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|$|[0-9:. ]+\|)" || true; }
run py/blender/project_outfit.py -- $N $A/guard-front.jpeg $A/guard-back.jpeg $G $O/guard-body.png --outline 0.1,1.0 --side --skin-tone --bare-neck --neck-skin 1.45 --surcoat 0.192 --cuffs --feet 0.3,0.17,0.1 --gain 0.87 &
run py/blender/guard_garments.py -- $A/guard-front.jpeg $G $O &
# (length, colour, flare and ease as js/avatar.js OUTFITS.guard.skirt)
run py/blender/skirt_texture.py -- $N $A/guard-front.jpeg $A/guard-back.jpeg $G $O/guard-skirt.png 0.35 0.1 0.008 0.014 0.23 0.008 --true-x --profile --tunic 13 --linen 733,718,717 --gain 0.87 &
wait
