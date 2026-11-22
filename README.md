# Goban

A dependency-free browser renderer for a straight, wood-grain Go board with slate and shell stones. It supports 9×9, 13×13, and 19×19 boards.

## Try it

From the repo root, run `just serve` to start the local server. If you don't have `just`, run `python3 -m http.server 8768 --bind 127.0.0.1` instead.

Open the [examples gallery](http://127.0.0.1:8768/examples/) and pick a tab in the sidebar. Switching tabs keeps each demo’s state. Every demo has the same board controls: **Renderer** (classic artwork or WebGL), **View** (WebGL's top or seated camera), **Background**, **Coordinates**, and **FPS**. With WebGL, an **FPS** switch shows the frame rate under the board. Add `?renderer=webgl&camera=seated&background=light&coordinates=off&fps=off` to a demo's URL to open it that way. The two-player game shows its move graph on the right with Previous and Next under the board; play from an earlier move to start a variation. On narrow screens the side panel moves under the board.

- [Two-player game](http://127.0.0.1:8768/examples/#play): click, tap, or use the arrow keys and Enter to play. Select **New game** to reset the board or use **Background** to switch between charcoal, warm off-white, and transparent without resetting. Turn on **Stone sound** to hear legal placements. The clip is take 1 from [GoStoneSounds by billhails2](https://freesound.org/people/billhails2/sounds/588317/) ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)).
- [Annotated review](http://127.0.0.1:8768/examples/#review): step through moves or click a numbered stone in the move graph. Alternative lines split into separate rows. Use **Add variation** to try a move without losing the original line.
- [Size comparison](http://127.0.0.1:8768/examples/#scales): compare the same 19×19 position at 180, 300, 480, and 700 CSS pixels. The wider boards shrink to fit narrow screens.
- [Background comparison](http://127.0.0.1:8768/examples/#backgrounds): compare fine-grain charcoal and off-white with a transparent board on the page’s own texture. Use **Larger boards** for an 820 px desktop view.

## API

```js
import { createBoard } from './src/index.mjs';

const board = await createBoard(document.querySelector('#board'), {
  coordinates: true,
  onIntersection(point) {
    // Update app state, then render the new frame.
    console.log(point.x, point.y);
  },
});

board.render({
  size: 19,
  stones: [{ x: 3, y: 3, color: 'black' }],
  lastMove: { x: 3, y: 3 },
  preview: 'white',
});

// Later: board.destroy();
```

- `createBoard` loads the artwork, adds a canvas to the container, and shows an empty 19×19 board. Options are `coordinates`, `background`, `onIntersection`, and `label` (accessible name). Coordinates are drawn in the narrow margin around the wood.
- `render(frame)` synchronously replaces the whole frame. Only `size` is required. Points are zero-based from the top-left. `marks` accepts circles, triangles, squares, crosses, selection dots, and text labels. An explicit mark takes precedence over `lastMove` at the same point.
- `onIntersection` reports any selected intersection, occupied or empty. It never changes the stones. Omit the callback for a diagram, or set `interactive: false` on a frame to temporarily turn off input. `preview` sets the ghost stone color on empty points.
- Set `background: 'dark'` (charcoal, the default) or `'light'` (warm off-white) at creation. A frame can override it with `board.render({ ...frame, background: 'light' })`. A frame with no override uses the creation setting. With `'transparent'`, the page shows through and Goban picks light or dark coordinate text from the solid CSS colors behind the board. Call `render()` after a page theme change. Coordinate contrast is not inferred from images or gradients.
- Set `style: 'realistic'` at creation, or call `await board.configure({ style: 'realistic', view: 'seated' })`, to path-trace the board with WebGL2 in a warm, softly lit room. `style: 'classic'` (the default) draws the photographed artwork with Canvas 2D. `view` is `'top'` (the default, framed like the classic board) or `'seated'` (a player's angle, 4:3). `configure({ coordinates })` turns the coordinate labels on or off, and `configure({ stats: true })` shows the realistic style's frame rate and sampling progress in a caption under the board; stats can only be set through `configure`, and turning them on or off doesn't restart the image. `configure` changes any of the three in place, keeping the frame, hover, and keyboard focus, and resolves to the settings in use; `board.style`, `board.view`, and `board.coordinates` report the first three. The realistic style needs WebGL2 with float colour buffers; without them, `configure` and `createBoard` fall back to classic. After each change its image looks clean within about a second, then keeps refining, and using the GPU, for several more seconds. Only the area around a played or previewed stone is redrawn. Where the browser offers GPU timer queries, each frame does a measured amount of GPU work: about 12 ms while the pointer moves or a stone was just played, so frames stay at 60 fps, and about 20 ms otherwise, so the image finishes sooner. Boards on the same page share that budget. A frame traces part of the image when a full pass costs more, or several passes when it costs less. Without timer queries, it steers by frame intervals instead.
- `destroy()` removes the board and its listeners.

Types are in [`src/index.d.mts`](src/index.d.mts). Go rules, SGF parsing, and navigation are not part of the renderer.

### Open and save an SGF

In the [Annotated review tab](http://127.0.0.1:8768/examples/#review), choose **Open SGF** to read a local file or select an **Example SGF**. **Save SGF** downloads the whole document, including every variation, regardless of the selected move. Files stay in the browser.

Select any move on any branch, then choose **Add comment** or **Edit comment** under Position notes. **Save comment** updates the review; **Save SGF** downloads the updated record. **Cancel** discards the draft.

An untouched file downloads byte for byte. Adding a variation preserves the existing SGF properties, including ones the board cannot display. Edited files are formatted again as UTF-8; if the file declared another encoding, the export updates that declaration. A malformed upload leaves the current document open. If the document parses but cannot be replayed, the review shows why and still lets you save it.

```js
import { parseSgf, replaySgf } from './src/sgf.mjs';

const record = parseSgf(new Uint8Array(await file.arrayBuffer()));
const bytes = record.toBytes(); // works even when strict replay is unavailable
const game = replaySgf(record);
const { state, marks, comment } = game.getNode();
board.render({
  size: state.size,
  stones: state.stones,
  lastMove: state.lastMove?.kind === 'play' ? state.lastMove.point : undefined,
  marks,
  interactive: false,
});
commentElement.textContent = comment ?? '';
```

`parseSgf` accepts bytes or decoded text. It retains collections, empty nodes, and properties the game does not interpret. For byte input it uses a BOM or the first root’s encoding declaration when present; otherwise it tries UTF-8, then Windows-1252. If the declaration names an unknown encoding or does not fit the bytes, it falls back the same way instead of failing. `document.decoding` reports the encoding used, the declared one, and whether it fell back; the review demo says so when a file was read with a fallback. `replaySgf` supports one 9×9, 13×13, or 19×19 Go game and uses Goban’s strict rules. If it cannot project the record, it throws `SgfReplayError` without changing the document. `importSgf` remains shorthand for parsing and replaying in one call. See the [public-file compatibility checks](SGF-CORPUS.md).

### Local game rules and review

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
board.render({
  size, stones, preview: next,
  lastMove: lastMove?.kind === 'play' ? lastMove.point : undefined,
});
```

Use `game.pass()` to pass. The game uses simple ko, disallows suicide, and counts captures. It does not score or end the game after two passes. Snapshots are frozen and serializable. For review, `game.getNode()` returns the current node with its stable ID, parent, child IDs, and state. Use `previous()`, `next(childId?)`, or `goTo(id)` to move the cursor. `next()` follows the first child. Play from a past node to add a variation, or replay an existing move to follow its existing child. The [Lean reference checks](verify/README.md) are separate from the browser runtime. See [API design](API-DESIGN.md) for how a future SGF adapter can feed it frames.

Goban draws at the display’s pixel density up to 2,048 backing pixels wide. It loads lossless 240 px stone sprites only when a stone would outgrow the standard 120 px sprite. The wood uses the same full-resolution artwork at every size.

See [rendering benchmarks](BENCHMARK.md) for measured draw times, artwork size, and optimization candidates.

## Checks

Run `just` to list recipes. Run `just check` for Lean, TypeScript, and Node tests. The [GitHub workflow](.github/workflows/verify.yml) runs that same command on pushes and pull requests. Put the Lean version pinned in `verify/lean-toolchain` on your PATH first. For TypeScript alone, use `just typecheck`.

For browser checks, leave `just serve` running in a separate terminal. With Chrome and `playwright-cli` installed, run:

```sh
just browser-open
just browser-test                         # Run the full suite
just browser-test sgf-comments-browser    # Or run one check
just browser-close
```

### Simulate a phone

Open the two-player game in Chrome DevTools and toggle the device toolbar. Set the viewport to **390 × 844**, use **3× DPR** and touch input, then try portrait and landscape. In the Performance and Network panels, set **4× CPU slowdown** and a throttled network with cache disabled for a cold reload.

`just browser-test phone` automates this with touch placement, rotation, and reset. It uses 150 ms latency and 1.6 Mbps download throughput. Chrome emulation does not reproduce a phone’s GPU, thermal limits, or iOS Safari; check those on a real device.
