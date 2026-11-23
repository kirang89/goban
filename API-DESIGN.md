# Goban board: v2 design

A page creates a board, and people use it with the board's own controls. Code that wants to take part, such as an agent, an engine, or a test, uses the same board through a small JSON interface. (v1 was a pure renderer: apps called `render(frame)` and owned the rules, the record, and every control. v2 replaces that.)

## Two audiences, one board

```js
const board = await createBoard(container);   // people: everything else is driven by the board's UI

board.getState();          // agents and code: a frozen JSON snapshot
board.act(action);         // do what a control does, through the same code path
board.onChange(listener);  // follow every change, by a person or by act
```

- **People** get legal play, moves and variations with a move tree, marks and labels, comments, undo and redo of edits, and SGF open/save, all as controls beside the board. They move under the board when the container is narrow.
- **Game end and scoring.** Two passes in a row start a scoring phase.
  - People click groups to mark them dead and empty areas to count them for neither side, which covers dame and Japanese seki eyes, since no program can tell those from territory without reading the position.
  - **Accept score** records `RE`, `KM`, `RU`, and `TB`/`TW` in the SGF. **Resign** ends the game as `B+R` or `W+R`, and **Resume play** goes back.
  - Rules are Japanese (territory and prisoners) or Chinese (area), with default komi 6.5 and 7.5, set by New game or read from a file's `RU` and `KM`.
  - Under Chinese rules, White gets a point per handicap stone from the file's `HA`.
  - An opened file's `RE` ends the game at the last move of its main line. Its `TB`/`TW` give the dead stones and neutral areas, so saving a scored game and opening it again gives the same count.
  - `phase` is `'ended'` only at that move, so earlier moves stay open for variations. The result stays as the file writes it.
  - Agents use the same actions (`resign`, `toggleDead`, `acceptScore`, `resumePlay`, and `newGame` with `rules` and `komi`) and read `phase` and `score` from `getState()`.
- **Undo and redo** belong to the board's controls (buttons, Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl+Y). They reverse record edits, not navigation, keep the last 200 edits, and start afresh with New game or Open SGF. After undo the board shows the edited move, or its surviving parent if the move was removed. `act` refuses undo and redo, but `onChange` reports a person's undo and redo, so agents following the board stay in step.
- **Code** sends actions shaped like the controls: `play`, `pass`, `newGame`, `previous`, `next`, `goTo`, `mark`, `label`, `unmark`, `comment`, `loadSgf`, and `saveSgf`.
  - Every action goes through the same function as the UI, so code can't reach a state a person couldn't, and the board's panels update either way.
  - Rejected actions change nothing and return a reason, such as `occupied`, `ko` or `invalid-sgf`, instead of throwing.
- **Settings** (`style`, `view`, `coordinates`, `background`, `stats`) change with `configure`, from code or from the board's own Renderer, View, Background, Coordinates, and FPS controls. **Stone sound** is a switch for the person at the board only, off by default, with no API.

Actions are plain data, so they map directly onto agent tool schemas and are easy to log, replay, and test. New features add action types, not new methods. Public API changes need approval before they're made.

## Layers inside the board

| Layer | Owns | Public? |
| --- | --- | --- |
| `src/board.mjs` | Mounting, layout, the controls, input (pointer, touch, keyboard), focus and announcements, `act`, `getState`, `onChange`, `configure` | `createBoard` and `Board` |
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
- **Review:** go back two moves and play elsewhere. The move tree shows both lines, and each keeps its own marks and comment.
- **Files:** open an SGF and save it untouched, and the bytes are identical. Add a comment and save, and the file has it. Open a broken file, and the current game stays.
- **Agents:** `act` a sequence of moves. `onChange` reports them as `api`, and a person's next click as `user`.

## Deferred

- **Position-only SGF export:** a setup diagram of the current position.
- **Board-shaped options:** lines and arrows, dimmed points, and visibility masks (`LN`/`AR`/`DD`/`VW`).
- **Engines:** engine requests and KataGo integration. Agents can use `getState`, `act`, and `onChange` meanwhile.
