import type { Color, Mark, Point, Size } from './index.mjs';
import type { Engine, Move } from './engine.mjs';

export type SetupStone = Readonly<{ point: Point; color: Color | null }>;

export interface RecordEntry {
  readonly parentId: number | null;
  readonly move?: Move;
  readonly setup?: ReadonlyArray<SetupStone>;
  readonly next?: Color;
  readonly marks?: ReadonlyArray<Mark>;
  readonly comment?: string | null;
}

export class SgfError extends Error {
  readonly nodeId?: number;
  /** The message without its "SGF node N:" prefix. */
  readonly detail: string;
}

export class SgfReplayError extends SgfError {}

export type SgfProperty = Readonly<{ name: string; values: ReadonlyArray<string> }>;
export type SgfNode = Readonly<{ parentId: number | null; properties: ReadonlyArray<SgfProperty> }>;

/** How a file's bytes were turned into text. */
export type SgfDecoding = Readonly<{
  /** The encoding used, as `TextDecoder` names it, e.g. `utf-8`, `windows-1252`, `gbk`. */
  encoding: string;
  /** The root's `CA` value, or `null` if the file has none or starts with a byte-order mark. */
  declared: string | null;
  /** The declared encoding was unknown or did not fit the bytes, so UTF-8 or Windows-1252 was used. */
  fallback: boolean;
}>;

export interface SgfDocument {
  /** Node IDs are array indices. Values keep their original SGF escapes. */
  readonly nodes: ReadonlyArray<SgfNode>;
  /** Present for documents parsed from bytes; edited documents and text input have none. */
  readonly decoding?: SgfDecoding;
  /** Original bytes for untouched byte input; edited documents use UTF-8. */
  toBytes(): Uint8Array;
  /** The document as text to save as UTF-8: an untouched UTF-8 file as read, otherwise written out again declaring UTF-8. */
  toText(): string;
  /** Return a new document with a move appended as the parent's last continuation. */
  withMove(parentId: number, move: Move): SgfDocument;
  /** Return a new document with the comment set on one node. */
  withComment(id: number, text: string): SgfDocument;
}

export const MAX_SGF_NODES: number;
export function parseSgf(source: string | Uint8Array): SgfDocument;
export function replaySgf(document: SgfDocument): Engine;
export function importSgf(source: string | Uint8Array): Engine;

/** @internal Used by the board to save marks people place; not part of the SgfDocument API. */
export function withMarks(document: SgfDocument, id: number, marks: ReadonlyArray<Mark>): SgfDocument;

/** @internal Used by the board to record results, komi, rules and territory; not part of the SgfDocument API. */
export function withProperties(document: SgfDocument, id: number, changes: Record<string, ReadonlyArray<string> | null>): SgfDocument;

/** @internal The first value of a root property, unescaped. */
export function rootValue(document: SgfDocument, name: string): string | undefined;
/** @internal Every value of a property on one node, unescaped. */
export function nodeValues(document: SgfDocument, id: number, name: string): Array<string>;
/** @internal The marks and comment on one node, as replaySgf reads them. */
export function nodeNotes(document: SgfDocument, id: number): { marks: Array<Mark>; comment: string | null };
