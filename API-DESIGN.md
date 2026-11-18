# Goban renderer: v1 design

Goban draws a position and reports interactions. The app owns the position, Go rules, scoring, and game navigation. An SGF adapter can later convert each game node to the same input. The renderer must be able to show a position without knowing whether it came from legal play, an SGF setup node, or a puzzle editor.

## Small API

```js
const board = await createBoard(container, {
  coordinates: true,
  onIntersection(point) {
    // Update app state, then call board.render() with the next frame.
  },
});

board.render({
  size: 19,
  stones: [{ x: 3, y: 3, color: 'black' }],
  preview: 'white',
  lastMove: { x: 3, y: 3 },
  marks: [{ at: { x: 15, y: 15 }, kind: 'label', text: 'A' }],
});

board.destroy();
```

`render` replaces the whole frame. Omit a field to clear it; do not issue “add stone” or “remove mark” commands. That makes backward navigation and branch switches independent of what was drawn before. An absent `preview` shows no ghost stone. The callback is optional; a board without it is read-only. A frame can also disable input with `interactive: false`. Report occupied intersections too: a reviewing app may want to inspect a group even though an app playing Go would reject the move. Keep preview, keyboard focus, and last move visually distinct.

Use zero-based `{x, y}` points from the upper-left, matching the axes used by SGF point notation without exposing its encoding. Use sparse stone objects at the boundary; convert to an indexed array internally if needed. Use standard square sizes first (9, 13, 19); if we support rectangular boards, use `size: { columns, rows }` without changing point notation.

## What the board needs to draw

| Area | First release | Follow-up |
| --- | --- | --- |
| Board | Responsive, straight grid; 9×9, 13×13, 19×19; hoshi; optional Go coordinates (skip I) | Nonstandard and rectangular sizes; crop to a region without renumbering coordinates |
| Stones | Black slate and white shell; setup and played stones use the same shape; last-move marker | Dead-stone dimming; ownership and territory overlays supplied by the app |
| Play | Click/tap and keyboard selection; visible focus; optional ghost stone on open points; intersection callback | App-supplied candidate points or custom preview state if a real use case needs it |
| Review | Read-only frames; circle, triangle, square, cross, selection, and text labels; legible on either stone color or bare wood | Lines and arrows, point dimming and masks, and visual treatment for variations and analysis |

Draw stones over the grid and annotations over stones. Keep the latest move visible when possible, but let an explicit mark at the same point take precedence. Use the same selection mapping for pointer, touch, and keyboard. Announce focused coordinates and occupancy for keyboard/screen-reader users; never depend on color alone for focus or the last move.

## How future SGF review fits

The [SGF FF[4] property list](https://www.red-bean.com/sgf/properties.html) is a useful inventory, not the API. `B`/`W` and `AB`/`AW`/`AE` resolve to stones in a frame. `CR`, `TR`, `SQ`, `MA`, `SL`, and `LB` map directly to point marks. Later, `LN`/`AR` become segments, `DD` becomes dimmed points, and `VW` needs a visibility mask (not just a rectangular crop). Move numbers and variation letters can start as text labels. Pass has no intersection: omit `lastMove` and let the app show pass in its controls.

Keep comments, player information, turns, captures, clocks, variation trees, scoring logic, and SGF parsing out of the renderer. They belong to the host app or a later adapter. Ownership or territory itself can still be drawn as a board overlay once the app supplies it.

## Acceptance examples

- **Play:** A click emits the correct point at desktop and mobile widths. The app can accept or reject it. Re-rendering after a capture removes the affected stones.
- **Review:** Draw one annotated frame, then a frame from a different branch. No stone, label, or last-move marker from the first frame remains unless the second frame includes it.
- **Diagram:** Mount without a callback and show a setup position. Clicking it does not place a stone.
