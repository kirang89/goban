# TLA+ models (spike)

This folder holds TLA+ models of Goban's rules engine and of the game core's state machine. TLC, the TLA+ model checker, tries every reachable state up to a bound and checks properties in each one. It's a development tool, like the [Lean reference](../verify/README.md), and nothing here runs in the browser.

The two approaches do different jobs:

- **Lean** proves the rules and the count for every board size, but has no game tree, modes or values. Its README lists those under "Not yet proved".
- **TLA+** covers that gap: the game values, the shared engine behind them, play and review modes, phases, and results. TLC only checks small bounds (a 2×2 board, a few moves), so it finds counterexamples but proves nothing in general.

## Files

| File | What it is |
|---|---|
| `GoRules.tla` | The rules from `src/engine.mjs` as plain definitions: groups, liberties, captures, and why a placement is refused (occupied, suicide, ko, checked in that order) |
| `Engine.tla`, `Engine.cfg` | One line of play from an empty board, by placements and passes, on 3×3 with up to seven stones placed: 443,617 distinct states, about a minute on 10 cores |
| `Game.tla`, `Game.cfg` | The game core from `src/game.mjs`: immutable values held by callers, over one shared engine |
| `GameResults.cfg` | The result properties alone, deeper than `Game.cfg`: one caller, five engine nodes (see [Findings](#findings)) |
| `bugs/` | The planted bugs below as patches, and `run.sh`, which checks that each is caught |
| `check.sh` | Runs TLC on the given configs; `just tla` and CI both call it |

## `Engine.tla`: the rules

| Invariant | Meaning | In Lean? |
|---|---|---|
| `EveryGroupHasLiberty` | No board reached by play has a group without liberties | `reachable_all_have_liberties` |
| `Balance` | Each colour's stones on the board are the stones it placed minus the ones captured | `accepted_balance`, summed over a game |
| `KoIsSingleRecapture` | A move refused for ko would always capture exactly one stone | No |
| `NoImmediateRecapture` | A placement never recreates the board from before the previous move unless that move was a pass. This is simple ko, stated with a ghost history instead of the engine's ko board. | No; the Lean README lists ko as not yet proved against an independent definition |

To check the invariants catch bugs, four bugs were planted in the spec, one at a time:

| Planted bug | Caught by |
|---|---|
| Captures look at only some neighbours | `EveryGroupHasLiberty` |
| No suicide check | `EveryGroupHasLiberty` |
| Captures credited to the wrong side | `Balance` |
| Ko never set | `NoImmediateRecapture` |

The ko bug was what showed `NoImmediateRecapture` was needed. Before it was added, all the invariants still held with ko turned off, because `KoIsSingleRecapture` holds trivially when nothing is ever refused for ko.

## `Game.tla`: the game core

A game is an immutable value, and callers keep whichever values they like. Every value derived from one new game shares one engine, which only grows. A value maps each node of its own record onto an engine node, and a move's ID is that engine node. So two values that went different ways can both add moves, and the IDs must still never clash. That's hard to cover with example tests and is what this model is for.

The model has two callers (`Holders`), each holding a value. `Fork(h, g)` is caller `g` picking up `h`'s value, which is how "keep an earlier value and go on from it" happens.

- **Modelled:** `play`, `pass`, `resign`, `goToMove` (which covers `nextMove` and `previousMove`), `acceptScore`, `resumePlay` and `setMode`. `Phase` is `phaseOf` line for line.
- **Left out:** marks, comments and `markGroup`, which don't change the tree or the phase. Also SGF files (setup stones, `PL`, a file's `RE`), and the serial that keeps IDs from different new games apart.

| Check | Meaning |
|---|---|
| `IdsNameOneMove` | In each value, each record node has its own engine node, and the record's tree is the engine's tree. So an ID names one move, with one parent. |
| `SharedIdsAgree` | Two values that share an ID agree on its parent's ID, however they got there |
| `NoDuplicateContinuations` | `play` and `pass` never copy a continuation: a move's continuations are different moves |
| `EngineIsTree` | Each engine node follows an earlier one, by the player to move there, and a node's continuations are different moves |
| `EnginePositionsLegal` | No position in the tree has a group without liberties |
| `ScoringFollowsBothPasses` | Scoring follows a pass by each player, neither of them declined with `resumePlay` |
| `EngineOnlyGrows` (step) | An ID, once given, always names the same engine node |
| `ValuesKeepMoves` (step) | Every function returns a value whose record extends the one it was given, so every ID a caller holds stays valid in later values |
| `LiveGamesExtendMainLine` (step) | In play mode the record changes only by a move added after the latest move of the main line, which then becomes the latest move |
| `ResultAtEndOfMainLine` | A game's result is at the latest move of its main line, where opening a file puts it too |
| `LiveGameStopsAtResult` | In play mode, at the latest move of a game with a result, the game is over |

`Game.cfg` uses a 2×2 board, two callers and up to four engine nodes, which is enough for two passes, scoring, and resuming or accepting. TLC checks about 3 million distinct states in 2 minutes on 10 cores (13.4 million before the fix, when a result could be recorded at any move). The two callers are interchangeable (`CallerSymmetry`), so TLC skips mirror-image states. Before the fix, a run with five engine nodes and no symmetry reached 95 million states without finishing in 35 minutes.

The same planted-bug check as for the rules:

| Planted bug | Caught by |
|---|---|
| The engine adds a node even when it has that continuation | `EngineIsTree` |
| `play` and `pass` don't look for the record's continuation | `IdsNameOneMove`: two record nodes get one ID |
| `phaseOf` forgets that a resumed pass doesn't start scoring | `ScoringFollowsBothPasses` |
| Play mode doesn't check for the latest move | `LiveGamesExtendMainLine` |
| A new move is attached to the wrong parent in the record | `IdsNameOneMove` |

## Planted bugs

`bugs/` holds each planted bug above as a patch, plus one more for the result properties: `resign` and `acceptScore` without the `AtLatest` check, which `ResultAtEndOfMainLine` catches (checked with `GameResults.cfg`). `just tla-bugs` runs `tla/bugs/run.sh`, which applies each patch to a copy of `tla/`, runs TLC, and checks that it reports the expected property. It prints one line per bug and exits nonzero if any isn't caught by that property. Pass patch names to run only those. It uses the same configs and bounds as `just tla`, and takes about 15 seconds in all, because TLC stops at the first violation.

## Findings

### Fixed: a live game could go on past its result

TLC broke `LiveGameStopsAtResult` in six steps on a 2×2 board, and the same steps worked in `src/game.mjs`:

```js
let game = newGame({ size: 9, mode: 'review' });
game = play(game, { x: 0, y: 0 }).game;   // Black plays
game = previousMove(game).game;           // back to the start
game = resign(game).game;                 // Black resigned at the start: phase 'over', W+R
game = setMode(game, 'play').game;
game = nextMove(game).game;               // the latest move: phase 'playing', score null
play(game, { x: 1, y: 1 });               // ok: White played on in a live game
// saveSgf: (;FF[4]GM[1]CA[UTF-8]SZ[9]KM[6.5]RU[Japanese]RE[W+R];B[aa];W[bb])
```

The cause was that `phaseOf` treats only the move where the game ended as over, while review mode let a game end at any move. Opening the saved file then put the result at its last move, so the result moved.

The fix: `resign` and `acceptScore` refuse with `not-at-latest-move` anywhere but the latest move of the main line, in either mode. That matches SGF, where the result (`RE`) is game information, not a property of one move. It also matches where `openSgf` puts a file's result. A variation in review mode can no longer end the game. `Game.tla` has the same rule (`AtLatest`), and TLC checks `ResultAtEndOfMainLine` and `LiveGameStopsAtResult` in both `Game.cfg` and `GameResults.cfg`.

## Running

TLC needs Java 11 or later and `tla2tools.jar`. The recipe looks for the jar at `~/.cache/tla/tla2tools.jar`, or at `$TLA2TOOLS`:

```sh
mkdir -p ~/.cache/tla
curl -sSfL -o ~/.cache/tla/tla2tools.jar https://github.com/tlaplus/tlaplus/releases/latest/download/tla2tools.jar
just tla                 # Engine and Game
just tla GameResults     # the result properties, deeper
```

CI runs all three configs and the planted bugs, with TLC 1.7.4 pinned by checksum, when anything under `tla/` or the workflow (`.github/workflows/tla.yml`) changes. `just tla` runs `tla/check.sh`, so the specs, the configs and the script that runs them are all under `tla/`, and changes elsewhere can't affect the result.

`releases/latest` is TLC 1.7.4, which doesn't support `ALIAS` (a readable view of each state in a trace) or `-dumpTrace`. Those are in the 1.8.0 pre-release. `Game.tla` defines `Alias` ready for it: it shows each caller's mode, phase, the moves to the move being viewed, the main line, and the result.

The [TLA+ extension for VS Code](https://marketplace.visualstudio.com/items?itemName=tlaplus.vscode-ide) runs the same specs and configs, and adds a trace viewer and a debugger.

## Next steps

- **Conformance:** replay TLC's traces (`-simulate`, or `-dumpTrace` in 1.8.0) against `src/game.mjs`, comparing phase, mode, the move being viewed and the IDs after every step. That would link the model to the code the way `test/reference.test.mjs` links the Lean model.
- **SGF:** model a file's `RE` and setup stones, and `PL`, which breaks the alternation `ScoringFollowsBothPasses` assumes.
- **Scoring statuses:** add `markGroup` as a per-node flag to check that statuses stay with the move they were marked at.
