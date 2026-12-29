#!/bin/sh
# Builds all of the rider's pictures and pieces (from the repository's root; Dave, 23 Dec): from his front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Male_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|$|[0-9:. ]+\|)" || true; }
run py/blender/project_outfit.py -- $N $A/rider-front.jpeg $A/rider-back.jpeg $G $O/rider-body.png --outline 0.1,1.0 --side --skin-tone --bare-neck --neck-skin 1.45 --beard 0.15,0.112,0.09 --hair 0.56 --cuffs --feet 0.26,0.15,0.1 --gain 0.9 &
run py/blender/rider_garments.py -- $A/rider-front.jpeg $G $O &
# (length, colour, flare and ease as js/avatar.js OUTFITS.rider.skirt)
run py/blender/skirt_texture.py -- $N $A/rider-front.jpeg $A/rider-back.jpeg $G $O/rider-skirt.png 0.33 0.012 0.018 0.045 0.24 0.008 --true-x --profile --tunic 8 --gain 0.9 &
wait
