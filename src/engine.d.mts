// The internal rules engine: a mutable replay of one record. Not public; the game core wraps it.
import type { LastMove, Mark, Point, Size, Stone } from './game.mjs';

export type IllegalMoveReason = 'out-of-bounds' | 'occupied' | 'suicide' | 'ko';

export class IllegalMoveError extends Error {
  readonly reason: IllegalMoveReason;
  constructor(reason: IllegalMoveReason);
}

export type { LastMove, PlayMove, PassMove } from './game.mjs';

export interface EngineState {
  readonly size: Size;
  readonly stones: readonly Readonly<Stone>[];
  readonly next: Stone['color'];
  readonly captures: Readonly<Record<Stone['color'], number>>;
  readonly lastMove: LastMove | null;
  readonly moveNumber: number;
}

/** IDs are stable within a game record. */
export type NodeId = number;

export interface EngineNode {
  readonly id: NodeId;
  readonly parentId: NodeId | null;
  readonly children: readonly NodeId[];
  readonly state: EngineState;
  readonly marks: readonly Mark[];
  readonly comment: string | null;
}

export interface Engine {
  getState(): EngineState;
  play(point: Point): EngineState;
  pass(): EngineState;
  getNode(id?: NodeId): EngineNode;
  goTo(id: NodeId): EngineNode;
  previous(): EngineNode;
  next(childId?: NodeId): EngineNode;
}

export function createEngine(options?: Readonly<{ size?: Size }>): Engine;

/** @internal */
export function createRecord(size: Size, entries: readonly import('./sgf.mjs').RecordEntry[]): Engine;
