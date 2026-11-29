# The board

`createBoard(container, options)` draws a game into an element and returns a [`Board`](../api/interfaces/Board.md) once it's ready.

```js
import { createBoard, newGame } from '@kiranpg/goban';

const board = await createBoard(document.querySelector('#board'), {
  game: newGame({ size: 13 }),
  style: 'realistic',
  background: 'light',
  label: 'Practice board',
});
```

## Options

Every option is optional.

| Option | Default | What it does |
|---|---|---|
| `game` | `newGame()` | The game to show first. Its size and mode come with it. |
| `style` | `'classic'` | `'classic'` or `'realistic'`. See [Styles](#styles). |
| `view` | `'top'` | `'top'` or `'seated'`. Only the realistic style uses it. |
| `background` | `'dark'` | `'dark'`, `'light'`, or `'transparent'`. |
| `coordinates` | `true` | Shows coordinate labels around the board. |
| `navigation` | `true` | Shows previous and next buttons and the move number under the board. |
| `label` | `'Go board'` | The board's accessible name, read by screen readers. |
| `sound` | `false` | Plays a stone sound for every stone placed. The sound loads before the board is ready. |
| `stats` | `false` | Shows the realistic style's frame rate and sampling progress under the board. |

`createBoard` throws a `TypeError` for an option it doesn't know, so a typo doesn't fail silently.

## Styles

- **Classic** draws the board from photographed artwork with Canvas 2D. It's light and works everywhere.
- **Realistic** path-traces the board in a softly lit room with WebGL2. It can be seen from above (`view: 'top'`) or from a player's seat (`view: 'seated'`). Its board has the proportions of a real Japanese table board, so it's slightly taller than it is wide.

Where WebGL2 isn't available, a realistic board falls back to classic. `configure` tells you which style is actually in use.

A realistic board fills whatever height its container gives it. The board keeps its framing, centred, and the table reaches every edge. For a full-screen table, give the container a height:

```js
container.style.height = '100vh';
const board = await createBoard(container, { style: 'realistic', view: 'seated', navigation: false });
```

Without a set height, a realistic board takes its usual shape: 4:3 seated, or nearly square from the top. The classic style always takes the shape of its artwork.

## Backgrounds

`background` sets what's drawn around the board.

- `'dark'` and `'light'` frame the classic board, and put the realistic board on a walnut or linen table.
- `'transparent'` draws only the board, so it sits directly on your page.

## Change settings later

`configure` changes any setting in place. The game, hover, and keyboard focus stay as they were.

```js
const settings = await board.configure({ style: 'realistic', view: 'seated' });
console.log(settings.style); // 'classic' if WebGL2 wasn't available
```

It takes the same settings as `createBoard`, apart from `game` and `label`. Turning `sound` on loads the sound the first time.

## Play mode and review mode

What the board shows around itself follows the [mode](../api/type-aliases/Mode.md) of the game it shows:

- **Play mode** is a live game: the board, with navigation underneath. Moves are played at the latest move only.
- **Review mode** adds a sidebar with mark tools, the move tree, a comment box, and Open and Save SGF buttons. Playing at an earlier move starts a variation.

A game that has been in play mode is **live**. You can review a live game at any time, including in the middle of it, and try moves from any earlier move. They become variations. The live game's latest move belongs to play mode, though. In review, these are refused with `live-game`, so moves tried out never become part of the game:

- playing or passing at the latest move, which also means you can't try a move from the current position itself (go back one move and try from there);
- resigning, accepting the count, or marking groups at the latest move;
- resuming play at the latest move.

Switching back to play mode goes to the latest move of the main line, and play carries on from there.

Games made in review mode with `newGame({ mode: 'review' })` aren't live until they're switched to play mode. A game opened from a file is a finished record: it stays in review mode and keeps its result. Switching it to play, resigning, accepting a count, and taking the result back are refused with `finished-record`.

To switch, show a game in the other mode:

```js
import { setMode } from '@kiranpg/goban';

const result = setMode(board.state, 'review');
if (result.ok) board.show(result.game);
```

On narrow containers the review sidebar moves under the board. The layout follows the container's width, not the window's.

## Keyboard

- When the board has focus, the arrow keys move a cursor over the points, and Enter or Space plays at the cursor.
- With navigation shown, the left and right arrow keys step back and forward through the moves, unless a text field or the board itself is using them.

## Read the board's state

- `board.state` is the game currently shown.
- `board.settings` holds every current setting: `style`, `view`, `coordinates`, `background`, `navigation`, `sound`, and `stats`. It's a snapshot; change settings with `configure`.
- `board.style`, `board.view`, and `board.coordinates` are shortcuts for the most used ones.

## Remove a board

`board.destroy()` removes the board, stops its listeners, and frees its drawing resources. Call it when you take the board off the page, particularly in single-page apps, where browsers limit how many WebGL contexts can be open at once.
