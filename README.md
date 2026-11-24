# Goban

A dependency-free Go board for the browser. Create one and people can play on it, or review and annotate games in review mode: legal play, moves and variations, marks and labels, comments, and SGF files. Games are immutable values with a small set of pure functions, so agents and servers can use them without a board. It draws a straight-grained wooden board with slate and shell stones, as photographed artwork or path-traced in WebGL, at 9×9, 13×13, or 19×19.

## Try it

From the repo root, run `just serve` to start the local server. If you don't have `just`, run `python3 -m http.server 8768 --bind 127.0.0.1` instead.

Open the [examples gallery](http://127.0.0.1:8768/examples/) and pick a tab in the sidebar. Switching tabs keeps each demo’s state.

- [Play](http://127.0.0.1:8768/examples/#play): a board in play mode. Click, tap, or use the arrow keys and Enter to play; ← and → under the board step through moves. The panel beside the board is the page's own, built on the API, to show what a page can add:
  - **Pass**, **Resign**, and **New game** at 19×19, 13×13 or 9×9, with Japanese (territory) or Chinese (area) rules and komi (6.5 or 7.5 by default, adjustable). Under Chinese rules White also gets a point per handicap stone in opened handicap games.
  - **Scoring:** two passes in a row start it. Click a group on the board to move it from alive to dead to seki. Points bordered by both colours count for neither side, and under Japanese rules so do the empty areas a seki group touches. The board shows each side's territory as small squares and the count under the board. Then **Accept score** ends the game, saving the result, komi, rules and territory to the SGF, or **Resume play** plays on after the passes, until two more passes.
  - **Mode** switches the game between play and review with `setMode` and `show`. **Renderer**, **View**, **Background**, **Coordinates**, **Navigation**, **FPS** and **Stone sound** change the board through `configure`. The stone sound is take 1 from [GoStoneSounds by billhails2](https://freesound.org/people/billhails2/sounds/588317/) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)), and it loads only once it's turned on.
- [Review](http://127.0.0.1:8768/examples/#review): the same page in review mode, with an example file open. The board's sidebar adds:
  - The **Tool** row, which places circle, triangle, square, cross, dot and letter marks instead of stones. Click a mark again to take it off.
  - **Moves**, the game tree. Select any move to go there, and play from an earlier move to start a variation.
  - **Comment**, a note on the current move.
  - **Open SGF** and **Save SGF**, which read and write files. An untouched UTF-8 file saves byte for byte. A file's result (`RE`) shows at its last move, with its count when the file has territory (`TB`/`TW`).
- [Agent API](http://127.0.0.1:8768/examples/#agent): code tries moves with `play(board.state, point)`, shows the one it picks with `board.show()`, and follows every change, a person's or its own, with `board.onChange()`. A switch makes the board controlled with `board.onIntent()`.

## API

```js
import { createBoard, newGame, apply, play, openSgf } from './src/index.mjs';

const board = await createBoard(el);                                   // playable; a new 19×19 game

const board = await createBoard(el, { game: newGame({ size: 9, rules: 'chinese' }) });
board.onIntent(action => apply(board.state, action));                  // controlled: ok results show, refusals show why

const r = play(board.state, { x: 2, y: 2 });                           // agents: try a move; the game is unchanged
if (!r.ok && r.error.code === 'ko') console.log(r.error.point);

const opened = openSgf(text);                                          // review mode by default
if (opened.ok) board.show(opened.game);
```

There are two parts, and they depend on each other in one direction only:

- **Games are values.** A game is a frozen object: the record, the move being viewed, the position there, the scoring status and result, its mode, rules and komi. Functions take a game and return a new one; nothing is changed in place, so code can keep, compare and throw away values freely. Undo is showing an earlier value. `src/game.mjs` holds them and imports nothing from the board or the DOM, so Node agents and servers can import it directly.
- **The board shows a game value.** It turns a person's clicks, keys and controls into actions, and either applies them itself (uncontrolled, the default) or hands them to your code (controlled).

`src/index.mjs` exports both. Types are in [`src/index.d.mts`](src/index.d.mts) and [`src/game.d.mts`](src/game.d.mts). Points are zero-based `{ x, y }` from the top-left.

### Games

- **Making games:**
  - `newGame({ size?, rules?, komi?, mode? })` returns a game: size 9, 13 or 19 (default 19), `'japanese'` (territory, the default) or `'chinese'` (area) rules, komi (the rules' default of 6.5 or 7.5; whole or half points), and `mode`. It throws on bad options.
  - `openSgf(text, { mode? })` opens an SGF file (text or bytes) and returns a result. It opens in review mode at the start; `{ mode: 'play' }` resumes the file as a live game from its latest move. The file's `RU`, `KM` and `HA` set the rules, komi and handicap, and its `RE` ends the game at the last move of the main line, with its count when the file has `TB`/`TW`.
  - `saveSgf(game)` returns the SGF text: the whole document, including every variation and properties the board can't show. An untouched UTF-8 file comes back as it was read. A file in another encoding, such as GBK, and any file with added moves, marks or comments, is written out again as UTF-8 and declares UTF-8 (`CA`).
- **Playing:** `play(game, point)`, `pass(game)` and `resign(game)` (the player to move resigns). The rules are simple ko, no suicide, and captures count as prisoners.
- **Moves:** `goToMove(game, moveId)`, `nextMove(game)` (the first continuation) and `previousMove(game)`. At either end they return the same game.
- **Review markup** (review mode only): `markPoint(game, point, shape)` with `'circle'`, `'triangle'`, `'square'`, `'cross'` or `'dot'`, `labelPoint(game, point, text)`, `clearMark(game, point)`, and `setComment(game, text)` on the move being viewed.
- **Scoring:** two passes in a row start it. `markGroup(game, point, 'alive' | 'dead' | 'seki')` sets the status of the whole group at a point. Dead groups come off as prisoners. Points bordered by both colours are dame automatically. Under Japanese rules the empty areas a seki group touches count for nobody; under Chinese rules seki changes nothing, since seki eyes count for their owner. `acceptScore(game)` ends the game and writes `RE`, `KM`, `RU`, `TB` and `TW` into the record; `resumePlay(game)` takes a result back, or leaves scoring to play on: both passes stay in the record, and scoring waits for two more.
- **Mode:** `setMode(game, 'play' | 'review')`. New games start in play mode and opened files in review mode.
  - **Play mode is a live game:** moves, passes, resigning and scoring happen only at the latest move of the main line. Navigating back is fine, but playing there is refused with `not-at-latest-move`.
  - **Review mode** allows playing from any move, which starts a variation, and marks and comments, which play mode refuses with `not-in-review`. A game still ends only at the latest move of the main line, where an SGF file's one result belongs: resigning or accepting the score anywhere else is refused with `not-at-latest-move`.
- **Actions as data:** `apply(game, action)` calls the function an action names, for the board's intents and for agents that speak JSON: `{ type: 'play', point }`, `{ type: 'markGroup', point, status }`, `{ type: 'goToMove', move }`, and so on, one per function above, plus `{ type: 'openSgf', text }`.

Every function except `newGame` and `saveSgf` returns a result, `{ ok: true, game }` or `{ ok: false, error }`:

```js
const r = play(game, { x: 4, y: 4 });
if (r.ok) game = r.game;                    // the old value is untouched
else console.log(r.error.code, r.error.message);
```

- **Refusals are typed values,** for situations a correct caller can run into: `occupied`, `suicide`, `ko` and `off-board` (each with the `point`), `game-over`, `scoring`, `not-scoring`, `not-at-latest-move`, `not-a-group` (with the `point`), `not-in-review`, `unknown-move` (with the `move`), `invalid-sgf` (with the character position `at`), `unplayable-sgf` (with the `move` in the file), and, from `apply` only, `invalid-action`. Each has a `message` that reads well under a board.
- **Programmer errors throw** a `TypeError` or `RangeError`: a value that isn't a game made by these functions, a point that isn't integer `{ x, y }`, an empty label, an unknown shape, status or mode, or bad `newGame` options. `apply` takes untrusted JSON, so it turns any malformed action into `invalid-action` instead; only a value that isn't a game throws.

A game's fields are plain, frozen data, and `JSON.stringify(game)` gives all of them:

- `size`, `rules`, `komi`, `mode`
- `stones`, `toPlay`, `prisoners`, `lastMove` and `moveNumber` at the move being viewed
- `current`: the move being viewed, with its `id`, `parentId`, `children`, `marks` and `comment`
- `moves`: every move in the record, with its `id`, `parentId`, `move` (the stone played or the pass) and `moveNumber`. Move IDs are opaque strings, never reused within a game's history, so an ID names the same move in every value that holds it.
- `phase`: `'playing'`, `'scoring'` after two passes, or `'over'` at the move where the game ended
- `score` while scoring and once the game is over: `black` and `white` (komi included for White; `null` after resignation), the `result` as SGF writes it (`'B+3.5'`, `'W+R'`, `'0'`), `territory`, `dame`, and `groups`, each with its `stones`, `color` and `status`

### The board

```js
const board = await createBoard(container, {
  game: newGame({ size: 13 }), label: 'Club game', navigation: false,
  style: 'realistic', view: 'seated', coordinates: false, background: 'light',
});
```

That's enough for people to play: clicks play legal stones, and navigation sits under the board.

- `createBoard(container, options?)` mounts the board. Options are `game` (default `newGame()`), `label` (the board's accessible name), `navigation`, `style`, `view`, `coordinates` (default `true`) and `background`. Size and mode come from the game.
- **What the board shows follows the game's mode:**
  - **Play mode:** just the board and, unless `navigation` is `false`, ← Move N → under it. While scoring, a click on a group moves it from alive to dead to seki and back.
  - **Review mode:** adds a sidebar with the mark and label tools, the move tree, a comment box, and Open and Save SGF. The sidebar sits beside the board, or under it when the container is narrower than about 760 px.
  - In both, one line under the board shows the count while scoring, the result once the game is over, or why a person's action was refused. There are no buttons for passing, resigning, scoring, new games or settings: pages add their own with the game functions, `show` and `configure`, as the examples do.
- `board.state` is the game shown, and `board.show(game)` shows another one.
- `board.onChange((state, { source, action }) => …)` is called after every change to the game shown: `source` is `'user'` for a person's action, which comes with the `action`, and `'api'` for `show`. Showing the game already shown does nothing. It returns a function that stops it.
- **Uncontrolled** (the default), the board applies a person's actions to its game itself.
- **Controlled:** `board.onIntent(handler)` hands each action a person takes on the board to the handler, and the board changes nothing itself. If the handler returns `{ ok: true, game }`, the board shows that game; if it returns a refusal, the board shows the reason under the board; if it returns nothing, it's handled, and the page calls `show` when it wants. There's one handler; `onIntent(null)` makes the board uncontrolled again.
  - The board's actions are `play` (clicks and the keyboard), `markGroup` (clicks while scoring), `goToMove`, `nextMove` and `previousMove` (navigation and the move tree), `markPoint`, `labelPoint` and `clearMark` (the review tools), `setComment` (the comment box) and `openSgf` (Open SGF). Save SGF only reads the game with `saveSgf(board.state)`.
- `background` is `'dark'` (charcoal, the default), `'light'` (warm off-white), or `'transparent'`. With `'transparent'`, the page shows through and Goban picks light or dark coordinate text from the solid CSS colours behind the board. After a page theme change, call `configure({ background: 'transparent' })` to read them again. Coordinate contrast is not inferred from images or gradients.
- `style: 'realistic'` path-traces the board with WebGL2 in a warm, softly lit room. `'classic'` (the default) draws the photographed artwork with Canvas 2D. `view` is `'top'` (the default, framed like the classic board) or `'seated'` (a player's angle, 4:3). The realistic style needs WebGL2 with float colour buffers; without them the board falls back to classic.
  - **Refining:** after each change its image looks clean within about a second, then keeps refining for several more seconds, using the GPU. Only the area around a played or previewed stone is redrawn.
  - **Frame budget:** where the browser offers GPU timer queries, each frame does a measured amount of GPU work. That's about 12 ms while the pointer moves or a stone was just played, so frames stay at 60 fps, and about 20 ms otherwise, so the image finishes sooner. Boards on the same page share that budget. Without timer queries, the board steers by frame intervals instead.
- `board.configure(changes)` changes any of `style`, `view`, `coordinates`, `background`, `stats`, `navigation`, and `sound` in place, keeping the game, hover, and keyboard focus. Focus in navigation that's being hidden moves to the board. It resolves to the settings in use. `board.style`, `board.view`, and `board.coordinates` report the current settings.
  - `stats: true` shows the realistic style's frame rate and sampling progress in a caption under the board.
  - `sound: true` plays a placement sound for every stone placed. The clip loads the first time it's turned on.
  - Both start off and can only be set through `configure`.
- `board.destroy()` removes the board, its listeners, and any WebGL context.

The [Lean reference checks](verify/README.md) are separate from the browser runtime. See the [public-file compatibility checks](SGF-CORPUS.md) for how SGF files from the wild open.

Goban draws at the display’s pixel density up to 2,048 backing pixels wide. It loads lossless 240 px stone sprites only when a stone would outgrow the standard 120 px sprite. The wood uses the same full-resolution artwork at every size.

See [rendering benchmarks](BENCHMARK.md) for measured draw times, artwork size, and optimization candidates.

## Checks

Run `just` to list recipes. Run `just check` to build and check the Lean reference and the TypeScript types, then `just test` for the Node tests, which compare with the Lean reference and so need it built. The [GitHub workflow](.github/workflows/verify.yml) runs both, in that order, on pull requests and pushes to `main`. Put the Lean version pinned in `verify/lean-toolchain` on your PATH first. For TypeScript alone, use `just typecheck`.

For browser checks, leave `just serve` running in a separate terminal. With Chrome and `playwright-cli` installed, run:

```sh
just browser-open
just browser-test                         # Run the full suite
just browser-test sgf-board               # Or run one check
just browser-close
```

### Simulate a phone

Open the Play example in Chrome DevTools and toggle the device toolbar. Set the viewport to **390 × 844**, use **3× DPR** and touch input, then try portrait and landscape. In the Performance and Network panels, set **4× CPU slowdown** and a throttled network with cache disabled for a cold reload.

`just browser-test phone` automates this with touch placement, rotation, and reset. It uses 150 ms latency and 1.6 Mbps download throughput. Chrome emulation does not reproduce a phone’s GPU, thermal limits, or iOS Safari; check those on a real device.
