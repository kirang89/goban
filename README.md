# Goban

Goban is a Go board for web pages that lets people play games, review them, and read and write SGF files. It has no dependencies and no build step. The game logic is a set of pure functions over immutable values, so agents and servers can use it without a board.

**[Website](https://kirang89.github.io/goban/) · [Docs](https://kirang89.github.io/goban/docs/) · [Demo](https://kirang89.github.io/goban/demo)**

![The same 19×19 game drawn from above in both styles: classic on the left, realistic on the right](.github/readme-boards.jpg)

*The classic style (left) and the realistic style (right).*

## Features

- Play on 9×9, 13×13, or 19×19 boards with Japanese (territory) or Chinese (area) rules and adjustable komi.
- Score finished games by marking groups alive, dead, or seki.
- Review games with variations, a move tree, marks, labels, and comments.
- Open and save SGF files. An untouched UTF-8 file saves byte for byte, and other encodings such as GBK open too.
- Choose between two styles: classic, drawn from photographed artwork with Canvas 2D, or realistic, path-traced in a softly lit room with WebGL2. The realistic style can also be seen from a player's seat.
- Use the game functions on their own, in the browser or in Node, or hand the board's actions to your own code.
- Rules and scoring are checked against a reference model in Lean that comes with proofs.

## Setup

### Prerequisites

- A browser. The realistic style needs WebGL2 and falls back to the classic style without it.
- [npm](https://docs.npmjs.com/downloading-and-installing-node-js-and-npm) to install the package.
- For working from source: [Python 3](https://www.python.org/downloads/), or any static file server, to serve the examples, and [just](https://github.com/casey/just#installation) (optional) to run the project's recipes.

### Install from npm

```sh
npm install @kiranpg/goban
```

```js
import { createBoard, newGame } from '@kiranpg/goban';
```

The package ships the plain `src/` modules, so it works with any bundler, in Node, or from a CDN that serves files as they are, such as `https://cdn.jsdelivr.net/npm/@kiranpg/goban@0.1/src/index.mjs`.

### Install from source

```sh
git clone https://github.com/kirang89/goban.git
cd goban
just serve        # or: python3 -m http.server 8768
```

Open <http://127.0.0.1:8768/examples/>. If the example gallery appears, the setup works.

To use Goban in your own site, copy `src/` next to your page and import `src/index.mjs`.

## Usage

```js
import { createBoard, newGame, openSgf, saveSgf, play, apply } from '@kiranpg/goban';

// Draw a board for a new 19×19 game in play mode. People can play on it right away.
const board = await createBoard(document.querySelector('#board'));

// Make a different game: 9×9 under Chinese rules.
board.show(newGame({ size: 9, rules: 'chinese' }));

// Try a move without changing anything. Every function returns a new game or a typed refusal.
const result = play(board.state, { x: 2, y: 2 });
if (!result.ok) console.log(result.error.code);   // for example 'ko', 'occupied', or 'suicide'

// Follow every change, whether a person made it or your code did.
const stop = board.onChange((game, { source }) => console.log(source, game.moveNumber));

// Handle a person's actions yourself (a "controlled" board). The board shows what you return.
board.onIntent(action => apply(board.state, action));

// Open an SGF file, in review mode by default, and save the game back to SGF text.
const opened = openSgf(text);
if (opened.ok) board.show(opened.game);
const sgf = saveSgf(board.state);

// Change how the board looks without losing the game.
await board.configure({ style: 'realistic', view: 'seated', background: 'light' });
```

Points are zero-based `{ x, y }` from the top-left. The [docs](https://kirang89.github.io/goban/docs/) have a guide to each part and the full API reference. Every refusal code and game field is also typed in [`src/index.d.mts`](src/index.d.mts) and [`src/game.d.mts`](src/game.d.mts). The [examples](examples/) show a complete page with controls.

## Architecture

```mermaid
%%{init: {"fontFamily": "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Noto Sans\", Helvetica, Arial, sans-serif", "themeVariables": {"fontFamily": "-apple-system, BlinkMacSystemFont, \"Segoe UI\", \"Noto Sans\", Helvetica, Arial, sans-serif", "fontSize": "13px"}, "flowchart": {"nodeSpacing": 20, "rankSpacing": 40, "padding": 8}}}%%
flowchart LR
    Index("<b>Entry point</b><br/>src/index.mjs")

    subgraph browser ["Browser only"]
        Board("<b>Board</b><br/>src/board.mjs, src/ui/")
        Renderers("<b>Renderers</b><br/>src/renderers/")
    end

    subgraph core ["Game core, also runs in Node"]
        Game("<b>Game values</b><br/>src/game.mjs")
        Engine("<b>Rules engine</b><br/>src/engine.mjs")
        Scoring("<b>Scoring</b><br/>src/scoring.mjs")
        Sgf("<b>SGF</b><br/>src/sgf.mjs")
    end

    subgraph dev ["Development checks"]
        Lean[("<b>Lean reference</b><br/>verify/")]
        Tla[("<b>TLA+ models</b><br/>tla/")]
    end

    Index --> Board
    Index --> Game
    Board -->|actions| Game
    Board --> Renderers
    Game --> Engine
    Game --> Scoring
    Game --> Sgf
    Engine -.->|compared in tests| Lean
    Scoring -.->|compared in tests| Lean
    Sgf ~~~ Tla
    Game -.->|modelled| Tla

    classDef part fill:#8c959f1f,stroke:#8c959f,stroke-width:1px
    classDef check fill:transparent,stroke:#8c959f,stroke-width:1px,stroke-dasharray:4 3
    class Index,Board,Renderers,Game,Engine,Scoring,Sgf part
    class Lean,Tla check
    style browser fill:#8c959f0d,stroke:#8c959f80,stroke-width:1px
    style core fill:#8c959f0d,stroke:#8c959f80,stroke-width:1px
    style dev fill:transparent,stroke:#8c959f80,stroke-width:1px,stroke-dasharray:4 3
```

A click becomes an action. The board applies it to the current game value, or passes it to your handler if the board is controlled, and draws the game value it gets back. Game values are frozen, and `src/game.mjs` imports nothing from the board or the DOM, so Node code can use it directly. The Lean and TLA+ models are development tools and never run in the browser.

## Contributing

1. **Set up:** follow [Install from source](#install-from-source). The checks also need [Node](https://nodejs.org/) 24, [Lean](https://lean-lang.org/) 4.19.0 (pinned in `verify/lean-toolchain`) on your PATH, [oxlint](https://oxc.rs/docs/guide/usage/linter.html) 1.95.0 (a dev dependency in `package.json`; `npm install` installs it), and, for the TLA+ models, Java 11 or later and `tla2tools.jar` (see [tla/README.md](tla/README.md#running)).
2. **Verify your work:**

   ```sh
   just check                 # type-check the JS and TS, build the Lean reference and check its proofs
   just lint                  # lint the JS and TS with oxlint (run `npm install` once first)
   just test                  # run the Node tests, which compare the rules and scoring with the Lean reference
   just tla                   # model-check the TLA+ specs (CI runs these when tla/ changes)
   just browser-test          # run the browser checks in Chrome (needs playwright-cli and `just serve` running)
   ```

   `npm install` installs oxlint and turns on a pre-commit hook that runs `just lint` on all the JS and TS. `just hooks` turns it on again if you have reset your git config.

   To work on the website, run `just docs` for the docs with live reload, or `just site` to build and preview the whole site (landing page, demo, docs, and examples) as GitHub Pages will serve it. Pushes to `main` deploy it.

3. **Open a pull request:** branch from `main`, keep each pull request to one change, and say what changed and why.
4. **Label it** with exactly one of: `feature`, `fix`, `refactor`, `build`, `documentation`.

## License

Goban is released under the MIT License (`MIT`). See [LICENSE](LICENSE).
