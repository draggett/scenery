#!/bin/sh
# The hats any figure can wear (py/hats.py): laid flat in Blender, painted from their pictures.   sh tools/build_hats.sh [name...]
cd "$(dirname "$0")/.." && mkdir -p data/hats && T=$(mktemp -d)
for n in ${@:-straw-hat felt-hat kettle-hat flat-cap baseball-cap beanie bobble-hat}; do
  ( "${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}" --background --python py/blender/hat_unwrap.py -- scenes/castle/source/hats/$n.obj $T/$n.npz 2>&1 | grep -E '^hat|Error'
    python3 -B py/hats.py $n $T/$n.npz data/hats ) &
done; wait
