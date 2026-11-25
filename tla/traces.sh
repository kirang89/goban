#!/bin/sh
# Write random runs of the TLA+ models as JSON files, for replaying against the code.
# Usage: traces.sh <Engine|Game> <count> <outdir>   (files are <outdir>/<model>-1.json ...)
# Optional: DEPTH=<steps per run>, SEED=<number> for a repeatable set, BATCH=<runs per JVM: all for Engine, 5 for Game>,
# TLA2TOOLS=<jar>.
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
cd "$here"
# TLC's simulation mode writes each run to its own file (<prefix>_<worker>_<run>) as a TLA+ module
# with one STATE_n per state. The spec keeps each state as a JSON string in `json`, so a state's
# line is `/\ json = "..."`; here only the quotes in the string need unescaping.
# TLC's memory grows with each run on a 9x9 game, so each batch of runs gets a fresh JVM. With SEED,
# batch b uses seed SEED + b, so the same SEED and BATCH give the same files.
case "$model" in Engine) batch=${BATCH:-$count} ;; Game) batch=${BATCH:-5} ;; esac
n=0 b=0
while [ "$n" -lt "$count" ]; do
    k=$((count - n)); [ "$k" -le "$batch" ] || k=$batch
    seed=
    [ -z "${SEED:-}" ] || seed="-seed $((SEED + b))"
    # shellcheck disable=SC2086
    java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 -nowarning -metadir "$work/meta$b" $seed \
        -config "${model}Trace.cfg" -simulate "file=$work/b$b,num=$k" -depth "$depth" "${model}Trace.tla" > "$work/out" 2>&1 ||
        { sed -n '/rror/,$p' "$work/out" | head -30 >&2; exit 1; }
    i=0
    while [ "$i" -lt "$k" ]; do
        run="$work/b${b}_0_$i"
        [ -f "$run" ] || { printf 'TLC wrote no run %s of batch %s; see its output\n' "$i" "$b" >&2; exit 1; }
        i=$((i + 1)) n=$((n + 1))
        file="$outdir/$(printf %s "$model" | tr 'A-Z' 'a-z')-$n.json"
        { printf '{"model":"%s","steps":[\n' "$model"
          sed -n -e 's/^\/\\ json = "\(.*\)"$/\1/p' "$run" | sed -e 's/\\"/"/g' -e '$!s/$/,/'
          printf ']}\n'; } > "$file"
    done
    rm -rf "$work/meta$b" "$work"/b"$b"_*
    b=$((b + 1))
done
