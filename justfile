set positional-arguments

default:
    @just --list

# Serve the examples at http://127.0.0.1:8768/examples/.
serve:
    python3 -m http.server 8768 --bind 0.0.0.0

# Run the docs with live reload at http://localhost:5173/goban/docs/ (installs their tools the first time).
docs:
    cd docs && ([ -d node_modules ] || npm ci) && npm run dev

# Build the whole website (landing page, demo, docs, examples) into _site/ and serve it at http://127.0.0.1:8770/.
site:
    SITE_URL=http://127.0.0.1:8770/ scripts/build-site.sh
    python3 scripts/serve-site.py _site 8770

# Check the Lean reference and the types (requires Lean on PATH).
check: typecheck lean

# Run the Node tests, including comparison with the Lean reference (run just lean first).
test:
    node --test test/*.test.mjs

# Lint all the JavaScript and TypeScript with oxlint (run npm install first).
lint:
    npm run lint

# Turn on the pre-commit hook, which runs just lint (npm install does this too).
hooks:
    git config core.hooksPath .githooks

# Check the JavaScript and TypeScript types.
typecheck:
    npx --yes --package typescript@5.9.3 tsc -p tsconfig.json

# Build the Lean reference and check its acceptance fixtures.
lean:
    cd verify && lake build GobanRef && lake env lean -DwarningAsError=true Test/Acceptance.lean

# Model-check the TLA+ specs: Engine, Game, or GameResults. TLA2TOOLS is the jar's path.
tla *configs:
    tla/check.sh "$@"

# Write random runs of a TLA+ model (Engine or Game) as JSON files: just tla-traces Game 10 /tmp/traces
tla-traces model count outdir:
    tla/traces.sh {{model}} {{count}} {{outdir}}

# Replay fresh random runs of a TLA+ model (Engine or Game) through the code: just tla-replay Engine 1000
tla-replay model count:
    tla/replay.sh {{model}} {{count}}

# Check that the TLA+ invariants catch the planted bugs in tla/bugs, or pass patch names.
tla-bugs *bugs:
    tla/bugs/run.sh "$@"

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
