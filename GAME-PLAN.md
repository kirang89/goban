# Goban game API plan

This file records how the API was planned, task by task; early tasks describe APIs that later tasks replaced. The current design is in [API design](API-DESIGN.md).

Keep `createBoard()` as a renderer: it takes a `Frame` and reports intersections. Add a browser-independent game layer beside it. An app can render a diagram without a game, or wire a game to the same board for local play, review, or agent use.

## First slice: local play and state inspection

Available from `src/game.mjs`:

```ts
const game = createGame({ size: 19 });
game.play({ x: 3, y: 3 }); // Current player; returns the new snapshot
game.pass();               // Returns the new snapshot
game.getState();           // Read-only, JSON-serializable snapshot
```

`GameState` holds `size`, `stones`, `next`, `captures`, `lastMove`, and `moveNumber`. Reuse the renderer’s `Point`, `Stone`, `Color`, and `Size` types. Keep ko bookkeeping and any dense grid representation private. A placement and a pass are distinct move variants; neither should require callers to supply nullable coordinates. Illegal moves should produce a typed reason and leave state unchanged. The renderer receives a projection of the snapshot, not the game itself.

Start with alternating turns, captures, no suicide, and simple ko. Name the policy explicitly; do not advertise a complete Japanese or Chinese ruleset. Defer final scoring, dead-stone agreement, and superko. Two passes can be recorded before we define an end-of-game API.

### Task 1: Implement local play and state inspection

Add `createGame()` with strict types and no DOM dependency. Audit the example rules before reusing them, then migrate the two-player demo without adding controls or changing the renderer API. SGF, branching, annotation editing, scoring, and engines are out of scope.

**Acceptance criteria**

- A 9×9, 13×13, or 19×19 game starts empty, with Black to play, zero captures, and move number `0`.
- `play(point)` places a stone for the current player, removes captured groups, credits the captures to that player, and returns the new snapshot. `pass()` advances the turn and move number without changing stones or captures. The snapshot distinguishes a pass from a placement and from the initial state.
- Occupied, out-of-bounds, suicide, and immediate ko recapture attempts expose distinct typed reasons. A rejected move changes nothing, including turn and move number. A legal intervening move or pass lifts the immediate ko restriction.
- `getState()` returns a JSON-serializable, read-only snapshot. Later actions do not change earlier snapshots, and mutating a snapshot cannot change the game.
- In the existing demo, a successful capture removes the stone from the canvas. **New game** clears the position and restores Black’s turn.

**How to verify**

1. In Node, run `node --test test/game.test.mjs`. Cover fresh state, captures, rejection without state changes, pass, simple ko, and snapshot isolation. The tests must import and run the game without a DOM.
2. Run `npx --yes --package typescript@5.9.3 tsc -p tsconfig.json`. Check the public game types, including typed rejection reasons and read-only snapshots.
3. With the example server running, run `playwright-cli -s=goban run-code "async page => { $(<test/examples.js) }"`. That browser check plays **Black B19 → White A19 → Black A18**. White’s stone at A19 must disappear; the two black stones must remain. Then click **New game** and verify the board is empty and Black plays first again.

## Task 2: Game tree and cursor

Implemented in `src/game.mjs`. A game records legal moves and passes as nodes with stable IDs. The current node is the review cursor. Use `previous()`, `next(childId?)`, and `goTo(id)` to move it without editing. At the root or a leaf, stepping past the end leaves the cursor in place. An invalid jump or a child outside the current node throws without moving the cursor. Each node restores the full rules state, including the private simple-ko comparison board. Replaying an existing continuation selects it without adding a duplicate.

Verify with `node --test test/tree.test.mjs` and the browser review check (`test/review.js`). In the demo, add a variation from move 4, go back, and reopen it and the original line.

## Task 3: Retain and save SGF records

The SGF document owns the full tree, including properties replay does not use. The board saves untouched input bytes as-is and saves new variations without dropping existing properties. See the [corpus check](SGF-CORPUS.md), `test/session.test.mjs`, and `test/sgf-board.js`.

## Task 4: Edit move comments

A comment can be added or edited on any move, including moves in variations, and is saved into the SGF.

## Task 5: A board that drives itself

`createBoard(container)` is the whole page-side API. The board had its own controls (Task 8 later moved most of them to the API):
- legal play, pass and new game
- previous and next under the board, with a move tree and variations
- a tool row for circle, triangle, square, cross, dot and letter marks
- a comment box for the current move
- SGF open and save
- renderer and display settings

Agents and code used `getState`, `act` (JSON actions shaped like the controls), and `onChange`, through the same session as the UI. `render(frame)` and `onIntersection` are gone. Task 9 replaced the agent API with game values; see [API design](API-DESIGN.md).

## Task 6: Undo and redo

Undo and redo reverse record edits: added moves and passes, marks, labels, and comments. They don't step through game history. When undo removes the viewed node, the board shows its surviving parent. New game and Open SGF start a fresh history, and the history keeps 200 edits.

Task 8 removed the Undo and Redo buttons and shortcuts. Task 9 settled undo: games are values, so undo is going back to an earlier value. The core has no undo; an uncontrolled board keeps the values it has shown, out of reach until a control needs them.

## Task 7: Game end and scoring

Two passes in a row start scoring. People marked dead stones by clicking groups, and neutral areas by clicking empty points (Task 9 replaced neutral areas with seki groups). Then they accept the count, which records `RE`, `KM`, `RU`, and `TB`/`TW` in the SGF, or resume play. Resign ends the game at once. Japanese territory or Chinese area rules are chosen per game, with adjustable komi. Counting lives in `src/scoring.mjs`, which is internal. Agents use the `resign`, `toggleDead`, `acceptScore`, and `resumePlay` actions, and read `phase` and `score` from the state. Scoring edits undo like other edits. Under Chinese rules White gets a point per handicap stone (`HA`). An opened file's `RE` ends the game at the last move of its main line, with dead stones and neutral areas rebuilt from its `TB`/`TW`. Earlier moves stay open for variations. A Lean reference for counting (`verify/GobanRef/Score.lean`) proves that every point is counted once and that area scores cover the board. Node tests compare its counts with the JavaScript on fixed and seeded positions.

## Task 8: Board UI by mode

The board shows only what a mode needs, and pages add the rest through the API:
- **Play** (the default): the board, where clicks play stones or, while scoring, mark dead stones and neutral areas, with navigation under it (`navigation: false` hides it).
- **Review:** adds a sidebar with the mark tools, the move tree, the comment box, and Open and Save SGF.
- **Both modes** show one status line under the board: the count while scoring, the result once the game is over, or why a click was refused. Turn and captures are in `getState()`.
- **Code only:** Pass, Resign, Accept score, Resume play, and New game are `act` actions, with no buttons. Style, view, background, coordinates, stats, and the stone sound are `configure` settings, with no settings panel. `mode` and `navigation` are `createBoard` options and settings too, and switch live.
- **Examples:** the example pages have their own controls for these actions and settings, built on `act` and `configure`.

## Task 9: Functional game API

Games are immutable values, and the board displays one. `src/game.mjs` holds the public game API: `newGame`, `openSgf`, `saveSgf`, one function per action (`play`, `pass`, `resign`, `goToMove`, `nextMove`, `previousMove`, `markPoint`, `labelPoint`, `clearMark`, `setComment`, `markGroup`, `acceptScore`, `resumePlay`, `setMode`) and `apply` for actions as data. Known refusals are typed `GoError` values; programmer errors throw. Mode is on the game: play mode is a live game (moves only at the latest move of the main line) and refuses review markup; review mode branches. Scoring marks whole groups alive, dead or seki; under Japanese rules the empty areas a seki group touches count for nobody. Move IDs are opaque and never reused. The board takes a `game` option and has `state`, `show`, `onChange(state, event)` and `onIntent`; it's uncontrolled by default and controlled with an intent handler. `getState`, `act`, the old `onChange`, the `size` and `mode` options and `configure({ mode })` are gone, and `parseSgf`, `replaySgf`, `importSgf`, `createGame` (now the internal `createEngine`) and `IllegalMoveError` are internal. The Lean reference gained group statuses with seki, a declarative empty region, the exact relation between area and territory counts, and capture and balance theorems.

## Deferred

- Automatic dead-stone detection and seki reading, which need an engine. People mark groups dead or seki by hand.
- Unresolved ko: the count takes the position as it stands, so players should settle a ko before passing.

- Position-only SGF export. Export the current position as a setup diagram with its marks and comment, separate from whole-record save.
- Partial-board rendering. Keep all state and points in full-board coordinates so a crop can be added without changing the game API.
- Engine requests and KataGo integration. For now, agents use the game functions, which work without a DOM.
