# Goban

A dependency-free browser renderer for a straight, wood-grain Go board with slate and shell stones. It supports 9×9, 13×13, and 19×19 boards.

## Try it

From this directory:

```sh
python3 -m http.server 8768 --bind 127.0.0.1
```

- [Two-player game](http://127.0.0.1:8768/examples/two-player.html): click, tap, or use the arrow keys and Enter to play. Select **New game** to reset the board.
- [Annotated review](http://127.0.0.1:8768/examples/review.html): step through positions and switch branches. The board itself is read-only.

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

- `createBoard` loads the artwork, adds a canvas to the container, and shows an empty 19×19 board. Options are `coordinates`, `onIntersection`, and `label` (accessible name).
- `render(frame)` synchronously replaces the whole frame. Only `size` is required. Points are zero-based from the top-left. `marks` accepts circles, triangles, squares, crosses, selection dots, and text labels. An explicit mark takes precedence over `lastMove` at the same point.
- `onIntersection` reports any selected intersection, occupied or empty. It never changes the stones. Omit the callback for a diagram, or set `interactive: false` on a frame to temporarily turn off input. `preview` sets the ghost stone color on empty points.
- `destroy()` removes the board and its listeners.

Types are in [`src/index.d.mts`](src/index.d.mts). Go rules, SGF parsing, and navigation are not part of the renderer. See [API design](API-DESIGN.md) for how a future SGF adapter can feed it frames.

See [rendering benchmarks](BENCHMARK.md) for measured draw times, artwork size, and optimization candidates.

## Checks

With the example server running:

```sh
playwright-cli -s=goban open --browser=chrome
for check in browser hover touch examples phone; do
  playwright-cli -s=goban run-code "async page => { $(<test/$check.js) }"
done
npx --yes --package typescript@5.9.3 tsc --noEmit --strict --module nodenext test/types.mts
```

### Simulate a phone

Open the two-player game in Chrome DevTools and toggle the device toolbar. Set the viewport to **390 × 844**, use **3× DPR** and touch input, then try portrait and landscape. In the Performance and Network panels, set **4× CPU slowdown** and a throttled network with cache disabled for a cold reload.

The `phone` check above automates this with touch placement, rotation, and reset. It uses 150 ms latency and 1.6 Mbps download throughput. Chrome emulation does not reproduce a phone’s GPU, thermal limits, or iOS Safari; check those on a real device.
