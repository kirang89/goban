#!/usr/bin/env bash
# Builds the website into one folder, ready for GitHub Pages:
#
#   index.html, demo.html, ...       the landing page, the demo list and the demos (landing/)
#   docs/                             the guides and API reference (docs/, built with VitePress)
#   examples/                         the example gallery, whose controls the playground demo uses
#   src/                              the library, which the landing page, demo and examples import
#
# Usage: scripts/build-site.sh [output-folder]   (default: _site)
# SITE_URL is the address the site is served from. It defaults to the live site, goban.kirang.in;
# `just site` sets it to the local server.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$root/_site}"
# Resolve a relative output folder now, against where the script was run: the build below runs
# from docs/.
case "$out" in /*) ;; *) out="$PWD/$out" ;; esac
export SITE_URL="${SITE_URL:-https://goban.kirang.in/}"

# npm run build runs TypeDoc first, so the API reference always matches src/index.d.mts.
cd "$root/docs"
[ -d node_modules ] || npm ci
npm run build

rm -rf "$out"
mkdir -p "$out"
cp -R "$root/landing/." "$out/"
cp -R "$root/src" "$out/src"
cp -R "$root/examples" "$out/examples"
rm -rf "$out/examples/tmp"
cp -R "$root/docs/.vitepress/dist" "$out/docs"
cp "$root/.github/readme-boards.jpg" "$out/social.jpg"
# Serve every file as it is: no Jekyll processing on GitHub Pages.
touch "$out/.nojekyll"

echo "Built the site in $out for $SITE_URL"
