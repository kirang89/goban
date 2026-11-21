# Lean reference rules

This folder holds a reference model of Goban's Go rules, written in Lean, with checked proofs about it. Lean is a development tool here, not a browser dependency.

The checks work at three levels:

1. **Specification:** the rules stated as plain definitions (`GobanRef/Spec.lean`).
2. **Reference model:** an executable version of the rules (`GobanRef.lean`). Proofs in `GobanRef.lean` and `GobanRef/Group.lean` connect the model to the specification.
3. **JavaScript:** `src/game.mjs`. Node tests compare it with the reference model after every action (`test/reference.test.mjs`).

Levels 1 and 2 are linked by proof. Levels 2 and 3 are linked only by tests, so the proofs do not show that the JavaScript is correct. They show that the model it is compared against is.

## Files

| File | What it is | What it checks |
|---|---|---|
| `GobanRef.lean` | The reference model and its basic theorems | That moves are applied consistently (see below) |
| `GobanRef/Spec.lean` | Declarative definitions of the rules | Nothing by itself; it is what the proofs compare against |
| `GobanRef/Group.lean` | Proofs that the model's group search matches the specification | Group search, liberty test, and the rules for accepted moves |
| `Test/Acceptance.lean` | Small worked examples, checked by evaluation | A pass, an out-of-bounds move, and a capture give the expected results |
| `Main.lean` | Command-line entry point used by the Node comparison tests | Nothing; it runs the model on JSON input |
| `lakefile.toml`, `lean-toolchain` | Build settings and the pinned Lean version (4.19.0) | Warnings are errors, so an unfinished proof (`sorry`) fails the build |

### `GobanRef.lean`: the reference model

The model has a board (a row-major array of points), whose turn it is, capture counts, the last move, the move number, and the previous board for ko. `apply` takes a board and an action, either a placement or a pass. It returns either the new board or a rejection with a reason: `outOfBounds`, `occupied`, `suicide` or `ko`.

The rules it implements:

- **Captures:** a placement first removes adjacent opponent groups left without liberties, then checks its own group.
- **Suicide:** a move whose own group has no liberties after captures is rejected.
- **Ko:** simple ko. A move may not recreate the board from before the previous move, and passing clears ko. Superko is not enforced.
- **Two passes:** they don't end the game, and the model does no scoring.

Theorems in this file:

| Theorem | Guarantee |
|---|---|
| `pass_progresses` | A pass changes only the turn, last move and move number, and clears ko. Stones and captures are unchanged. |
| `rejected_preserves` | A rejected move leaves the board exactly as it was |
| `accepted_progresses` | Every accepted action switches the player and adds one to the move number |
| `accepted_play_is_legal` | An accepted placement passed each of the model's own checks. This only restates the code; `accepted_play_spec` below gives the independent version. |

### `GobanRef/Spec.lean`: the rules as definitions

These definitions don't use the model's search code. They share only the board layout: point `(x, y)` is stored at `y * size + x`.

| Definition | Meaning |
|---|---|
| `InBounds size p` | `p` is on a `size` × `size` board |
| `Adjacent size p q` | `p` and `q` are on the board and share an edge |
| `stoneAt size cells p` | What occupies `p`, if anything |
| `Connected size cells p q` | `q` can be reached from `p` through adjacent points that hold the same thing as `p`. For a stone, these points are its group. |
| `HasLiberty size cells p` | Some point of `p`'s group is next to an empty point |

### `GobanRef/Group.lean`: the model matches the specification

| Theorem | Guarantee |
|---|---|
| `mem_group_iff` | `group` returns exactly the points connected to a stone, and nothing for an empty point. This includes proof that the search's step limit, `1 + 4 × size²`, is always enough. |
| `group_nodup` | `group` lists each point once |
| `hasLiberty_group_iff` | On a stone's group, `hasLiberty` is exactly `HasLiberty` |
| `accepted_play_spec` | An accepted placement was on the board and on an empty point, and its group has a liberty by the specification's definition |

The rest of the file is supporting lemmas:

- `mem_neighbours`: the `neighbours` function returns exactly the adjacent points.
- A counting argument for the step limit.
- `Inv` and `go_spec`: the invariant of the search loop, and proof that each step preserves it.

When these proofs were added, four bugs were planted in the model, one at a time, to check that the proofs catch them:

- a step limit that was too small;
- a missing neighbour direction;
- a search that never recorded points it found;
- a reversed liberty test.

The theorems in `GobanRef.lean` still built with each bug; the proofs in `Group.lean` failed for all four.

### `Test/Acceptance.lean`: worked examples

Three examples, each checked by running the model:

- a pass on an empty board;
- a move off the board, which is rejected and leaves the board unchanged;
- a capture on a 3 × 3 board, which gives Black one capture.

## Not yet proved

- Captures remove exactly the opponent groups left with no liberties, and never your own stones.
- No group without liberties is ever left on the board after a move.
- Stones and capture counts balance: stones after a move are stones before, plus one, minus those captured.
- Ko and suicide match an independent definition, not just the model's own checks.
- Board sizes are limited to what the JavaScript accepts. The model accepts any size, including 0.
- SGF features the JavaScript supports: setup stones (`AB`, `AW`, `AE`), moves with an explicit colour, setting the player to move (`PL`), and branching game trees.

## Comparison with the JavaScript

`test/reference.test.mjs` runs the model through `Main.lean` and compares it with `src/game.mjs` after every action:

- two fixed sequences covering captures, suicide, illegal moves, ko and passes;
- three seeded random games of 240 moves on each of 9×9, 13×13 and 19×19.

`Main.lean` reads one line of JSON on stdin, for example:

```json
{"size":9,"moves":[{"x":1,"y":0},{"x":0,"y":0},{"x":0,"y":1},null]}
```

`null` is a pass. It prints a JSON array with the state after each action, plus an `error` reason for each rejection. To run it by hand from this folder:

```sh
echo '{"size":9,"moves":[{"x":4,"y":4},null]}' | lake env lean --run Main.lean
```

## Running the checks

Install Lean through [Elan](https://github.com/leanprover/elan). This folder's `lean-toolchain` selects 4.19.0 automatically. From the repository root:

```sh
just lean    # build the model and proofs, and check the acceptance examples
just test    # the above, then the Node tests, including the comparison with Lean
just check   # the above, plus the TypeScript typecheck (what CI runs)
```

To check that a theorem uses only Lean's standard axioms (`propext`, `Classical.choice`, `Quot.sound`) and no `sorry`:

```sh
cd verify
printf 'import GobanRef.Group\n#print axioms GobanRef.Group.mem_group_iff\n' > /tmp/axioms.lean
lake env lean /tmp/axioms.lean
```

## Adding proofs

- Put new definitions of rules in `GobanRef/Spec.lean`, written without the model's code.
- Put proofs that the model matches them in a new file under `GobanRef/`.
- The `GobanRef.*` glob in `lakefile.toml` builds every file under `GobanRef/`, so `just lean` checks new files without further setup.
- To check a new proof catches bugs, plant a bug in `GobanRef.lean` and confirm the build fails.
