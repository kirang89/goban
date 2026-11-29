#!/bin/sh
# Check that the TLA+ invariants catch planted bugs. For each patch, copy tla/ to a temp dir,
# apply the patch there (the real specs are never touched), run TLC, and check that it reports
# a violation of the expected property. Prints one line per bug; exits 1 if any isn't caught
# as expected. Needs the same jar as check.sh. Pass patch names to run only those bugs.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d "${TMPDIR:-/tmp}/goban-bugs.XXXXXX")
trap 'rm -rf "$tmp"' EXIT INT TERM
failed=0

# check <patch name> <config> <expected property>
check() {
    name=$1 config=$2 expected=$3
    work="$tmp/$name"
    mkdir -p "$work/tla"
    cp "$here"/../*.tla "$here"/../*.cfg "$here"/../check.sh "$work/tla/"
    (cd "$work/tla" && patch -s -p1 < "$here/$name.patch")
    start=$(date +%s)
    TMPDIR="$work" "$work/tla/check.sh" "$config" > "$work/out" 2>&1 || true
    secs=$(( $(date +%s) - start ))
    got=$(sed -n -E 's/^Error: (Invariant|Action property|Temporal property) (.*) is violated.*/\2/p' "$work/out" | head -n 1)
    if [ "$got" = "$expected" ]; then result="caught by $got"
    elif [ -n "$got" ]; then result="caught by wrong property: $got (expected $expected)"; failed=1
    else result="NOT caught (expected $expected)"; failed=1; fi
    printf '%-30s %-12s %4ss  %s\n' "$name" "$config" "$secs" "$result"
    rm -rf "$work"
}

# Run a bug if no names were given on the command line, or if its name was.
run() {
    case " $ONLY " in *" $1 "*) check "$@" ;; *) [ -n "$ONLY" ] || check "$@" ;; esac
}

ONLY="$*"
for name do
    [ -f "$here/$name.patch" ] || { printf "No planted bug named %s\n" "$name" >&2; exit 1; }
done
run rules-some-neighbours       Engine      EveryGroupHasLiberty
run rules-no-suicide            Engine      EveryGroupHasLiberty
run rules-wrong-prisoners       Engine      Balance
run rules-no-ko                 Engine      NoImmediateRecapture
run game-engine-duplicates      Game        EngineIsTree
run game-no-record-continuation Game        IdsNameOneMove
run game-resumed-pass-scores    Game        ScoringFollowsBothPasses
run game-play-anywhere          Game        LiveGamesExtendMainLine
run game-wrong-parent           Game        IdsNameOneMove
run game-result-anywhere        GameResults ResultAtEndOfMainLine
run game-review-extends-live    Game        ReviewKeepsLiveGame

exit "$failed"
