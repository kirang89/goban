# Goban: v3 design

Games are values, and the board displays them. A functional core holds the game: an immutable value that pure functions turn into new values. A thin imperative shell, the board, draws a value, turns a person's input into actions, and either applies them itself or hands them to the caller. (v1 was a pure renderer: apps called `render(frame)` and owned the rules and the record. v2 was a self-driving board with the game inside it, reached through `getState`, `act` and `onChange`. v3 splits the game out.)

## Games and boards

```js
const board = await createBoard(el);                                   // playable; a new 19×19 game

const board = await createBoard(el, { game: newGame({ size: 9, rules: 'chinese' }) });
board.onIntent(action => apply(board.state, action));                  // controlled: ok results show, refusals show why

const r = play(board.state, { x: 2, y: 2 });                           // agents: try a move; the game is unchanged
if (!r.ok && r.error.code === 'ko') console.log(r.error.point);

const opened = openSgf(text);                                          // review mode by default
if (opened.ok) board.show(opened.game);
```

- **A game is an immutable value.** It holds everything the board shows: the record, the move being viewed, scoring statuses, the result, the mode, rules and komi. Each function takes a game and returns a result with a new game, or the same game when nothing changes. Undo is going back to an earlier value: a state change the caller or board makes, not a game function.
- **One function per action,** with names someone who plays Go would recognise: `play`, `pass`, `resign`, `goToMove`, `nextMove`, `previousMove`, `markPoint`, `labelPoint`, `clearMark`, `setComment`, `markGroup`, `acceptScore`, `resumePlay` and `setMode`. `newGame(options)` makes a game and `openSgf(text)` opens one; `saveSgf(game)` reads one. `apply(game, action)` calls the function an action object names, for the board's intents and JSON agents.
- **Errors:** a typed `GoError` value is a situation a correct caller can run into: Go situations, agents trying moves, and untrusted files and JSON. A programmer error throws. `apply` turns malformed actions into `invalid-action`, since its input is untrusted JSON.
- **Mode is on the game.** `'play'` is a live game: moves only at the latest move of the main line (`not-at-latest-move`), and no marks or comments (`not-in-review`). `'review'` allows variations from any move, marks and comments. New games start in play mode; opened files in review mode. The board's UI follows the mode of the game it shows.
- **Scoring:** two passes in a row start it. `markGroup(game, point, 'alive' | 'dead' | 'seki')` sets a whole group's status. Dame are neutral automatically. Under Japanese rules the empty areas a seki group touches count for nobody; under Chinese rules seki changes nothing. `acceptScore` records `RE`, `KM`, `RU`, `TB` and `TW`. An opened file's `TB`/`TW` rebuild the statuses, so a saved scored game reopens with the same count.
- **The board** shows `board.state` and `board.show(game)` replaces it. `board.onChange((state, event) => …)` fires after every change, with source `'user'` or `'api'`. Uncontrolled by default, it applies a person's actions itself; `board.onIntent(handler)` makes it controlled, and a returned ok result is shown, a returned refusal's reason shows under the board, and nothing returned leaves showing to the caller.
- **Settings** (`style`, `view`, `coordinates`, `background`, `navigation`, `stats`, `sound`) are display only, through `createBoard` options and `configure`.

Actions are plain data, so they map directly onto agent tool schemas and are easy to log, replay, and test. New features add functions and action types, not new methods. Public API changes need approval before they're made.

## Modules

They depend on each other in one direction: the board on the game core's public API, and the core on its internal modules.

| Module | Owns | Public? |
| --- | --- | --- |
| `src/board.mjs` | Mounting, layout, navigation, the review sidebar, the status line, input (pointer, touch, keyboard), focus and announcements, `show`, `onChange`, `onIntent`, `configure` | `createBoard` and `Board` |
| `src/game.mjs` | Game values and the functions on them: the record, the move viewed, mode, the live-game rule, scoring statuses, results, move IDs, typed errors. Loads without the DOM. | All of it |
| `src/engine.mjs` | Rules: captures, suicide, simple ko, passes, the replayed move tree (`createEngine`) | Internal |
| `src/sgf.mjs` | Parsing, replaying, and saving SGF, byte for byte when untouched | Internal |
| `src/scoring.mjs` | Counting a position from dead stones and neutral points | Internal |
| `src/renderers/` | Drawing: classic (Canvas 2D) and realistic (WebGL2), behind one internal interface | Internal |

Inside a game value:
- **Hidden state:** the SGF document, the engine and the node mapping, the scoring statuses and the result live in a module-private `WeakMap` keyed by the value. Values can't be forged, and `JSON.stringify(game)` gives exactly the public fields.
- **One engine per game history:** a new or opened game replays its record once. Every value derived from it shares that engine, which only ever grows, and maps its own record's nodes onto the engine's. Trying a move from any value is one engine step, never a replay: about 0.02 ms on a 300-move 19×19 record.
- **Move IDs** name engine nodes and the game they came from, so they're never reused within a game's history, and an ID from another game is `unknown-move`.
- **Lazy fields:** `stones`, `moves` and `score` are getters computed on first read and cached per value, so an agent trying many moves doesn't pay for them.
- **The record:** new moves are appended with `withMove`; marks and comments are written with `withMarks` and `withComment`, without a replay. Saving writes the record, so everything people add is in the file.

## Points, marks, and state

- **Points:** zero-based `{ x, y }` from the top-left, matching SGF point order without exposing its encoding. Sizes are 9, 13, and 19.
- **Marks:** circle, triangle, square, cross, selection, and text labels, with one mark per point, as SGF FF[4] requires. A mark on the last move hides the last-move circle.
- **A game's fields:** `size`, `rules`, `komi`, `mode`, `stones`, `toPlay`, `prisoners`, `lastMove`, `moveNumber`, `move` (the move viewed: `id`, `parentId`, `children`, `marks`, `comment`), `moves` (every move's `id`, `parentId`, `move` and `moveNumber`), `phase` (`'playing'`, `'scoring'`, `'over'`) and `score` (`result`, `black`, `white`, `territory`, `dame`, `groups`).

## Acceptance examples

- **Play:** a click, tap, or Enter plays a legal stone at the right intersection on desktop and phone. A refused move says why, and changes nothing.
- **Live game:** in play mode, step back and click: the move is refused with a reason, and stepping forward plays on.
- **Review:** in review mode, go back two moves and play elsewhere. The move tree shows both lines, and each keeps its own marks and comment.
- **Modes:** a new board shows only the board and navigation. Showing a review-mode game adds the sidebar without recreating the board, and showing a play-mode game again moves focus out of the sidebar to the board.
- **Controlled:** with `onIntent(action => apply(board.state, action))`, clicks play as before; a refused click's reason shows under the board.
- **Files:** open an SGF and save it untouched, and the text is identical. Add a comment and save, and the file has it. Open a broken file, and the current game stays.
- **Agents:** `play(board.state, p)` returns a new game and leaves the shown one alone. `show` fires `onChange` once with `'api'`, and a person's next click fires it with `'user'`.

## Deferred

- **Analysis overlays:** `show(game, overlay)` for display-only data such as engine candidates or highlights. It can be added without breaking anything.
- **Position-only SGF export:** a setup diagram of the current position.
- **Board-shaped options:** lines and arrows, dimmed points, and visibility masks (`LN`/`AR`/`DD`/`VW`).
- **Engines:** engine requests and KataGo integration. Agents use the game functions meanwhile.
