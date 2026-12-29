#!/bin/sh
# Builds all of the monk's pictures and pieces (from the repository's root; Dave, 13 Dec): his front, back and side
# pictures in scenes/castle/source/avatars, drawn over the guides in its guides folder.
set -e
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; A=$PWD/scenes/castle/source/avatars; G=$A/guides; O=$PWD/data/outfits; N=Sports_Male_01
run() { "$B" -b --python-exit-code 1 -P "$@" 2>&1 | grep -E "Error|Traceback|line |wrote|garments|hood|scapular|sleeve|skirt texture|skin tone|cowl|hair|clean" || true; }
run py/blender/project_outfit.py -- $N $A/monk-front.jpeg $A/monk-back.jpeg $G $O/monk-body.png --side --tonsure --skin-tone
run py/blender/monk_garments.py -- $A/monk-front.jpeg $O
# (length, colour, flare and ease as js/avatar.js OUTFITS.monk.skirt)
run py/blender/skirt_texture.py -- $N $A/monk-front.jpeg $A/monk-back.jpeg $G $O/monk-skirt.png 0.92 0.009 0.009 0.009 0.045 0.035 --true-x --profile --flare-side 0.08
# (the base figure's own hairline at his temples and over his ears, to skin)
python3 -B py/monk_temples.py $O/monk-head.png
