#!/bin/sh
# Write random runs of the TLA+ models as JSON files, for replaying against the code.
# Usage: traces.sh <Engine|Game> <count> <outdir>   (files are <outdir>/<model>-1.json ...)
# Optional: DEPTH=<steps per run>, SEED=<number> for a repeatable set, TLA2TOOLS=<jar>.
# The shape of the files is in tla/README.md.
set -eu
[ "$#" -eq 3 ] || { printf 'Usage: %s <Engine|Game> <count> <outdir>\n' "$0" >&2; exit 1; }
model=$1 count=$2 outdir=$3
case "$model" in Engine) depth=${DEPTH:-40} ;; Game) depth=${DEPTH:-60} ;; *) printf 'Unknown model: %s\n' "$model" >&2; exit 1 ;; esac
case "$count" in ''|*[!0-9]*|0) printf 'count must be a positive number\n' >&2; exit 1 ;; esac
jar="${TLA2TOOLS:-$HOME/.cache/tla/tla2tools.jar}"
[ -f "$jar" ] || { printf 'No tla2tools.jar at %s; see tla/README.md\n' "$jar" >&2; exit 1; }
mkdir -p "$outdir"
outdir=$(cd "$outdir" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/goban-traces.XXXXXX")
trap 'rm -rf "$work"' EXIT INT TERM
seed=
[ -z "${SEED:-}" ] || seed="-seed $SEED"
cd "$here"
# TLC's simulation mode writes each run to its own file (<prefix>_<worker>_<run>) as a TLA+ module
# with one STATE_n per state. The spec keeps each state as a JSON string in `json`, so a state's
# line is `/\ json = "..."`; here only the quotes in the string need unescaping.
# shellcheck disable=SC2086
java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 -nowarning -metadir "$work/meta" $seed \
    -config "${model}Trace.cfg" -simulate "file=$work/run,num=$count" -depth "$depth" "${model}Trace.tla" > "$work/out" 2>&1 ||
    { sed -n '/rror/,$p' "$work/out" | head -30 >&2; exit 1; }
n=0
while [ "$n" -lt "$count" ]; do
    run="$work/run_0_$n"
    [ -f "$run" ] || { printf 'TLC wrote no run %s; see its output\n' "$n" >&2; exit 1; }
    n=$((n + 1))
    file="$outdir/$(printf %s "$model" | tr 'A-Z' 'a-z')-$n.json"
    { printf '{"model":"%s","steps":[\n' "$model"
      sed -n -e 's/^\/\\ json = "\(.*\)"$/\1/p' "$run" | sed -e 's/\\"/"/g' -e '$!s/$/,/'
      printf ']}\n'; } > "$file"
done
