# Controlled boards

By default a board applies what people do on it itself: a click plays a stone. A **controlled** board doesn't. It hands you each action, and shows whatever you decide.

Use a controlled board when something other than the board decides what happens: a server that checks moves, an online game where it might not be this person's turn, or an app that keeps the game in its own state.

## Take control

Pass a handler to `onIntent`. It receives an [`Action`](../api/type-aliases/Action.md), such as `{ type: 'play', point: { x: 3, y: 3 } }`.

```js
import { apply } from '@kiranpg/goban';

board.onIntent(action => apply(board.state, action));
```

What the handler returns decides what the board does:

| The handler returns | The board |
|---|---|
| An ok result | Shows the game in it. |
| A refusal | Shows the refusal's message under the board and changes nothing. |
| Nothing, or a promise | Changes nothing. You can show a game later with `board.show`, so an `async` handler works too. |

The example above behaves exactly like an uncontrolled board. Its point is that you can change it.

## Refusals

Controlled or not, the board shows a refused move's message under the board. To hear about refusals too, for example to show them in your own UI, use `onRefusal`. It gets the refusal's `code` and `message`, and the action that was refused:

```js
const stop = board.onRefusal((error, { action }) => {
  toast(error.message);
});
```

It fires for refusals the game rules make on an uncontrolled board, and for refusals your intent handler returns. It doesn't fire when the handler returns nothing. To show the message only in your own UI, hide the built-in one with CSS: `.goban-message { display: none; }`.

## Examples

Ignore clicks when it isn't this person's turn:

```js
board.onIntent(action => {
  if (action.type === 'play' && board.state.toPlay !== myColor) return;
  return apply(board.state, action);
});
```

Send moves to a server and show the ones it accepts. The server sends every accepted action to each player, and each page applies it:

```js
import { apply } from '@kiranpg/goban';

board.onIntent(action => {
  socket.send(JSON.stringify(action));
  // Return nothing: the board waits for the server.
});

socket.addEventListener('message', event => {
  const result = apply(board.state, JSON.parse(event.data));
  if (result.ok) board.show(result.game);
});
```

Actions are plain JSON, so they're what to send. SGF files open as finished records, not games to play on; see [Store and send a game](./games.md#store-and-send-a-game).

## Give control back

`onIntent(null)` makes the board uncontrolled again. A board has one handler at a time; setting a new one replaces the old.

## onChange and onIntent

They do different jobs, and you can use both.

- `onIntent` is asked **before** a change, and only for what people do on the board.
- `onChange` is told **after** every change. Its event's `source` is `'user'` for a person's input and `'api'` for `board.show`. For user changes it also includes the `action`.

```js
const stop = board.onChange((game, { source, action }) => {
  console.log(source, action?.type, game.moveNumber);
});

stop(); // stops listening
```

Showing the game that's already shown does nothing and doesn't call `onChange`.
