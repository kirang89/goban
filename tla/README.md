# TLA+ models

This folder holds TLA+ models of Goban's rules engine and of the game core's state machine. TLC, the TLA+ model checker, tries every reachable state up to a bound and checks properties in each one. It's a development tool, like the [Lean reference](../verify/README.md), and nothing here runs in the browser.

The two approaches do different jobs:

- **Lean** proves the rules and the count for every board size, but has no game tree, modes or values. Its README lists those under "Not yet proved".
- **TLA+** covers that gap: the game values, the shared engine behind them, play and review modes, phases, and results. TLC only checks small bounds (a 2×2 board, a few moves), so it finds counterexamples but proves nothing in general.

Random runs of both models are also replayed through `src/engine.mjs` and `src/game.mjs`, which must agree with the model after every step (see [Replaying traces](#replaying-traces)). That ties the models to the code, the way `test/reference.test.mjs` ties the Lean model to it.

## Files

| File | What it is |
|---|---|
| `GoRules.tla` | The rules from `src/engine.mjs` as plain definitions: groups, liberties, captures, and why a placement is refused (occupied, suicide, ko, checked in that order) |
| `Engine.tla`, `Engine.cfg` | One line of play from an empty board, by placements and passes, on 3×3 with up to seven stones placed: 443,617 distinct states, about a minute on 10 cores |
| `Game.tla`, `Game.cfg` | The game core from `src/game.mjs`: immutable values held by callers, over one shared engine |
| `GameResults.cfg` | The result properties alone, deeper than `Game.cfg`: one caller, five engine nodes (see [Findings](#findings)) |
| `bugs/` | The planted bugs below as patches, and `run.sh`, which checks that each is caught |
| `check.sh` | Runs TLC on the given configs; `just tla` and CI both call it |
| `EngineTrace.tla`, `GameTrace.tla`, `TraceJson.tla`, `traces.sh`, `traces/` | Random runs of the two models as JSON, for replaying against the code (see [Traces](#traces)) |
| `replay.mjs`, `replay.sh` | Replay runs through the code; `replay.sh` writes fresh runs and replays them (see [Replaying traces](#replaying-traces)) |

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

- **Modelled:** `play`, `pass`, `resign`, `goToMove` (which covers `nextMove` and `previousMove`), `acceptScore`, `resumePlay` and `setMode`. `Phase` is `phaseOf` line for line. A value's `live` flag is set when it's made in play mode or switched to it, and never cleared.
- **Left out:** marks, comments and `markGroup`, which don't change the tree or the phase. Also SGF files (setup stones, `PL`, a file's `RE`), and the serial that keeps IDs from different new games apart. Opened files are finished records that stay in review mode (`finished-record`), so they never become live and can't reach play mode's rules.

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
| `ReviewKeepsLiveGame` (step) | In review mode, a live game (one that has been in play mode) keeps its main line's latest move, its result, and the phase at its latest move: moves tried out never become part of the game |
| `ResultAtEndOfMainLine` | A game's result is at the latest move of its main line, where opening a file puts it too |
| `LiveGameStopsAtResult` | In play mode, at the latest move of a game with a result, the game is over |

`Game.cfg` uses a 2×2 board, two callers and up to four engine nodes, which is enough for two passes, scoring, and resuming or accepting. TLC checks about 6.7 million distinct states in a few minutes on 10 cores (13.4 million before the result fix, when a result could be recorded at any move, and 3 million before values had a `live` flag). The two callers are interchangeable (`CallerSymmetry`), so TLC skips mirror-image states. Before the fix, a run with five engine nodes and no symmetry reached 95 million states without finishing in 35 minutes.

The same planted-bug check as for the rules:

| Planted bug | Caught by |
|---|---|
| The engine adds a node even when it has that continuation | `EngineIsTree` |
| `play` and `pass` don't look for the record's continuation | `IdsNameOneMove`: two record nodes get one ID |
| `phaseOf` forgets that a resumed pass doesn't start scoring | `ScoringFollowsBothPasses` |
| Play mode doesn't check for the latest move | `LiveGamesExtendMainLine` |
| A new move is attached to the wrong parent in the record | `IdsNameOneMove` |
| Review can change a live game's latest move (`LiveEnd` never holds) | `ReviewKeepsLiveGame` |

## Planted bugs

`bugs/` holds each planted bug above as a patch, plus one more for the result properties: `resign` and `acceptScore` without the `AtLatest` check, which `ResultAtEndOfMainLine` catches (checked with `GameResults.cfg`). `just tla-bugs` runs `tla/bugs/run.sh`, which applies each patch to a copy of `tla/`, runs TLC, and checks that it reports the expected property. It prints one line per bug and exits nonzero if any isn't caught by that property. Pass patch names to run only those. It uses the same configs and bounds as `just tla`, and takes about 15 seconds in all, because TLC stops at the first violation.

## Traces

Random runs of `Engine` and `Game` as JSON, to replay against `src/engine.mjs` and `src/game.mjs`:

```sh
just tla-traces Game 20 /tmp/traces     # tla/traces.sh <Engine|Game> <count> <outdir>
```

This writes `game-1.json` to `game-20.json`. `DEPTH=<states per run>` (default 40 for `Engine`, 60 for `Game`) and `SEED=<n>` (a repeatable set) are optional. `BATCH=<n>` sets how many runs share one TLC process: TLC's memory grows with each 9×9 game run, so `Game` starts a fresh one every 5 runs. 1,000 `Engine` runs take about 90 seconds; `Game` runs take about three seconds each. `traces/engine-sample.json` and `traces/game-sample.json` are one run of each, kept so that a replay has a known file to start from.

How it works: TLC's `-simulate` mode takes random steps and, with `file=`, writes each run out. `EngineTrace.tla` and `GameTrace.tla` extend `Engine.tla` and `Game.tla` and call their actions as they are, so the runs are of the models that are checked. They add two ghost variables: `step`, the action and its arguments, and `json`, the step and the state it reached as one line of JSON. TLC 1.7.4 has no JSON output of its own, so `TraceJson.tla` builds the text; `traces.sh` picks the `json` lines out of the files TLC writes. The two traces specs aren't model-checked, so `just tla` and its state counts are unchanged. They use their own bounds. `EngineTrace.cfg` is a 3×3 board, the smallest where ko can happen; `src/engine.mjs` has `createTestEngine` for replaying it, an internal way to make a board of any size. `GameTrace.cfg` is 9×9, the smallest size `src/game.mjs` accepts, with up to 12 engine nodes. TLC picks uniformly among the next states, so on 9×9 plays would outnumber every other action about 80 to 1 and runs would hardly ever pass or score; `GameTrace.tla` keeps plays to the 3×3 corner nearest `{x: 0, y: 0}`.

A file is `{"model": "Engine" | "Game", "steps": [...]}`. `steps[0]` is the initial state, with action `Init`. Each step is:

| Field | Meaning |
|---|---|
| `action` | `Init`, then for `Engine`: `Play` or `Pass`; for `Game`: `Play`, `Pass`, `Resign`, `AcceptScore`, `ResumePlay`, `GoToMove`, `SetMode` or `Fork` |
| `args` | `Engine`: `{x, y}` for `Play`, `{}` for `Pass`. `Game`: `h`, the caller (`"h1"` or `"h2"`), and `Play`: `x`, `y`; `GoToMove`: `node`, a record index; `SetMode`: `mode` (`"play"` or `"review"`); `Fork`: `g`, the caller that picks up `h`'s value (`h` is the one whose value is copied). The other actions have only `h`. |
| `state` | The state after the step, below |

Points are `{x, y}` from 0, as in `src/engine.mjs` (`x` is the column, and it lists stones row by row, `y` first). The model's points are pairs `<<x, y>>`, which are the same numbers, so nothing is converted. Colours are `"black"` and `"white"`. Every index in the JSON counts from 0, where TLA+ counts from 1, and a parent of `null` means no parent (the start).

`Engine` state: `size`; `stones`, a list of `{x, y, color}` in the order of `EngineState.stones`; `next`, the player to move; `captures`, `{black, white}` (stones each colour has captured); and `ko`, `null` if there is no ko board, or the list of stones of the board that a placement may not recreate. After the first placement that board is the empty one, `[]`, which is different from `null`. `refused` lists every point the player to move may not play, as `{x, y, reason}` in the order of `stones`, with `reason` `"occupied"`, `"suicide"` or `"ko"` as in `IllegalMoveError`. The engine's ko board isn't visible from outside, so a replay checks ko through these.

`Game` state:

- `size`
- `engine`: the shared engine, an array of nodes where the index is the move ID. A node is `{parent, move, stones, ko, toPlay}`: `parent` is an index or `null`, `move` is `null` (the start), `{kind: "play", x, y, color}` or `{kind: "pass", color}`, `stones` and `ko` are as in `Engine`, and `toPlay` is the player to move there. The array only grows.
- `values`: `{h1: ..., h2: ...}`, the value each caller holds. A value is `{mode, cursor, phase, latest, ended, resumed, record}`:
  - `record`: an array of `{parent, engine}`, its tree, where `engine` is an index into the engine array. Entry 0 is the start.
  - `cursor`: the record index being viewed.
  - `phase`: `"playing"`, `"scoring"` or `"over"`.
  - `latest`: the record index of the latest move of the main line.
  - `ended`: `null`, or `{at, counted}`, with `at` a record index. `counted` is `true` for an accepted score and `false` for a resignation.
  - `resumed`: the record indices where scoring was declined.
  - `refused`: what this caller may not do now, from the guards of `Game.tla`. For each action, a list of the codes of `src/game.mjs` for every guard that fails, in the order the code checks them, so the first is the one the code gives. An empty list means allowed. `pass`, `resign`, `acceptScore` and `resumePlay` are lists. `play` is `{blocked, points}`: `blocked` are the reasons that apply to every point, and `points` lists the points refused for their own reason, as `refused` in an `Engine` state (`occupied`, `suicide`, `ko`), which come after `blocked`. A point missing from `points` is playable if `blocked` is empty.

The models leave out some of what the code has, so a replay can't compare everything. `Engine` has no `lastMove` or `moveNumber`. `Game` has no prisoners, marks, comments, scores or results (`ended` says that a game ended, not who won), and its IDs are the engine indices, where the code's are opaque strings, so a replay must map one to the other in the order they appear.

### Replaying traces

`tla/replay.mjs` plays traces through the code and stops each at the first step where the code and the model disagree, printing what differs:

```sh
just tla-replay Engine 1000     # tla/replay.sh: write 1,000 fresh runs to tla/traces/out/Engine, then replay them
node tla/replay.mjs tla/traces/out/Engine     # replay them again: 1000 of 1000 traces agree (40000 steps)
```

`replay.sh` prints the seed it used; `SEED=<n>` repeats a set, for looking into a disagreement.

For `Engine` it plays each step on a `createTestEngine` board of the trace's size. After every step it compares the stones, the player to move and the captures. It then tries every point and compares which are refused, and why, with `refused`. `test/tla.test.mjs` replays `traces/engine-sample.json` and `traces/game-sample.json` as part of `just test`.

To check the replay catches bugs, three were planted in a copy of `src/engine.mjs` and replayed against 1,000 traces:

| Planted bug | Traces that disagree |
|---|---|
| No ko check | 204, the ones that reach a ko |
| No suicide check | 998, on `refused` |
| Captures credited to the wrong side | 1,000, on `captures` |

For `Game` it keeps one value of `src/game.mjs` per caller. `Init` makes one `newGame` of the trace's size, in the mode the model starts in, and gives it to both callers. `Play`, `Pass`, `Resign`, `AcceptScore`, `ResumePlay` and `SetMode` call the function of that name on the caller's value, and the code must accept each one (a refusal is a mismatch, reported with its code). `Fork(h, g)` copies the value. `GoToMove` calls `goToMove` with the ID of that record index's move. The game exposes one position at a time, so after each step the replay visits every move of each caller's value with `goToMove` (which changes nothing) and compares:

- the mode, the move being viewed, and the phase there
- the phase at every other move too, which checks `resumed` (the code doesn't expose it; the replay works the model's phase out from the JSON)
- where the game ended, and whether by an accepted score or a resignation (the score's result ends in `+R`)
- the latest move, the moves from the start to the one viewed, and the main line
- the record's tree: each move's parent, its continuations in order, and the move itself
- the stones and the player to move at every move
- the IDs: the model's engine index and the code's move ID must name each other one to one, built in order of appearance over both callers and the whole run. An ID that names two engine nodes, or the reverse, is a mismatch.

Not compared, because the model has no counterpart: prisoners, scores, who won, marks and comments.

After each step it also tries the actions the model refuses, and the ones it allows, on each caller's value (values are immutable, so trying one changes nothing). For `pass`, `resign`, `acceptScore`, `resumePlay` and a `play` at each of the 81 points, the code must accept exactly when the model's list in `refused` is empty, and otherwise refuse with the first code in the list. It also checks that the action a step took was allowed by the previous state's `refused`, which ties the lists to the real guards of `Game.tla`. A play off the board must give `off-board` and `goToMove` of an unknown ID `unknown-move`, which the model doesn't have. `setMode` and `goToMove` of a known move are always allowed.

How the reasons line up (code, then the guard in `Game.tla`):

| Code | Model guard | Applies to |
|---|---|---|
| `not-at-latest-move` | `Live` (play mode, not at the latest move) | `play`, `pass`, `resumePlay` |
| `not-at-latest-move` | `AtLatest` (any mode) | `resign`, `acceptScore` |
| `live-game` | `LiveEnd` (review mode, a live value, at the latest move) | `play`, `pass`, `resign`, `acceptScore`, `resumePlay` (and `markGroup`, which the model leaves out) |
| `game-over` | phase is `over` | `play`, `pass`, `resign` |
| `scoring` | phase is `scoring` | `play`, `pass` |
| `not-scoring` | phase is not `scoring` | `acceptScore` |
| `not-scoring` | phase is neither `over` nor `scoring` | `resumePlay` |
| `occupied`, `suicide`, `ko` | `Refusal` in `GoRules.tla` | `play`, after the others |

The model's guards are conjunctions, so they have no order; the lists are in the code's order (the latest-move check, then the phase, then the engine's reason). Two guards only fail together in a few places: `play` and `pass` in play mode away from the latest move, at a move where scoring would start (`not-at-latest-move` before `scoring`; 88 times in the 1,000 runs), and `resumePlay` or `acceptScore` away from the latest move (`not-at-latest-move` before `not-scoring`). `resign`'s two guards never fail together, since a game is over only at its latest move, so their order can't matter. The replay would report a code that comes second as a mismatch. `MaxNodes`, a bound of the search, isn't a rule, so it isn't a reason. The code and the model agree on all of this; there are no check-order differences.

The trace lists only the points that could be refused (`GameTrace.tla`'s `Candidate`): those with a stone, with no empty neighbour (suicide), or next to an opponent stone that has no other liberty when there is a ko board. Evaluating all 81 points for each of the callers in every state made runs about ten times slower. Any other point has a liberty and captures nothing, and the replay tries it anyway and would report a refusal there as a mismatch.

```sh
DEPTH=80 SEED=100 just tla-replay Game 1000     # 1000 of 1000 traces agree (80000 steps)
```

The 1,000 runs (80 states each, `GameTrace.tla` unchanged) cover:

| | Runs | Steps |
|---|---|---|
| `Play` | 1,000 | 13,481 |
| `Pass` | 799 | 1,910 |
| `Resign` | 856 | 1,746 |
| `AcceptScore` | 23 | 27 |
| `ResumePlay` | 591 | 1,137 |
| `GoToMove` | 1,000 | 44,002 |
| `SetMode` | 1,000 | 9,118 |
| `Fork` | 1,000 | 7,579 |
| Reach scoring | 109 | |
| `ResumePlay` from scoring (declining the score) | 47 | 56 |
| `ResumePlay` from a result | 575 | 1,081 |

Scoring is the thin part: runs mostly end by resignation, and a resigned game does nothing until `ResumePlay`.

Four bugs were planted in a copy of `src/game.mjs` and replayed against the same 1,000 traces (before the refusals were tried):

| Planted bug | Traces that disagree |
|---|---|
| `phaseOf` ignores `resumed` | 47, on `phase` after `ResumePlay` |
| `phaseOf` calls any pass after a move scoring | 799 |
| `play` never goes to an existing continuation (copies it) | 868 |
| `resumePlay` doesn't take back a result | 575 |

Two more weren't caught then: play mode not checking the latest move, and `resign` allowed at any move. Both make the code accept something the model refuses, and a replay of what the model did can't see that. The refusal checks above catch them.

### Refusals

A fresh 1,000 runs (80 states each, `SEED=100`) with the refusals tried: 1,000 of 1,000 agree (80,000 steps), so the code accepts and refuses exactly what the model does, with the same code. The replay takes about 70 seconds (about 90 actions tried per caller per step), and the runs take about 3 seconds each to make. What the runs cover, counting a state of one caller as one:

| Refused with | `play` | `pass` | `resign` | `acceptScore` | `resumePlay` |
|---|---|---|---|---|---|
| allowed | 99,120 | 99,120 | 37,671 | 527 | 11,903 |
| `not-at-latest-move` | 48,977 | 48,977 | 111,139 | 111,139 | 48,977 |
| `game-over` | 11,190 | 11,190 | 11,190 | | |
| `scoring` | 713 | 713 | | | |
| `not-scoring` | | | | 48,334 | 99,120 |

(`play` counts the states where it is refused at every point; `not-at-latest-move` with `scoring` together is 88 of the 48,977.) Points refused for their own reason: `occupied` 328,490, `suicide` 2,270 and `ko` 16. Ko is thin, because plays stay in a 3×3 corner; `Engine`'s 1,000 runs cover it better, and still agree (40,000 steps).

Six bugs were planted in a copy of `src/game.mjs` and replayed against the same 1,000 traces:

| Planted bug | Traces that disagree |
|---|---|
| `notLive` never refuses (play mode doesn't check the latest move) | 1,000 |
| `resign` at any move | 1,000 |
| `acceptScore` allowed outside scoring | 1,000 |
| `resumePlay` allowed when there is nothing to resume | 1,000 |
| `play` and `pass` give `game-over` where the model says `scoring` | 109, the runs that reach scoring |
| `play` and `pass` check the phase before the latest move | 16, the runs where a scoring move is passed over in play mode |

The last two show that the codes and their order are checked, and that they are thinly covered: scoring is rare in random runs.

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
just tla-bugs            # the planted bugs, about 15 seconds
just tla-replay Engine 1000     # about 90 seconds
just tla-replay Game 100        # about 5 minutes
```

`just test` doesn't need Java: `test/tla.test.mjs` replays the two committed samples.

CI has two workflows, both with TLC 1.7.4 pinned by checksum:

- `.github/workflows/tla.yml` model-checks all three configs and runs the planted bugs, in 11 to 20 minutes on a runner, when anything under `tla/` changes. `just tla` runs `tla/check.sh`, so the specs, the configs and the script that runs them are all under `tla/`, and changes elsewhere can't affect the result.
- `.github/workflows/tla-replay.yml` replays 300 fresh `Engine` runs and 30 fresh `Game` runs, in a few minutes, when anything under `src/` or `tla/` changes. Each CI run uses a new seed, so the runs covered grow over time; a failure prints the seed to repeat it with.

`releases/latest` is TLC 1.7.4, which doesn't support `ALIAS` (a readable view of each state in a trace) or `-dumpTrace`. Those are in the 1.8.0 pre-release. `Game.tla` defines `Alias` ready for it: it shows each caller's mode, phase, the moves to the move being viewed, the main line, and the result.

The [TLA+ extension for VS Code](https://marketplace.visualstudio.com/items?itemName=tlaplus.vscode-ide) runs the same specs and configs, and adds a trace viewer and a debugger.

## Next steps

- **SGF:** model a file's `RE` and setup stones, and `PL`, which breaks the alternation `ScoringFollowsBothPasses` assumes. Replaying through `openSgf` and `saveSgf` would then check that a game survives a round trip.
- **Scoring statuses:** add `markGroup` as a per-node flag to check that statuses stay with the move they were marked at.
- **Scoring coverage:** about one random game run in ten reaches scoring, and few accept a score, because most runs resign first. Weighting `GameTrace.tla` towards passes would cover it better.
- **Ko in game runs:** plays stay in a 3×3 corner of the 9×9 board, so game runs rarely reach a ko (16 refusals in 1,000 runs). The rules replay covers ko well.
- **The point filter:** `GameTrace.tla` lists only the points that could be refused (`Candidate`). Nothing checks that the filter is complete except the replay, which tries every point.
- **TLC 1.8.0:** `ALIAS` would make counterexamples readable (`Game.tla` has `Alias` ready), and `-dumpTrace json` could replace `TraceJson.tla`.
