#!/bin/sh
# Write <count> fresh random runs of a TLA+ model and replay them through the code.
# Usage: replay.sh <Engine|Game> <count>. The runs go to tla/traces/out/<model>/, replacing any
# from before, so a disagreement can be looked at afterwards. SEED=<n> repeats a set; without it,
# a seed is picked and printed.
set -eu
[ "$#" -eq 2 ] || { printf 'Usage: %s <Engine|Game> <count>\n' "$0" >&2; exit 1; }
model=$1 count=$2
here=$(cd "$(dirname "$0")" && pwd)
out="$here/traces/out/$model"
SEED=${SEED:-$(od -An -N2 -tu2 /dev/urandom | tr -d ' ')}
export SEED
printf 'Replaying %s runs of %s (SEED=%s)\n' "$count" "$model" "$SEED"
rm -rf "$out"
"$here/traces.sh" "$model" "$count" "$out"
node "$here/replay.mjs" "$out"
