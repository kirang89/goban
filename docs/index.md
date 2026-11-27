# Goban documentation

Goban is a Go board for web pages. People can play games on it, review them, and read and write SGF files. It has no dependencies and no build step.

It comes in two parts that you can use together or apart:

- **The board** draws a game and turns clicks and key presses into moves. It runs in the browser.
- **The game core** is a set of pure functions over immutable game values. It runs anywhere JavaScript does, including Node, so agents and servers can play by the rules without a board.

## Guides

1. [Getting started](./guide/getting-started.md): install Goban and draw your first board.
2. [The board](./guide/board.md): options, styles, views, and changing settings later.
3. [Games as values](./guide/games.md): how game values and the functions over them work, and what a refusal looks like.
4. [Controlled boards](./guide/controlled.md): decide yourself what happens when someone plays.
5. [SGF files](./guide/sgf.md): open, save, and review game records.
6. [Scoring](./guide/scoring.md): end a game, mark dead groups, and agree on the count.
7. [Without a board](./guide/without-a-board.md): use the game core in Node, in agents, and on servers.
8. [How it's checked](./guide/verification.md): the Lean proofs and TLA+ models behind the rules.

The [API reference](./api/index.md) lists every function, type, and field.

To see Goban running, try the [demo](https://kirang89.github.io/goban/demo).
