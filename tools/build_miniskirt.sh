#!/bin/sh
# Builds the pictures and pieces of the jumper and miniskirt (from the repository's root; Dave, 26 Dec): from her front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder. The garments first: the pictures are
# projected onto the body as they reshape it.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Female_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|Device|$|[0-9:. ]+\|)" || true; }
run py/blender/miniskirt_garments.py -- $A/miniskirt-front.jpeg $G $O
run py/blender/project_outfit.py -- $N $A/miniskirt-front.jpeg $A/miniskirt-back.jpeg $G $O/miniskirt-body.png --outline 0.1,0.72 --side --skin-tone --neckline --round-neck --surcoat 0.165 --cuffs --feet 0.05,0.05,0.05 --gain 0.87 --moves $O/miniskirt-garments.json
