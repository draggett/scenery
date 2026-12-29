#!/bin/sh
# Builds all of the drummer's pictures and pieces (from the repository's root; Dave, 26 Dec): from his front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Male_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|Device|$|[0-9:. ]+\|)" || true; }
run py/blender/project_outfit.py -- $N $A/drummer-front.jpeg $A/drummer-back.jpeg $G $O/drummer-body.png --parti --outline 0.1,1.0 --side --skin-tone --bare-neck --neck-skin 1.43 --clean-shaven --hair 1.15 --hair-dull 0.4 --cuffs --feet 0.3,0.17,0.1 --gain 0.88 --side-hand 340,508,430,616 &
run py/blender/drummer_garments.py -- $A/drummer-front.jpeg $G $O &
# (length, colour, flare and ease as js/avatar.js OUTFITS.drummer.skirt)
run py/blender/skirt_texture.py -- $N $A/drummer-front.jpeg $A/drummer-back.jpeg $G $O/drummer-skirt.png 0.395 0.06 0.06 0.06 0.24 0.008 --parti --true-x --profile --tunic 10 --side-hand 340,508,430,616 --gain 0.88 &
wait
[ -n "$NO_TEMPLATE" ] || python3 py/cloth_template.py drummer
