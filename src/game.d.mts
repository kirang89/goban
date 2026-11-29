// The game core: games are immutable values, and pure functions return new ones. It loads without
// the DOM, so Node agents and servers can import './game.mjs' directly. './index.mjs' re-exports it.

export type Color = 'black' | 'white';
export type Size = 9 | 13 | 19;
/** Japanese counts territory and prisoners; Chinese counts area (stones and territory). */
export type Rules = 'japanese' | 'chinese';
/** 'play' is a live game; 'review' allows variations from any move, marks and comments. */
export type Mode = 'play' | 'review';

export interface Point {
  x: number;
  y: number;
}

export interface Stone extends Point {
  color: Color;
}

/** The shapes markPoint places. 'dot' is SGF's SL (selected) mark. */
export type Shape = 'circle' | 'triangle' | 'square' | 'cross' | 'dot';

export type Mark =
  | { at: Point; kind: Shape }
  | { at: Point; kind: 'label'; text: string };

export type PlayMove = Readonly<{
  kind: 'play';
  point: Readonly<Point>;
  color: Color;
}>;

export type PassMove = Readonly<{
  kind: 'pass';
  color: Color;
}>;

export type Move = PlayMove | PassMove;

/**
 * Opaque, and never reused within a game's history: an ID names the same move in every value that
 * contains that move.
 */
export type MoveId = string;

/** One move in the record. The record's first entry is the start of the game, with `move: null`. */
export interface MoveSummary {
  readonly id: MoveId;
  readonly parentId: MoveId | null;
  /** The stone played or the pass; null for the start and for setup-only nodes in a file. */
  readonly move: Move | null;
  /** Moves and passes from the start to this one. */
  readonly moveNumber: number;
}

/** A group's life status, as the players agree it while scoring. */
export type GroupStatus = 'alive' | 'dead' | 'seki';

export interface Score {
  /** As SGF RE writes it: 'B+3.5', 'W+0.5', '0' for a draw, or 'B+R' / 'W+R' after resignation. */
  readonly result: string;
  /** Points for each side, komi included for White; null after resignation. */
  readonly black: number | null;
  readonly white: number | null;
  readonly territory: { readonly black: ReadonlyArray<Point>; readonly white: ReadonlyArray<Point> };
  /**
   * Empty points counted for neither side: points bordered by both colours, and, under Japanese
   * rules, the empty areas a seki group touches. Dead stones' points count as empty.
   */
  readonly dame: ReadonlyArray<Point>;
  /** Every group on the board, with its status. */
  readonly groups: ReadonlyArray<{ readonly stones: ReadonlyArray<Point>; readonly color: Color; readonly status: GroupStatus }>;
}

/**
 * A game: frozen, plain data. `JSON.stringify(game)` gives these fields. Only values made by this
 * module's functions are games; a copy or a plain object is refused.
 */
export interface Game {
  readonly size: Size;
  readonly rules: Rules;
  /** Points added to White's score. */
  readonly komi: number;
  readonly mode: Mode;
  /** The position at the move being viewed. */
  readonly stones: ReadonlyArray<Readonly<Stone>>;
  readonly toPlay: Color;
  /** Stones each side has captured. */
  readonly prisoners: Readonly<Record<Color, number>>;
  readonly lastMove: Move | null;
  readonly moveNumber: number;
  /** The move being viewed: where it sits in the record, and its marks and comment. */
  readonly current: {
    readonly id: MoveId;
    readonly parentId: MoveId | null;
    readonly children: ReadonlyArray<MoveId>;
    readonly marks: ReadonlyArray<Mark>;
    readonly comment: string | null;
  };
  /** Every move in the record, parents before children, variations in order. */
  readonly moves: ReadonlyArray<MoveSummary>;
  /**
   * 'scoring' after two passes in a row, while groups are marked; 'over' at the move where the game
   * ended (an accepted score, a resignation, or a file's result). Moves wait in both.
   */
  readonly phase: 'playing' | 'scoring' | 'over';
  /** The count while scoring and once the game is over; null while playing. */
  readonly score: Score | null;
}

/**
 * Why a function refused. These are situations a correct caller can run into; a programmer error,
 * such as a point that isn't integers or a value that isn't a game, throws instead.
 */
export type GoError =
  | { readonly code: 'occupied'; readonly point: Point; readonly message: string }
  | { readonly code: 'suicide'; readonly point: Point; readonly message: string }
  /** `point` can't be retaken yet. */
  | { readonly code: 'ko'; readonly point: Point; readonly message: string }
  | { readonly code: 'off-board'; readonly point: Point; readonly message: string }
  | { readonly code: 'game-over'; readonly message: string }
  /** Moves wait while the count is being agreed. */
  | { readonly code: 'scoring'; readonly message: string }
  | { readonly code: 'not-scoring'; readonly message: string }
  /**
   * Play mode is a live game: moves are only played at the latest move of the main line. In either
   * mode, a game ends (resign, acceptScore) only there.
   */
  | { readonly code: 'not-at-latest-move'; readonly message: string }
  /** markGroup on an empty point. */
  | { readonly code: 'not-a-group'; readonly point: Point; readonly message: string }
  | { readonly code: 'not-in-review'; readonly message: string }
  /**
   * In review mode, a change at the latest move of a live game: a game that has been in play mode.
   * That move is play mode's to change, so moves tried out in review never become part of the game.
   */
  | { readonly code: 'live-game'; readonly message: string }
  /**
   * A game opened from a file is a finished record: setMode to play, and resign, acceptScore or
   * taking the result back with resumePlay, are refused.
   */
  | { readonly code: 'finished-record'; readonly message: string }
  | { readonly code: 'unknown-move'; readonly move: MoveId; readonly message: string }
  /** `at` is the character position where the file stopped making sense. */
  | { readonly code: 'invalid-sgf'; readonly at: number; readonly message: string }
  /** `move` is the node in the file, counting the start as 0, that can't be played. */
  | { readonly code: 'unplayable-sgf'; readonly move: number; readonly message: string }
  /** apply only: an action object it can't use. */
  | { readonly code: 'invalid-action'; readonly message: string };

export type Result =
  | { readonly ok: true; readonly game: Game }
  | { readonly ok: false; readonly error: GoError };

/** Every function that takes a game, as data, for apply. */
export type Action =
  | { type: 'play'; point: Point }
  | { type: 'pass' }
  | { type: 'resign' }
  | { type: 'goToMove'; move: MoveId }
  | { type: 'nextMove' }
  | { type: 'previousMove' }
  | { type: 'markPoint'; point: Point; shape: Shape }
  | { type: 'labelPoint'; point: Point; text: string }
  | { type: 'clearMark'; point: Point }
  | { type: 'setComment'; text: string }
  | { type: 'markGroup'; point: Point; status: GroupStatus }
  | { type: 'acceptScore' }
  | { type: 'resumePlay' }
  | { type: 'setMode'; mode: Mode }
  /** Opens a file as a finished record in review mode; the game given to apply isn't used. */
  | { type: 'openSgf'; text: string | Uint8Array };

/** A new game, in play mode by default. Throws on bad options. Komi defaults to the rules' komi. */
export function newGame(options?: { size?: Size; rules?: Rules; komi?: number; mode?: Mode }): Game;
/**
 * Opens an SGF file as a finished record, in review mode at its start. Like a game loaded on an
 * online server, it can be reviewed, branched and annotated, and moves can be tried in review,
 * but it stays in review and keeps the file's result: setMode to play, resign, acceptScore, and
 * taking the result back are refused with 'finished-record'. To carry a game on, keep its value,
 * or its moves made in play mode, replayed with apply (see the guide's Store and send a game).
 */
export function openSgf(text: string | Uint8Array): Result;
/** The game's SGF text. An untouched UTF-8 file comes back as it was read; anything else is written out again, declaring UTF-8. */
export function saveSgf(game: Game): string;

/** The player to move plays at the point. In review mode, playing at an earlier move starts a variation. */
export function play(game: Game, point: Point): Result;
export function pass(game: Game): Result;
/**
 * The player to move resigns. Only at the latest move of the main line, in either mode; in review,
 * not in a live game ('live-game'), and never in a finished record ('finished-record').
 */
export function resign(game: Game): Result;

export function goToMove(game: Game, move: MoveId): Result;
/** Follows the first continuation; at the last move it returns the same game. */
export function nextMove(game: Game): Result;
/** At the start it returns the same game. */
export function previousMove(game: Game): Result;

/** Review only. Replaces whatever mark or label is on the point. */
export function markPoint(game: Game, point: Point, shape: Shape): Result;
/** Review only. The text is trimmed and can't be empty. */
export function labelPoint(game: Game, point: Point, text: string): Result;
/** Review only. */
export function clearMark(game: Game, point: Point): Result;
/** Review only. A comment on the move being viewed. */
export function setComment(game: Game, text: string): Result;

/** While scoring: sets the status of the whole group at the point. In review, not at a live game's latest move ('live-game'). */
export function markGroup(game: Game, point: Point, status: GroupStatus): Result;
/**
 * While scoring: ends the game with the current count and records it in the SGF. Only at the latest
 * move of the main line, in either mode; in review, not in a live game ('live-game'), and never in a
 * finished record ('finished-record').
 */
export function acceptScore(game: Game): Result;
/**
 * Takes back an accepted score or resignation, or leaves scoring to play on after both passes. In
 * review, not at a live game's latest move ('live-game'). A finished record's result can't be taken
 * back ('finished-record').
 */
export function resumePlay(game: Game): Result;

/**
 * Switches between play and review mode. Switching to play also goes to the latest move of the
 * main line, since play mode only plays there, and makes the game live from then on. Switching to
 * review stays at the current move. In review, a live game can branch from any earlier move, but
 * its latest move is refused with 'live-game'. A game opened from a file stays in review: switching
 * it to play is refused with 'finished-record'. The game's own mode returns it unchanged.
 */
export function setMode(game: Game, mode: Mode): Result;

/** Calls the function an action names. A malformed action is refused with 'invalid-action'. */
export function apply(game: Game, action: Action): Result;
