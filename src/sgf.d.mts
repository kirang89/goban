import type { Color, Mark, Point, Size } from './index.mjs';
import type { Game, LastMove } from './game.mjs';

export type SetupStone = Readonly<{ point: Point; color: Color | null }>;

export interface RecordEntry {
  readonly parentId: number | null;
  readonly move?: LastMove;
  readonly setup?: readonly SetupStone[];
  readonly next?: Color;
  readonly marks?: readonly Mark[];
  readonly comment?: string | null;
}

export class SgfError extends Error {
  readonly nodeId?: number;
}

export class SgfReplayError extends SgfError {}

export type SgfProperty = Readonly<{ name: string; values: readonly string[] }>;
export type SgfNode = Readonly<{ parentId: number | null; properties: readonly SgfProperty[] }>;

export interface SgfDocument {
  /** Node IDs are array indices. Values keep their original SGF escapes. */
  readonly nodes: readonly SgfNode[];
  /** Original bytes for untouched byte input; edited documents use UTF-8. */
  toBytes(): Uint8Array;
  /** Return a new document with a move appended as the parent's last continuation. */
  withMove(parentId: number, move: LastMove): SgfDocument;
  /** Return a new document with the comment set on one node. */
  withComment(id: number, text: string): SgfDocument;
}

export const MAX_SGF_NODES: number;
export function parseSgf(source: string | Uint8Array): SgfDocument;
export function replaySgf(document: SgfDocument): Game;
export function importSgf(source: string | Uint8Array): Game;
