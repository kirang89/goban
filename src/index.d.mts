export type Color = 'black' | 'white';
export type Size = 9 | 13 | 19;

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

export interface Frame {
  size: Size;
  stones?: readonly Stone[];
  marks?: readonly Mark[];
  lastMove?: Point;
  preview?: Color;
  interactive?: boolean;
}

export interface BoardOptions {
  coordinates?: boolean;
  label?: string;
  onIntersection?: (point: Point) => void;
}

export interface Board {
  render(frame: Frame): void;
  destroy(): void;
}

export function createBoard(container: HTMLElement, options?: BoardOptions): Promise<Board>;
