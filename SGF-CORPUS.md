# SGF compatibility checks

The fixtures below are free to download from their original sources. They are not bundled with Goban; the review dropdown uses small original fixtures instead.

| Source | Result |
| --- | --- |
| [British Go Association: AlphaGo–Lee Sedol](https://www.britgo.org/alphago-leesedol), games 1–5 | Opened all five. The imported positions and capture counts matched the Lean reference after all 1,034 moves. |
| [Sabaki SGF fixtures](https://github.com/SabakiHQ/sgf/tree/master/tests/sgf) | Opened `complex` (287 nodes, 26 branch points), `japanese` (Shift_JIS with Japanese comments), `utf16le`, and `utf8bom`. |
| [Kogo’s Joseki Dictionary mirror](https://github.com/akitaonrails/frank_go/tree/main/data/joseki) | The full document opens and saves byte for byte. Strict replay rejects node 48,950 as suicide. Viewing that record would require a separate permissive replay mode. |

The corpus exposed two compatibility gaps: legal empty nodes and non-UTF-8 file decoding. The local tests also cover compressed markup ranges. Keep the dependency-free regression tests in `test/sgf.test.mjs`; the external corpus is an optional check.

## Reproduce

Build the Lean reference first: `(cd verify && lake build GobanRef)`. Then run from the repo root:

```sh
mkdir -p tmp/public-sgf
for n in 1 2 3 4 5; do
  curl -fsSL "https://www.britgo.org/files/2016/deepmind/alphago-leesedol$n.sgf" -o "tmp/public-sgf/lee-$n.sgf"
done
for name in complex japanese utf16le utf8bom; do
  curl -fsSL "https://raw.githubusercontent.com/SabakiHQ/sgf/master/tests/sgf/$name.sgf" -o "tmp/public-sgf/sabaki-$name.sgf"
done
curl -fsSL https://raw.githubusercontent.com/akitaonrails/frank_go/main/data/joseki/kogos-joseki-dictionary.sgf -o tmp/public-sgf/kogo.sgf
node test/sgf-corpus.mjs tmp/public-sgf
```

The downloaded files can also be opened with **Open SGF** in the review demo. The corpus check compares the untouched output bytes and reparsed trees for all ten files. For the browser save and reopen check, run `test/sgf-roundtrip-browser.js` using the [README browser commands](README.md#checks). Lean checks replayed positions, not SGF syntax, markup, or encodings.
