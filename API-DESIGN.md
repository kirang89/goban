# Goban board: v2 design

A page creates a board, and people play on it, or review games on it in review mode. Anything else, such as passing, resigning, new games, and settings, goes through a small JSON interface, which pages, agents, engines, and tests all use. (v1 was a pure renderer: apps called `render(frame)` and owned the rules, the record, and every control. v2 replaces that.)

## Two audiences, one board

```js
const board = await createBoard(container);   // people play on it; { mode: 'review' } adds review tools

board.getState();          // agents and code: a frozen JSON snapshot
board.act(action);         // do what a control does, through the same code path
board.onChange(listener);  // follow every change, by a person or by act
```

- **What the board shows** depends on `mode`, set in `createBoard` or with `configure`, which switches it live:
  - `'play'` (the default): the board, where clicks play legal stones, and navigation under it (← Move N →). `navigation: false` hides the navigation.
  - `'review'`: adds a sidebar with mark and label tools, the move tree for moves and variations, a comment box, and Open and Save SGF. The sidebar moves under the board when the container is narrow.
  - In both modes, one quiet line under the board shows only what matters right now: the count while scoring, the result once the game is over, or why a click was refused. Turn and captures are in `getState()`, for pages that want to show them.
- **Game end and scoring.** Two passes in a row start a scoring phase.
  - People click groups to mark them dead and empty areas to count them for neither side, which covers dame and Japanese seki eyes, since no program can tell those from territory without reading the position.
  - `acceptScore` records `RE`, `KM`, `RU`, and `TB`/`TW` in the SGF. `resign` ends the game as `B+R` or `W+R`, and `resumePlay` goes back. These are `act` actions; the board has no buttons for them.
  - Rules are Japanese (territory and prisoners) or Chinese (area), with default komi 6.5 and 7.5, set by `newGame` or read from a file's `RU` and `KM`. New boards start with Japanese rules and 6.5 komi.
  - Under Chinese rules, White gets a point per handicap stone from the file's `HA`.
  - An opened file's `RE` ends the game at the last move of its main line. Its `TB`/`TW` give the dead stones and neutral areas, so saving a scored game and opening it again gives the same count.
  - `phase` is `'ended'` only at that move, so earlier moves stay open for variations. The result stays as the file writes it.
  - Pages and agents use the same actions (`pass`, `resign`, `toggleDead`, `acceptScore`, `resumePlay`, and `newGame` with `rules` and `komi`) and read `phase` and `score` from `getState()`.
- **Undo and redo** have no controls and no public API for now. The board still keeps a history of record edits internally; whether undo becomes an `act` action waits on the decision about separating games from boards. `act` refuses `undo` and `redo` with `unknown-action`.
- **Code** sends actions as data: `play`, `pass`, `newGame`, `previous`, `next`, `goTo`, `mark`, `label`, `unmark`, `comment`, `loadSgf`, `saveSgf`, and the game-end actions above. All of them work in both modes.
  - Every action goes through the same function as a person's clicks, so the rules apply the same way to both, and the board updates either way.
  - Rejected actions change nothing and return a reason, such as `occupied`, `ko` or `invalid-sgf`, instead of throwing.
- **Settings** (`style`, `view`, `coordinates`, `background`, `stats`, `mode`, `navigation`, and `sound`) change with `configure`, from code only: the board has no settings panel. `stats` and `sound` can only be set through `configure`, and start off. The sound plays for every stone placed, by a person or by `act`, and loads the first time it's turned on.

Actions are plain data, so they map directly onto agent tool schemas and are easy to log, replay, and test. New features add action types, not new methods. Public API changes need approval before they're made.

## Layers inside the board

| Layer | Owns | Public? |
| --- | --- | --- |
| `src/board.mjs` | Mounting, layout, navigation, the review sidebar, the status line, input (pointer, touch, keyboard), focus and announcements, `act`, `getState`, `onChange`, `configure` | `createBoard` and `Board` |
| `src/session.mjs` | The game as one SGF document (the record) replayed into a game for the rules. Applies every action. | Internal |
| `src/game.mjs` | Rules: captures, suicide, simple ko, passes, the move tree | `createGame`, usable without a board |
| `src/sgf.mjs` | Parsing, replaying, and saving SGF, byte for byte when untouched | `parseSgf`, `replaySgf`, `importSgf`; `withMarks` is internal |
| `src/renderers/` | Drawing: classic (Canvas 2D) and realistic (WebGL2), behind one internal interface | Internal |

The board keeps the record and the game in step:
- **New moves:** a move that starts a new continuation is appended to the record with `withMove`.
- **Annotations:** marks and comments are written into the record with `withMarks` and `withComment`, which is then replayed. Node IDs are the record's node indices, so they stay stable.
- **Saving:** writes the record, so moves, marks, and comments people add are all in the file.

## Points, marks, and state

- **Points:** zero-based `{ x, y }` from the top-left, matching SGF point order without exposing its encoding. Sizes are 9, 13, and 19.
- **Marks:** circle, triangle, square, cross, selection, and text labels, with one mark per point, as SGF FF[4] requires. A mark on the last move hides the last-move circle.
- **State:**
  - `getState()` returns `size`, `stones`, `next`, `captures`, `lastMove` and `moveNumber`.
  - `node` holds the current node's id, parent, children, marks and comment.
  - `tree` lists every node's id, parent and move, so an agent can `goTo` any of them.

## Acceptance examples

- **Play:** a click, tap, or Enter plays a legal stone at the right intersection on desktop and phone. A refused move says why, and changes nothing.
- **Review:** in review mode, go back two moves and play elsewhere. The move tree shows both lines, and each keeps its own marks and comment.
- **Modes:** a default board shows only the board and navigation. `configure({ mode: 'review' })` adds the sidebar without recreating the board, and switching back moves focus out of the sidebar to the board.
- **Files:** open an SGF and save it untouched, and the bytes are identical. Add a comment and save, and the file has it. Open a broken file, and the current game stays.
- **Agents:** `act` a sequence of moves. `onChange` reports them as `api`, and a person's next click as `user`.

## Deferred

- **Position-only SGF export:** a setup diagram of the current position.
- **Board-shaped options:** lines and arrows, dimmed points, and visibility masks (`LN`/`AR`/`DD`/`VW`).
- **Engines:** engine requests and KataGo integration. Agents can use `getState`, `act`, and `onChange` meanwhile.
