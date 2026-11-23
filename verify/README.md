# Lean reference rules

This folder holds a reference model of Goban's Go rules and of how a finished game is counted, written in Lean, with checked proofs about them. Lean is a development tool here, not a browser dependency.

The checks work at three levels:

1. **Specification:** the rules stated as plain definitions (`GobanRef/Spec.lean`).
2. **Reference model:** an executable version of the rules (`GobanRef.lean`). Proofs in `GobanRef.lean` and `GobanRef/Group.lean` connect the model to the specification.
3. **JavaScript:** `src/engine.mjs` (the rules engine inside the game core) and `src/scoring.mjs`. Node tests compare them with the reference model after every action, and on the final count (`test/reference.test.mjs`).

Levels 1 and 2 are linked by proof. Levels 2 and 3 are linked only by tests, so the proofs do not show that the JavaScript is correct. They show that the model it is compared against is.

## Files

| File | What it is | What it checks |
|---|---|---|
| `GobanRef.lean` | The reference model and its basic theorems | That moves are applied consistently (see below) |
| `GobanRef/Spec.lean` | Declarative definitions of the rules | Nothing by itself; it is what the proofs compare against |
| `GobanRef/Group.lean` | Proofs that the model's group search matches the specification | Group search, liberty test, and the rules for accepted moves |
| `GobanRef/Score.lean` | The reference for counting a finished game, with group statuses (alive, dead, seki), and its theorems | Every point is counted once, area scores cover the board, and komi only moves White's score |
| `GobanRef/Capture.lean` | Proofs about what an accepted placement does to the board | It removes exactly the opponent groups next to the new stone left without liberties, never the mover's stones; stones and capture counts balance; and no group without liberties is left on any board play reaches |
| `GobanRef/Region.lean` | Proofs that empty regions and territory match the specification | The empty-region search returns exactly the specification's region, and a point is territory exactly when its region borders only one colour's living stones and, under territory rules, no seki stone |
| `GobanRef/Rules.lean` | How the area and territory counts of one position relate | The difference between the two margins is exactly stones, prisoners, komi, handicap, and the territory seki takes away |
| `GobanRef/Seki.lean` | Proofs about marking a group seki | Area scores don't change, territory scores never rise, only regions touching the group change, and seki stones are never dead or prisoners |
| `Test/Axioms.lean` | `#print axioms` for every theorem | Nothing by itself; `test/reference.test.mjs` checks each lists only the standard axioms |
| `Test/Acceptance.lean` | Small worked examples, checked by evaluation | A pass, an out-of-bounds move, a capture, and four scored positions give the expected results |
| `Main.lean` | Command-line entry point used by the Node comparison tests | Nothing; it runs the model on JSON input |
| `ScoreMain.lean` | Command-line entry point for scoring comparisons | Nothing; it replays moves and scores the final position |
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
| `EmptyRegion size cells p q` | `p` is empty and `q` can be reached from it through adjacent empty points. With dead stones taken off, this is the region counting gives to one side or to nobody. |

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

### `GobanRef/Score.lean`: counting a finished game

The reference for the counting in `src/game.mjs` (`markGroup`) and `src/scoring.mjs`:
- **Statuses:** the players agree a status for every group, alive, dead or seki (`Settings.status`, by point). A point with no status is alive.
- **Dead stones:** they come off the board first. Each point of the board is listed once, so a dead stone is one prisoner.
- **Empty points:** each belongs to the empty region around it. That region is one side's territory when it borders only that side's stones; otherwise it's neutral (dame).
- **Seki:** under territory rules, an empty region that touches a seki group counts for nobody: its eyes and the liberties it shares. Under area rules seki changes nothing.
- **Territory rules:** count territory, plus captures, plus dead stones taken off.
- **Area rules:** count living stones plus territory. White also gets a point for each handicap stone.

White adds komi under both rulesets. Scores are in half points, so komi such as 6.5 stays exact.

| Theorem | Guarantee |
|---|---|
| `count_total` | Every point of the board is counted exactly once: as a black or white stone, black or white territory, or neutral, whatever counts for nobody |
| `score_count_total` | The same for the count in `score`, whatever the statuses, seki included |
| `area_scores_cover_board` | Under area rules, Black's and White's scores plus the neutral points add up to the whole board plus komi and handicap compensation: nothing is counted twice or missed |
| `komi_moves_white_only` | Komi changes White's score by exactly the komi and leaves Black's alone |

### `GobanRef/Capture.lean`: captures and balance

`placed b p` is the board with the mover's stone on `p`, before captures. `Captured` describes, in the specification's words, the points of opponent groups next to the new stone that it left without liberties.

| Theorem | Guarantee |
|---|---|
| `accepted_captures` | After an accepted move, the captured points held opponent stones and are empty, and every other point is as it was once the stone was placed: the move removes exactly the opponent groups next to it left without liberties |
| `accepted_keeps_mover` | An accepted move never removes the mover's stones |
| `accepted_stone` | After an accepted move, the new stone is on the board |
| `accepted_balance` | Stones after the move are stones before, plus one, minus the number captured (the stones that left the board), and the mover's capture count rises by exactly that number |
| `accepted_all_have_liberties` | If every group had a liberty before an accepted move, every group has one after it |
| `reachable_all_have_liberties` | On every board reached from an empty board by accepted placements and passes, every group has a liberty |

The proof follows the capture loop with an invariant (`Inv`): the board so far is the placed board with some points `R` taken off, `R` is a union of whole opponent groups next to the new stone that have no liberties, and every neighbour looked at that starts such a group is in `R`. Two groups of one colour are never next to each other, so taking one off never changes another's stones or liberties (`connected_same`, `hasLiberty_same`).

The "no group without liberties" theorem needs the board before the move to have none, because the model accepts any board, including set-up ones with a group already out of liberties. `reachable_all_have_liberties` closes that gap for every board play can reach.

### `GobanRef/Region.lean`: empty regions and territory

| Theorem | Guarantee |
|---|---|
| `mem_emptyRegion_iff` | `emptyRegion` returns exactly the specification's `EmptyRegion`, including proof that its step limit is enough |
| `emptyRegion_nodup` | `emptyRegion` lists each point once |
| `territory_iff` | For any rule about which regions count for nobody, a point is a colour's territory exactly when it is empty, its region doesn't count for nobody, and the region borders at least one stone of that colour and none of the other |
| `territory_meaning` | The same for the count in `score`, in the specification's words: with dead stones off the board, a point counts for a colour exactly when its region borders living stones of only that colour (at least one) and, under territory rules, touches no seki stone |

These reuse the group-search proofs rather than copying them: `emptyRegion`'s search is `group`'s search for the empty "colour" (`emptyRegion_go`), so `go_spec` covers both.

### `GobanRef/Seki.lean`: seki in the count

Marking a group seki changes the status of a set of points `g` that aren't dead to seki (`markSeki`).

| Theorem | Guarantee |
|---|---|
| `seki_area_unchanged` | Under area rules, marking a group seki leaves both scores unchanged |
| `seki_territory_never_raises` | Under territory rules, marking a group seki never raises either score |
| `seki_changes_only_touching` | Under either rules, a point's count changes only if it's empty and its region touches the group |
| `seki_stone_counted` | A seki stone is never among the dead points, so it is never a prisoner, and it counts as a living stone |

### `GobanRef/Rules.lean`: area and territory counts relate exactly

For one position and one set of statuses, counted under area rules with komi `ka` and under territory rules with komi `kt` (both in half points). Margins are Black minus White, in half points.

| Theorem | Guarantee |
|---|---|
| `area_minus_territory` | The area margin minus the territory margin is exactly twice the difference in living stones, minus twice the difference in prisoners, minus the difference in komi, minus twice the handicap compensation, plus twice the difference in the territory seki takes away under territory rules |
| `area_minus_territory_no_seki` | With no seki, the last term is zero: the margins differ by exactly the stones, the prisoners, the komi and the handicap |
| `seki_territory_le_area` | The territory seki takes away is never negative, for either side |
| `living_stones_same` | Both counts see the same living stones |

The handoff asked for the relation without the seki term. That's only true without seki: under territory rules, seki takes territory away that area rules keep, so the general theorem carries that term, and the no-seki theorem is the statement as asked.

### `Test/Acceptance.lean`: worked examples

Seven examples, each checked by running the model. The scoring examples use `decide`, so the kernel checks them:

- a pass on an empty board;
- a move off the board, which is rejected and leaves the board unchanged;
- a capture on a 3 × 3 board, which gives Black one capture;
- one black stone in the middle of a 3 × 3 board:
  - under area rules, Black has 9 points and White only komi
  - under territory rules, Black has 8 points
  - marking the stone seki under territory rules leaves nobody any points: its region counts for nobody, and it isn't a prisoner
  - marking it seki under area rules changes nothing
  - marking the stone dead leaves an empty board, nobody's territory, and a prisoner for White

## Not yet proved

- Ko and suicide match an independent definition, not just the model's own checks.
- Board sizes are limited to what the JavaScript accepts. The model accepts any size, including 0.
- SGF features the JavaScript supports: setup stones (`AB`, `AW`, `AE`), moves with an explicit colour, setting the player to move (`PL`), and branching game trees.
- The game core's own rules: play mode as a live game (`not-at-latest-move`), move IDs never being reused, game values never changing, and mode gating. The model has no game tree or values, so `test/game-properties.test.mjs` checks these with long seeded sequences of actions instead.

## Comparison with the JavaScript

`test/reference.test.mjs` runs the model through `Main.lean` and compares it with `src/engine.mjs` after every action:

- two fixed sequences covering captures, suicide, illegal moves, ko and passes;
- three seeded random games of 240 moves on each of 9×9, 13×13 and 19×19.

It also runs `ScoreMain.lean` and compares the final count with the game core: the moves are played with `play` and `pass`, groups are marked with `markGroup`, and the count is the game's `score`. The Lean model gets the statuses of every stone of each marked group. It checks the half-point scores, both sides' territory, and the neutral points, under both rulesets:
- a split board with invaders left alive, marked dead, and marked seki, and a seki wall;
- seki with and without eyes, ko, jigo, two eyes, an empty board, and handicap;
- three seeded games of 200 moves on each size, with ten random statuses each (dead, seki or alive, on random points; empty points are refused and skipped). Earlier, a random dead list with repeats caught the model counting a repeated dead stone twice; statuses by point make that impossible.

It also runs `Test/Axioms.lean` and checks every theorem uses only the standard axioms.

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
