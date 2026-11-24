set positional-arguments

default:
    @just --list

# Serve the examples at http://127.0.0.1:8768/examples/.
serve:
    python3 -m http.server 8768 --bind 0.0.0.0

# Run the same checks as CI (requires Lean on PATH).
check: typecheck test

# Run the Node tests, including comparison with the Lean reference.
test: lean
    node --test test/*.test.mjs

# Check the JavaScript and TypeScript types.
typecheck:
    npx --yes --package typescript@5.9.3 tsc -p tsconfig.json

# Build the Lean reference and check its acceptance fixtures.
lean:
    cd verify && lake build GobanRef && lake env lean -DwarningAsError=true Test/Acceptance.lean

# Model-check the TLA+ specs: Engine, Game, or GameResults. TLA2TOOLS is the jar's path.
tla *configs:
    #!/bin/sh
    set -eu
    jar="${TLA2TOOLS:-$HOME/.cache/tla/tla2tools.jar}"
    [ -f "$jar" ] || { printf 'No tla2tools.jar at %s; see tla/README.md\n' "$jar" >&2; exit 1; }
    [ "$#" -gt 0 ] || set -- Engine Game
    cd tla
    for config do
        case "$config" in Engine) spec=Engine ;; Game|GameResults) spec=Game ;; *) printf 'Unknown config: %s\n' "$config" >&2; exit 1 ;; esac
        printf '\nChecking %s\n' "$config"
        java -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers auto -cleanup -metadir "${TMPDIR:-/tmp}/goban-tlc/$config" -config "$config.cfg" "$spec.tla"
    done

# Open a Chrome session for browser checks.
browser-open:
    playwright-cli -s=goban open --browser=chrome

# Run all browser checks, or pass names such as sgf-comments-browser.
browser-test *checks:
    #!/bin/sh
    set -eu
    if [ "$#" -eq 0 ]; then
        set -- browser modes agent controlled show undo sound scoring background hover keyboard teardown realistic realistic-drift realistic-picking touch examples example-tabs sgf-board phone layout resolution
    fi
    for check do
        case "$check" in
            ''|*[!a-z0-9-]*) printf 'Invalid browser check name: %s\n' "$check" >&2; exit 1 ;;
        esac
        file="test/$check.js"
        if [ ! -f "$file" ]; then
            printf 'No browser check at %s\n' "$file" >&2
            exit 1
        fi
        printf '\nRunning %s\n' "$check"
        script=$(cat "$file")
        output=$(playwright-cli -s=goban run-code "async page => {
    $script
    }") || { printf '%s\n' "$output"; exit 1; }
        printf '%s\n' "$output"
        # Playwright CLI can report a script error without a nonzero exit code.
        if printf '%s\n' "$output" | grep -q '^### Error'; then
            exit 1
        fi
    done

# Close the Chrome session.
browser-close:
    playwright-cli -s=goban close
