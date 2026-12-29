#!/bin/sh
# Every test (from anywhere; about two minutes): one line for each that fails, with where its output is, and a count.   sh tools/run-tests.sh [how many at once: 4] [only those whose name has this in it]
cd "$(dirname "$0")/.." || exit 1
T=$(mktemp -d); export T
find . \( -name external -o -name node_modules -o -name .git -o -name .claude -o -name public -o -name previews \) -prune -o \( -name '*.test.mjs' -o -path './py/test_*.py' \) -print | grep -- "${2:-.}" | sort > "$T/list"
xargs -P "${1:-4}" -I{} sh -c 'o="$T/$(basename "$1").log"; case "$1" in *.py) python3 -B "$1";; *) node "$1";; esac >"$o" 2>&1 && echo ok >>"$T/ok" || echo "FAILED $1   ($o)"' _ {} < "$T/list"
n=$(wc -l < "$T/list" | tr -d ' '); k=$(cat "$T/ok" 2>/dev/null | wc -l | tr -d ' '); echo "$k of $n test files pass"; [ "$k" = "$n" ]
