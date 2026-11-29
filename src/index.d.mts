import type { Action, Game, GoError, Result } from './game.mjs';

// The game core: values and pure functions. See game.d.mts.
export * from './game.mjs';

export type Background = 'dark' | 'light' | 'transparent';
/**
 * 'classic' draws photographed artwork with Canvas 2D. 'realistic' path-traces the board with WebGL2,
 * and fills whatever height its container gives it, with the table reaching every edge.
 */
export type Style = 'classic' | 'realistic';
/** Where the realistic style's camera sits. The classic style is always drawn from the top. */
export type View = 'top' | 'seated';

export interface BoardOptions {
  /** The game to show first. Defaults to newGame(): a 19×19 game in play mode. Size and mode come from the game. */
  game?: Game;
  /** Accessible name for the board. Defaults to 'Go board'. */
  label?: string;
  /** Defaults to 'classic'. 'realistic' falls back to 'classic' where WebGL2 is unavailable. */
  style?: Style;
  /** Defaults to 'top'. */
  view?: View;
  /** Coordinate labels around the board. Defaults to true. */
  coordinates?: boolean;
  /** Defaults to 'dark'. */
  background?: Background;
  /** Previous and next buttons and the move number under the board. Defaults to true. */
  navigation?: boolean;
  /** A stone sound for every stone placed. Defaults to false; the sound loads before the board resolves when true. */
  sound?: boolean;
  /** The realistic style's frame rate and sampling progress under the board. Defaults to false. */
  stats?: boolean;
}

/**
 * Display settings that can change after creation, through configure. What the board shows around
 * it follows the mode of the game it shows: play mode shows the board, where clicks play stones (or
 * set group statuses while scoring), with navigation under it; review mode adds a sidebar with mark
 * tools, the move tree, a comment box, and Open and Save SGF.
 */
export interface BoardSettings {
  style: Style;
  view: View;
  coordinates: boolean;
  background: Background;
  /** Previous and next buttons and the move number under the board. */
  navigation: boolean;
  /**
   * A stone sound for every stone placed. Off unless turned on in createBoard or configure; the
   * sound loads the first time it's turned on.
   */
  sound: boolean;
  /**
   * Shows the realistic style's frame rate and sampling progress in a caption under the board.
   * Off unless turned on in createBoard or configure. The classic style shows nothing.
   */
  stats: boolean;
}

export interface Board {
  /** The game the board shows. */
  readonly state: Game;
  /** Shows another game value. onChange fires once, with source 'api'; showing the game already shown does nothing. */
  show(game: Game): void;
  /**
   * Called after every change to the game shown: 'user' for a person's input (applied by an
   * uncontrolled board, or returned by the intent handler), 'api' for show. Returns a function that stops it.
   */
  onChange(listener: (state: Game, event: { readonly source: 'user' | 'api'; readonly action?: Action }) => void): () => void;
  /**
   * Makes the board controlled: what a person does on it comes to the handler as an action, and the
   * board changes nothing itself. A returned ok result is shown; a returned refusal's reason shows
   * under the board; nothing returned leaves it to the caller to show. One handler; null makes the
   * board uncontrolled again.
   */
  onIntent(handler: ((action: Action) => Result | void) | null): void;
  /**
   * Called when a person's input is refused: by the game rules on an uncontrolled board, or by the
   * refusal an intent handler returns. The reason still shows under the board; hide .goban-message
   * to show it elsewhere. Returns a function that stops it.
   */
  onRefusal(listener: (error: GoError, event: { readonly action: Action }) => void): () => void;
  /**
   * Changes any of the settings in place, keeping the game, hover and focus. Focus in a part that
   * navigation: false hides moves to the board. Resolves to the settings in use: 'realistic' falls
   * back to 'classic' without WebGL2.
   */
  configure(changes: Partial<BoardSettings>): Promise<BoardSettings>;
  readonly style: Style;
  readonly view: View;
  readonly coordinates: boolean;
  /** Every setting in use, as configure resolves to them. A snapshot: configure changes them. */
  readonly settings: Readonly<BoardSettings>;
  destroy(): void;
}

/** Mounts a board that shows a game and lets people play on it, or review it in review mode. Throws a TypeError for an option it doesn't know. */
export function createBoard(container: HTMLElement, options?: BoardOptions): Promise<Board>;
