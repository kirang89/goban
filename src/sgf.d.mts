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

export function importSgf(source: string | Uint8Array): Game;
