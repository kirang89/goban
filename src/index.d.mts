import type { LastMove, NodeId } from './game.mjs';

export type Color = 'black' | 'white';
export type Size = 9 | 13 | 19;
export type Background = 'dark' | 'light' | 'transparent';
/** 'classic' draws photographed artwork with Canvas 2D. 'realistic' path-traces the board with WebGL2. */
export type Style = 'classic' | 'realistic';
/** Where the realistic style's camera sits. The classic style is always drawn from the top. */
export type View = 'top' | 'seated';
/** Japanese counts territory and prisoners; Chinese counts area (stones and territory). */
export type Rules = 'japanese' | 'chinese';

export interface Point {
  x: number;
  y: number;
}

export interface Stone extends Point {
  color: Color;
}

export type Mark =
  | { at: Point; kind: 'circle' | 'triangle' | 'square' | 'cross' | 'selection' }
  | { at: Point; kind: 'label'; text: string };

export interface BoardOptions {
  /** Size of the first game. Defaults to 19. People can start a game of another size from the board. */
  size?: Size;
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
}

/** Board settings that can change after creation, from code or from the board's own controls. */
export interface BoardSettings {
  style: Style;
  view: View;
  coordinates: boolean;
  background: Background;
  /**
   * Shows the realistic style's frame rate and sampling progress in a caption under the board.
   * Set through configure only; boards start with it off. The classic style shows nothing.
   */
  stats: boolean;
}

/** One node of the game tree, without its position. */
export interface TreeNode {
  readonly id: NodeId;
  readonly parentId: NodeId | null;
  readonly move: LastMove | null;
}

/** A frozen, JSON-serializable snapshot of what the board shows. */
export interface BoardState {
  readonly size: Size;
  readonly stones: readonly Readonly<Stone>[];
  /** Whose turn it is. */
  readonly next: Color;
  readonly captures: Readonly<Record<Color, number>>;
  readonly lastMove: LastMove | null;
  readonly moveNumber: number;
  /** The node being shown. */
  readonly node: {
    readonly id: NodeId;
    readonly parentId: NodeId | null;
    readonly children: readonly NodeId[];
    readonly marks: readonly Mark[];
    readonly comment: string | null;
  };
  /** Every node in the record, in creation order. */
  readonly tree: readonly TreeNode[];
  /** Scoring rules for this game. New games default to Japanese; opened files use their RU. */
  readonly rules: Rules;
  /** Points added to White's score. New games default to the rules' komi; opened files use their KM. */
  readonly komi: number;
  /**
   * 'scoring' after two passes in a row, while dead stones are marked; 'ended' after the score is
   * accepted or a player resigns. Moves are refused in both until play resumes.
   */
  readonly phase: 'play' | 'scoring' | 'ended';
  /** The count while scoring and after the game ends; null during play. */
  readonly score: Score | null;
}

export interface Score {
  /** As SGF RE writes it: 'B+3.5', 'W+0.5', '0' for a draw, or 'B+R' / 'W+R' after resignation. */
  readonly result: string;
  /** Points for each side, komi included for White; null after resignation. */
  readonly black: number | null;
  readonly white: number | null;
  readonly territory: { readonly black: readonly Point[]; readonly white: readonly Point[] };
  /** Stones marked dead. */
  readonly dead: readonly Point[];
  /** Empty points counted for neither side: dame, and regions marked neutral. */
  readonly neutral: readonly Point[];
}

/**
 * Something a person can do with the board's controls, as data. board.act applies it through
 * the same code path as the controls.
 */
export type Action =
  | { type: 'play'; at: Point }
  | { type: 'pass' }
  | { type: 'newGame'; size?: Size; rules?: Rules; /** Multiple of 0.5. Defaults to the rules' komi. */ komi?: number }
  | { type: 'previous' }
  | { type: 'next' }
  | { type: 'goTo'; node: NodeId }
  | { type: 'mark'; at: Point; kind: 'circle' | 'triangle' | 'square' | 'cross' | 'selection' }
  | { type: 'label'; at: Point; text: string }
  | { type: 'unmark'; at: Point }
  | { type: 'comment'; text: string }
  | { type: 'loadSgf'; text: string | Uint8Array }
  /** The player to move resigns. */
  | { type: 'resign' }
  /** While scoring: a stone toggles its whole group dead; an empty point toggles its region neutral. */
  | { type: 'toggleDead'; at: Point }
  /** While scoring: ends the game with the current count and records it in the SGF. */
  | { type: 'acceptScore' }
  /** Takes back an accepted score or resignation, or leaves scoring to play on. */
  | { type: 'resumePlay' }
  | { type: 'saveSgf' };

/** Why an action was rejected. */
export type ActionError =
  | 'occupied' | 'suicide' | 'ko' | 'out-of-bounds'
  | 'unknown-node' | 'invalid-size' | 'invalid-mark' | 'invalid-label' | 'invalid-comment'
  | 'invalid-sgf' | 'unreplayable-sgf' | 'unknown-action'
  | 'invalid-rules' | 'invalid-komi' | 'game-over' | 'scoring' | 'not-scoring';

export type ActionResult =
  | { readonly ok: true; readonly state: BoardState; /** Present for saveSgf. */ readonly sgf?: string }
  | { readonly ok: false; readonly error: ActionError; readonly message?: string; readonly state: BoardState };

export interface ChangeEvent {
  /**
   * What changed the board. Undo and redo come only from the board's own controls and shortcuts;
   * board.act doesn't accept them.
   */
  readonly action: Action | { type: 'undo' } | { type: 'redo' };
  readonly state: BoardState;
  /** 'user' for the board's own controls and input, 'api' for board.act. */
  readonly source: 'user' | 'api';
}

export interface Board {
  /** A snapshot of what the board shows. */
  getState(): BoardState;
  /** Does what the matching control does. Rejected actions change nothing and say why. */
  act(action: Action): ActionResult;
  /** Called after every change made by a person or by board.act. Returns a function that stops it. */
  onChange(listener: (event: ChangeEvent) => void): () => void;
  /**
   * Changes any of style, view, coordinates, background and stats in place, keeping the game,
   * hover and focus. Resolves to the settings in use: 'realistic' falls back to 'classic' without WebGL2.
   */
  configure(changes: Partial<BoardSettings>): Promise<BoardSettings>;
  readonly style: Style;
  readonly view: View;
  readonly coordinates: boolean;
  destroy(): void;
}

/** Mounts a board that people can play and review on with its own controls. */
export function createBoard(container: HTMLElement, options?: BoardOptions): Promise<Board>;
