import type { Mark, Point, Size, Stone } from './index.mjs';

export type IllegalMoveReason = 'out-of-bounds' | 'occupied' | 'suicide' | 'ko';

export class IllegalMoveError extends Error {
  readonly reason: IllegalMoveReason;
  constructor(reason: IllegalMoveReason);
}

export type PlayMove = Readonly<{
  kind: 'play';
  point: Readonly<Point>;
  color: Stone['color'];
}>;

export type PassMove = Readonly<{
  kind: 'pass';
  color: Stone['color'];
}>;

export type LastMove = PlayMove | PassMove;

export interface GameState {
  readonly size: Size;
  readonly stones: readonly Readonly<Stone>[];
  readonly next: Stone['color'];
  readonly captures: Readonly<Record<Stone['color'], number>>;
  readonly lastMove: LastMove | null;
  readonly moveNumber: number;
}

/** IDs are stable within a game record. */
export type NodeId = number;

export interface GameNode {
  readonly id: NodeId;
  readonly parentId: NodeId | null;
  readonly children: readonly NodeId[];
  readonly state: GameState;
  readonly marks: readonly Mark[];
  readonly comment: string | null;
}

export interface Game {
  getState(): GameState;
  play(point: Point): GameState;
  pass(): GameState;
  getNode(id?: NodeId): GameNode;
  goTo(id: NodeId): GameNode;
  previous(): GameNode;
  next(childId?: NodeId): GameNode;
}

export function createGame(options?: Readonly<{ size?: Size }>): Game;

/** @internal */
export function createRecord(size: Size, entries: readonly import('./sgf.mjs').RecordEntry[]): Game;
