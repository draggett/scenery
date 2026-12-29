#!/bin/sh
# Builds all of the lute player's pictures and pieces (from the repository's root; Dave, 26 Dec): from his front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Male_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|Device|$|[0-9:. ]+\|)" || true; }
run py/blender/project_outfit.py -- $N $A/lutenist-front.jpeg $A/lutenist-back.jpeg $G $O/lutenist-body.png --outline 0.1,1.0 --side --skin-tone --bare-neck --neck-skin 1.45 --beard 0.36,0.3,0.25 --hair 0.8 --cuffs --feet 0.3,0.17,0.1 --gain 0.88 --side-hand 322,560,428,792 &
run py/blender/lutenist_garments.py -- $A/lutenist-front.jpeg $G $O &
# (length, colour, flare and ease as js/avatar.js OUTFITS.lutenist.skirt)
run py/blender/skirt_texture.py -- $N $A/lutenist-front.jpeg $A/lutenist-back.jpeg $G $O/lutenist-skirt.png 0.43 0.2 0.038 0.011 0.24 0.008 --true-x --profile --tunic 12 --side-hand 322,560,428,792 --gain 0.88 &
wait
python3 py/cloth_template.py lutenist
