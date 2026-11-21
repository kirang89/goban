# Lean reference rules

This project pins Lean 4.19.0. With Lean available through Elan, run from the repo root:

```sh
(cd verify && lake build GobanRef && lake env lean Test/Acceptance.lean)
node --test test/game.test.mjs test/reference.test.mjs
```

The reference accepts one line of JSON on stdin: for example, `{"size":9,"moves":[{"x":1,"y":0},{"x":0,"y":0},{"x":0,"y":1},null]}`. Run it from this directory with `lake env lean --run Main.lean`. It emits a JSON array with the snapshot after each action and an error reason for each rejection.

The checked proofs establish that passing preserves stones and captures and clears ko, that rejections preserve the input state, and that accepted actions switch turns and increment the move number. Accepted placements must be in bounds, on an empty point, have a liberty according to the model’s group search, and not repeat the ko comparison board.

`GobanRef/Spec.lean` states the rules declaratively: points on the board, adjacency, `Connected` (the points reachable from a stone through same-coloured neighbours) and `HasLiberty`. It shares only the board representation with the model, not its search code. `GobanRef/Group.lean` proves that the executable search agrees with it:

- `mem_group_iff`: `group` returns exactly the points `Connected` to a stone, and nothing for an empty point. This includes proving that its fuel, `1 + 4 * size²`, always suffices.
- `group_nodup`: `group` lists each point once.
- `hasLiberty_group_iff`: `hasLiberty` on a group is exactly `HasLiberty`.
- `accepted_play_spec`: an accepted placement was on the board and empty, and its group has a liberty in the declarative sense.

There is no proof yet that captures remove exactly the right stones, or that ko matches an independent specification. The comparison tests check the JavaScript implementation against Lean after every action in fixed examples and seeded games. This is not a proof of JavaScript equivalence. Lean is a development tool, not a browser dependency.
