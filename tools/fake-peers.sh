#!/bin/sh
# Fake peers in several processes (one Node process keeps up with ~20 peers' traffic), and the server's
# CPU meanwhile. Against a throwaway py/serve.py only (see tools/fake-peers.mjs).
#   sh tools/fake-peers.sh URL TOTAL PROCS SECS RATE FACE SERVER_PID
URL=$1 TOTAL=$2 PROCS=$3 SECS=${4:-10} RATE=${5:-15} FACE=${6:-1} PID=$7
per=$((TOTAL / PROCS))
out=$(mktemp -d)
( i=0; while [ $i -lt $((SECS + 2)) ]; do sleep 1; ps -o %cpu= -p "$PID"; i=$((i + 1)); done > "$out/cpu" ) &
j=0; while [ $j -lt "$PROCS" ]; do TOTAL=$TOTAL node "$(dirname "$0")/fake-peers.mjs" "$URL" $per "$SECS" "$RATE" "$FACE" > "$out/p$j" & j=$((j + 1)); done
wait
cat "$out"/p*
echo "server cpu%: $(sort -n "$out/cpu" | tail -4 | tr '\n' ' ')"
rm -r "$out"
