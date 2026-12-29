#!/bin/sh
# Builds all of the flute player's pictures and pieces (from the repository's root; Dave, 27 Dec): from her front, back and side pictures in
# scenes/castle/source/avatars, drawn over the guides in its guides folder. The garments first: the pictures are projected onto the body as they
# reshape it (her bun and bust).
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Female_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -vE "^(Blender|Read|Info|FBX|Device|$|[0-9:. ]+\|)" || true; }
# (length, colour, flare and ease as js/avatar.js OUTFITS.flutist.skirt)
run py/blender/skirt_texture.py -- $N $A/flutist-front.jpeg $A/flutist-back.jpeg $G $O/flutist-skirt.png 1.02 0.1 0.012 0.011 0.058 0.02 --true-x --profile --flare-side 0.112 --hang 0.034 --hue 0.1 --gain 1.02 --side-hand 290,456,402,1095 &
run py/blender/flutist_garments.py -- $A/flutist-front.jpeg $G $O
run py/blender/project_outfit.py -- $N $A/flutist-front.jpeg $A/flutist-back.jpeg $G $O/flutist-body.png --side --skin-tone --neckline --cuffs --hair-colour 0.27,0.19,0.135 --feet 0.3,0.17,0.1 --gain 1.02 --moves $O/flutist-garments.json &
wait
[ -n "$NO_TEMPLATE" ] || python3 py/cloth_template.py flutist
# --- her sister, the harpist: the same shapes in a blue-green gown, her hair lighter (Dave, 27 Dec)
[ -n "$NO_TEMPLATE" ] || {
  python3 py/recolour_outfit.py flutist harpist '#36585a' 0.27,0.19,0.135 0.43,0.32,0.215
  T=$(mktemp -d); run py/blender/project_outfit.py -- $N $A/flutist-front.jpeg $A/flutist-back.jpeg $G $T/harpist-body.png --side --skin-tone --neckline --cuffs --hair-colour 0.43,0.32,0.215 --feet 0.3,0.17,0.1 --gain 1.02 --moves $O/flutist-garments.json
  mv $T/harpist-head.png $O/harpist-head.png
}
