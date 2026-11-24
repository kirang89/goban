#!/bin/sh
# Model-check the TLA+ specs: Engine, Game, or GameResults (default: Engine and Game).
# TLA2TOOLS is the jar's path. CI runs this whenever anything under tla/ changes.
set -eu
jar="${TLA2TOOLS:-$HOME/.cache/tla/tla2tools.jar}"
[ -f "$jar" ] || { printf 'No tla2tools.jar at %s; see tla/README.md\n' "$jar" >&2; exit 1; }
[ "$#" -gt 0 ] || set -- Engine Game
cd "$(dirname "$0")"
for config do
    case "$config" in Engine) spec=Engine ;; Game|GameResults) spec=Game ;; *) printf 'Unknown config: %s\n' "$config" >&2; exit 1 ;; esac
    printf '\nChecking %s\n' "$config"
    java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers auto -cleanup -metadir "${TMPDIR:-/tmp}/goban-tlc/$config" -config "$config.cfg" "$spec.tla"
done
