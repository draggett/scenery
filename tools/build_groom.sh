#!/bin/sh
# Builds all of the groom's pictures and pieces (from the repository's root; Dave, 23 Dec): from his front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Male_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|$|[0-9:. ]+\|)" || true; }
run py/blender/project_outfit.py -- $N $A/groom-front.jpeg $A/groom-back.jpeg $G $O/groom-body.png --outline 0.1,1.0 --side --skin-tone --bare-neck --neck-skin 1.34 --clean-shaven --cuffs --feet 0.3,0.2,0.15 --gain 0.82 --wipe 395,205,470,275 &
run py/blender/groom_garments.py -- $A/groom-front.jpeg $G $O &
# (length, colour, flare and ease as js/avatar.js OUTFITS.groom.skirt)
run py/blender/skirt_texture.py -- $N $A/groom-front.jpeg $A/groom-back.jpeg $G $O/groom-skirt.png 0.36 0.11 0.03 0.015 0.24 0.008 --true-x --profile --tunic 14 --gain 0.82 &
wait
