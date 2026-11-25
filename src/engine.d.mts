// The internal rules engine: a mutable replay of one record. Not public; the game core wraps it.
import type { Move, Mark, Point, Size, Stone } from './game.mjs';

export type IllegalMoveReason = 'out-of-bounds' | 'occupied' | 'suicide' | 'ko';

export class IllegalMoveError extends Error {
  readonly reason: IllegalMoveReason;
  constructor(reason: IllegalMoveReason);
}

export type { Move, PlayMove, PassMove } from './game.mjs';

export interface EngineState {
  readonly size: Size;
  readonly stones: ReadonlyArray<Readonly<Stone>>;
  readonly next: Stone['color'];
  readonly captures: Readonly<Record<Stone['color'], number>>;
  readonly lastMove: Move | null;
  readonly moveNumber: number;
}

/** IDs are stable within a game record. */
export type NodeId = number;

export interface EngineNode {
  readonly id: NodeId;
  readonly parentId: NodeId | null;
  readonly children: ReadonlyArray<NodeId>;
  readonly state: EngineState;
  readonly marks: ReadonlyArray<Mark>;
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
export function createRecord(size: Size, entries: ReadonlyArray<import('./sgf.mjs').RecordEntry>): Engine;

/** @internal Any size from 2 up, for tests that replay the small-board TLA+ models. */
export function createTestEngine(size: number): Engine;
