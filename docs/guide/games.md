# Games as values

A game in Goban is a value: frozen, plain data. Nothing changes it. Every game function takes a game and returns a [`Result`](../api/type-aliases/Result.md): either a new game, or a refusal that says why not.

```js
import { newGame, play } from '@kiranpg/goban';

const game = newGame({ size: 9 });
const result = play(game, { x: 2, y: 2 });

if (result.ok) {
  console.log(result.game.moveNumber); // 1
  console.log(game.moveNumber);        // still 0: the old value is untouched
} else {
  console.log(result.error.code, result.error.message);
}
```

Because values never change, you can keep any of them: for undo, to compare positions, or to try a move without committing to it.

## Points

Points are zero-based `{ x, y }` from the top-left corner. On a 19×19 board, `{ x: 0, y: 0 }` is the top-left corner and `{ x: 18, y: 18 }` the bottom-right.

## What a game holds

The most useful fields of a [`Game`](../api/interfaces/Game.md):

| Field | What it is |
|---|---|
| `size`, `rules`, `komi`, `mode` | How the game was set up |
| `stones` | Every stone on the board at the move being viewed, as `{ x, y, color }` |
| `toPlay` | `'black'` or `'white'` |
| `moveNumber` | Moves and passes from the start to the move being viewed |
| `lastMove` | The move that led here, or `null` at the start |
| `prisoners` | Stones each side has captured |
| `phase` | `'playing'`, `'scoring'` after two passes in a row, or `'over'` |
| `score` | The count while scoring and once the game is over; `null` while playing |
| `current` | The move being viewed: its ID, its parent and children, and its marks and comment |
| `moves` | Every move in the record, variations included |

`JSON.stringify(game)` gives exactly these fields.

## Only real games are accepted

Only values made by Goban's own functions count as games. A copy, or an object rebuilt from JSON, throws a `TypeError` when you pass it to a game function.

## Store and send a game

To keep a game going somewhere else, or later, store the moves that change it, as online servers do. Every function that changes a game has an [action](../api/type-aliases/Action.md) form, actions are plain JSON, and [`apply`](../api/functions/apply.md) plays them back.

Store only the moves: the actions that change the game, made in play mode. They're `play`, `pass`, `resign`, `markGroup`, `acceptScore` and `resumePlay`. In play mode they all happen at the latest move, so they replay in order. Start the game in play mode too: a game started in review mode isn't live, so moves made in review at its end become part of it without being stored. Moving through the game, switching modes, review's variations, marks and comments belong to whoever is looking, and `goToMove` names a move by an ID that only this value's game knows.

```js
import { apply, newGame } from '@kiranpg/goban';

const MOVES = new Set(['play', 'pass', 'resign', 'markGroup', 'acceptScore', 'resumePlay']);
const options = { size: 19 };     // play mode, the default
const actions = [];               // store or send these, with the options, as JSON

let game = newGame(options);
function act(action) {
  const changesGame = game.mode === 'play' && MOVES.has(action.type);
  const result = apply(game, action);
  if (result.ok) {
    game = result.game;
    if (changesGame) actions.push(action);
  }
  return result;
}

// Later, or on another machine: the same game, ready to go on.
let again = newGame(options);
for (const action of actions) {
  const result = apply(again, action);
  if (!result.ok) throw new Error(`Stored game doesn't replay: ${result.error.message}`);
  again = result.game;
}
```

Replayed, the game has the same main line, position, phase and result. Review's variations, marks and comments aren't in it, and move IDs are new, so don't store them.

SGF is for finished records. [`saveSgf`](../api/functions/saveSgf.md) writes a game out for other Go programs, and [`openSgf`](../api/functions/openSgf.md) opens a file to review, never to carry on in play mode.

## Refusals

A refusal is something a correct caller can run into, such as playing on an occupied point. Every refusal has a `code` to branch on and a `message` you can show people. Some also say where: a `point`, a `move`, or a position in a file.

| Code | When |
|---|---|
| `occupied` | The point already has a stone. |
| `suicide` | The stone would have no liberties and capture nothing. |
| `ko` | The move would retake a ko straight away. |
| `off-board` | The point isn't on the board. |
| `game-over` | The game has ended. |
| `scoring` | Moves wait while the count is being agreed. |
| `not-scoring` | A scoring function was called while the game was still being played. |
| `not-at-latest-move` | In play mode, moves are played only at the latest move of the main line. Ending a game works only there, in either mode. |
| `not-a-group` | `markGroup` was given an empty point. |
| `not-in-review` | Marks, labels, and comments need review mode. |
| `live-game` | In review mode, a change at the latest move of a game that has been in play mode. Switch to play mode to go on from there. |
| `finished-record` | A game opened from a file is a finished record: switching it to play mode, or changing its result, is refused. |
| `unknown-move` | `goToMove` was given an ID that isn't in this game. |
| `invalid-sgf` | The text isn't an SGF record. `at` is where it stopped making sense. |
| `unplayable-sgf` | The file holds a move the rules don't allow. `move` says which. |
| `invalid-action` | `apply` was given an action it can't use. |

A programmer error, such as a point that isn't made of integers, throws instead of returning a refusal.

## The functions

| To | Use |
|---|---|
| Start a game | `newGame` |
| Play | `play`, `pass`, `resign` |
| Move through the record | `goToMove`, `nextMove`, `previousMove` |
| Annotate (review mode) | `markPoint`, `labelPoint`, `clearMark`, `setComment` |
| Score | `markGroup`, `acceptScore`, `resumePlay` |
| Switch mode | `setMode` |
| Read and write files | `openSgf`, `saveSgf` |
| Call any of them from data | `apply` |

## Actions

Every function that takes a game also exists as data: an [`Action`](../api/type-aliases/Action.md). `apply` calls the function an action names.

```js
import { apply } from '@kiranpg/goban';

apply(game, { type: 'play', point: { x: 3, y: 3 } });
apply(game, { type: 'pass' });
apply(game, { type: 'markPoint', point: { x: 3, y: 3 }, shape: 'triangle' });
```

Actions are what the board hands you when it's [controlled](./controlled.md), and they're a convenient format for agents, logs, and network messages.
