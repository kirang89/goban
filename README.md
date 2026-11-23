# Goban

A dependency-free Go board for the browser. Create one and people can play, review, and annotate games on it with its own controls: legal play, moves and variations, marks and labels, comments, and SGF files. It draws a straight-grained wooden board with slate and shell stones, as photographed artwork or path-traced in WebGL, at 9×9, 13×13, or 19×19.

## Try it

From the repo root, run `just serve` to start the local server. If you don't have `just`, run `python3 -m http.server 8768 --bind 127.0.0.1` instead.

Open the [examples gallery](http://127.0.0.1:8768/examples/) and pick a tab in the sidebar. Switching tabs keeps each demo’s state.

- [Board](http://127.0.0.1:8768/examples/#board): the whole page is one `createBoard` call. Click, tap, or use the arrow keys and Enter to play. Use the controls beside the board, or under it on narrow screens:
  - **Pass**, **Resign**, and **New game** at 19×19, 13×13 or 9×9, with Japanese (territory) or Chinese (area) rules and komi (6.5 or 7.5 by default, adjustable). Under Chinese rules White also gets a point per handicap stone in opened handicap games.
  - **Opened games:** a file's result (`RE`) shows at its last move, with its count when the file has territory (`TB`/`TW`). Earlier moves stay open for trying variations.
  - **Scoring:** two passes in a row start it. Click a group to mark it dead, or an empty area to count it for neither side, for dame or the eyes of a seki group under Japanese rules. Then **Accept score** ends the game, saving the result, komi, rules and territory to the SGF, or **Resume play** goes back. The board shows each side's territory as small squares.
  - **Undo** and **Redo**, or Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Ctrl+Y), reverse edits: added moves, marks and comments. Moving around the record isn't an edit. New game and Open SGF start a fresh history.
  - The **Tool** row places circle, triangle, square, cross, dot and letter marks instead of stones. Click a mark again to take it off.
  - **Moves** shows the game tree. Select any move to go there, and play from an earlier move to start a variation. ← and → step through moves.
  - **Comment** saves a note on the current move.
  - **Open SGF** and **Save SGF** read and write files. An untouched file saves byte for byte.
  - **Renderer**, **View**, **Background**, **Coordinates** and **FPS** change how the board looks.
  - **Stone sound** (off by default) plays a placement sound for every stone placed, whether a person or code played it. It's a setting for the person at the board only; there is no API for it. The clip is take 1 from [GoStoneSounds by billhails2](https://freesound.org/people/billhails2/sounds/588317/) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)), and it loads only once the switch is turned on.
- [Agent API](http://127.0.0.1:8768/examples/#agent): code drives the same board with `board.act()`, reads it with `board.getState()`, and follows every change, a person's or its own, with `board.onChange()`.

## API

```js
import { createBoard } from './src/index.mjs';

const board = await createBoard(document.querySelector('#board'));
// Optional: createBoard(container, { size: 13, label: 'Club game', style: 'realistic', view: 'seated', coordinates: false, background: 'light' })
```

That's all a page needs: the board handles everything else through its own controls.

- `createBoard(container, options?)` mounts the board and its controls in the container. Options are `size` (9, 13, or 19, default 19), `label` (the board's accessible name), `style`, `view`, `coordinates` (default `true`), and `background`. The controls sit beside the board, or under it when the container is narrower than about 760 px.
- `background` is `'dark'` (charcoal, the default), `'light'` (warm off-white), or `'transparent'`. With `'transparent'`, the page shows through and Goban picks light or dark coordinate text from the solid CSS colours behind the board. After a page theme change, call `configure({ background: 'transparent' })` to read them again. Coordinate contrast is not inferred from images or gradients.
- `style: 'realistic'` path-traces the board with WebGL2 in a warm, softly lit room. `'classic'` (the default) draws the photographed artwork with Canvas 2D. `view` is `'top'` (the default, framed like the classic board) or `'seated'` (a player's angle, 4:3). The realistic style needs WebGL2 with float colour buffers; without them the board falls back to classic.
  - **Refining:** after each change its image looks clean within about a second, then keeps refining for several more seconds, using the GPU. Only the area around a played or previewed stone is redrawn.
  - **Frame budget:** where the browser offers GPU timer queries, each frame does a measured amount of GPU work. That's about 12 ms while the pointer moves or a stone was just played, so frames stay at 60 fps, and about 20 ms otherwise, so the image finishes sooner. Boards on the same page share that budget. Without timer queries, the board steers by frame intervals instead.
- `board.configure(changes)` changes any of `style`, `view`, `coordinates`, `background`, and `stats` in place, keeping the game, hover, and keyboard focus. It resolves to the settings in use. `stats: true` shows the realistic style's frame rate and sampling progress in a caption under the board, and can only be set through `configure`. `board.style`, `board.view`, and `board.coordinates` report the current settings.
- `board.destroy()` removes the board, its controls, its listeners, and any WebGL context.

### For agents and code

Code uses the same board as people: no second mode, and no way to reach a state a person couldn't.

```js
board.act({ type: 'play', at: { x: 3, y: 3 } });          // { ok: true, state }
board.act({ type: 'play', at: { x: 3, y: 3 } });          // { ok: false, error: 'occupied', state }
board.act({ type: 'mark', at: { x: 3, y: 3 }, kind: 'triangle' });
const { sgf } = board.act({ type: 'saveSgf' });

const state = board.getState();   // frozen: size, stones, next, captures, lastMove, moveNumber, node, tree
const stop = board.onChange(({ action, state, source }) => {
  if (source === 'user' && action.type === 'play') respondTo(state);   // 'user' for people, 'api' for act
});
```

- `board.act(action)` does what the matching control does, through the same code path, and the board's panels update to match.
- **Actions:**
  - play and pass: `{ type: 'play', at }`, `{ type: 'pass' }`
  - new game: `{ type: 'newGame', size? }`
  - navigation: `{ type: 'previous' }`, `{ type: 'next' }`, `{ type: 'goTo', node }`
  - marks: `{ type: 'mark', at, kind }`, `{ type: 'label', at, text }`, `{ type: 'unmark', at }`
  - comments: `{ type: 'comment', text }`
  - files: `{ type: 'loadSgf', text }` (a string or bytes), `{ type: 'saveSgf' }`, which returns the SGF text
  - game end: `{ type: 'resign' }`, `{ type: 'toggleDead', at }` (while scoring), `{ type: 'acceptScore' }`, `{ type: 'resumePlay' }`, and `newGame` also takes `rules` (`'japanese'` or `'chinese'`) and `komi`
- **Rejected actions** change nothing and give a reason: `occupied`, `suicide`, `ko`, `out-of-bounds`, `unknown-node`, `invalid-sgf`, `unreplayable-sgf`, `game-over`, `scoring`, `not-scoring`, `invalid-komi`, and others.
- `board.getState()` returns a frozen, JSON-serializable snapshot:
  - `size`, `stones`, `next`, `captures`, `lastMove` and `moveNumber`
  - `node`: the current node's `id`, `parentId`, `children`, `marks` and `comment`
  - `tree`: every node's `id`, `parentId` and `move`
  - `rules` and `komi`, and `phase`: `'play'`, `'scoring'` after two passes, or `'ended'`
  - `score` while scoring and after the game: points for each side (komi included for White, `null` after resignation), the `result` as SGF writes it (`'B+3.5'`, `'W+R'`, `'0'`), territory, dead stones and neutral points
- `board.onChange(listener)` is called after every change, by a person or by `act`, with the action, the new state, and its `source`. It returns a function that stops it. A person's undo and redo arrive as `{ type: 'undo' }` and `{ type: 'redo' }` with source `user`. `act` doesn't accept them: undo and redo are the board's own controls.

Types are in [`src/index.d.mts`](src/index.d.mts). Points are zero-based from the top-left. For code that needs no board on screen, the rules engine and SGF module below work on their own.

### SGF files

**Open SGF** and **Save SGF** on the board, or the `loadSgf` and `saveSgf` actions, cover most needs:
- **Saving:** saves the whole document, including every variation and properties the board can't display. An untouched file saves byte for byte.
- **Edits:** adding moves, marks, or comments formats the file again as UTF-8, and if the file declared another encoding, the export updates that declaration.
- **Bad files:** a malformed file, or one that can't be played through, is refused with a reason, and the open game stays.

To work with SGF without a board:

```js
import { parseSgf, replaySgf } from './src/sgf.mjs';

const record = parseSgf(new Uint8Array(await file.arrayBuffer()));
const bytes = record.toBytes(); // works even when strict replay is unavailable
const game = replaySgf(record);
const { state, marks, comment } = game.getNode();
```

`parseSgf` accepts bytes or decoded text. It retains collections, empty nodes, and properties the game does not interpret. For byte input it uses a BOM or the first root’s encoding declaration when present; otherwise it tries UTF-8, then Windows-1252. If the declaration names an unknown encoding or does not fit the bytes, it falls back the same way instead of failing. `document.decoding` reports the encoding used, the declared one, and whether it fell back;  `replaySgf` supports one 9×9, 13×13, or 19×19 Go game and uses Goban’s strict rules. If it cannot project the record, it throws `SgfReplayError` without changing the document. `importSgf` remains shorthand for parsing and replaying in one call. See the [public-file compatibility checks](SGF-CORPUS.md).

### Game rules without a board

```js
import { createGame, IllegalMoveError } from './src/game.mjs';

const game = createGame({ size: 19 });
try {
  game.play({ x: 3, y: 3 });
} catch (error) {
  if (!(error instanceof IllegalMoveError)) throw error;
  console.warn(error.reason);
}

const { size, stones, next, lastMove } = game.getState();
```

Use `game.pass()` to pass. The game uses simple ko, disallows suicide, and counts captures. It does not score or end the game after two passes. Snapshots are frozen and serializable. For review, `game.getNode()` returns the current node with its stable ID, parent, child IDs, and state. Use `previous()`, `next(childId?)`, or `goTo(id)` to move the cursor. `next()` follows the first child. Play from a past node to add a variation, or replay an existing move to follow its existing child. The [Lean reference checks](verify/README.md) are separate from the browser runtime. See [API design](API-DESIGN.md) for how the board, the rules engine, and the SGF module fit together.

Goban draws at the display’s pixel density up to 2,048 backing pixels wide. It loads lossless 240 px stone sprites only when a stone would outgrow the standard 120 px sprite. The wood uses the same full-resolution artwork at every size.

See [rendering benchmarks](BENCHMARK.md) for measured draw times, artwork size, and optimization candidates.

## Checks

Run `just` to list recipes. Run `just check` for Lean, TypeScript, and Node tests. The [GitHub workflow](.github/workflows/verify.yml) runs that same command on pushes and pull requests. Put the Lean version pinned in `verify/lean-toolchain` on your PATH first. For TypeScript alone, use `just typecheck`.

For browser checks, leave `just serve` running in a separate terminal. With Chrome and `playwright-cli` installed, run:

```sh
just browser-open
just browser-test                         # Run the full suite
just browser-test sgf-board               # Or run one check
just browser-close
```

### Simulate a phone

Open the Board example in Chrome DevTools and toggle the device toolbar. Set the viewport to **390 × 844**, use **3× DPR** and touch input, then try portrait and landscape. In the Performance and Network panels, set **4× CPU slowdown** and a throttled network with cache disabled for a cold reload.

`just browser-test phone` automates this with touch placement, rotation, and reset. It uses 150 ms latency and 1.6 Mbps download throughput. Chrome emulation does not reproduce a phone’s GPU, thermal limits, or iOS Safari; check those on a real device.
