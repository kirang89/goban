export type Color = 'black' | 'white';
export type Size = 9 | 13 | 19;
export type Background = 'dark' | 'light' | 'transparent';
/** 'classic' draws photographed artwork with Canvas 2D. 'realistic' path-traces the board with WebGL2. */
export type Style = 'classic' | 'realistic';
/** Where the realistic style's camera sits. The classic style is always drawn from the top. */
export type View = 'top' | 'seated';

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
  background?: Background;
}

export interface BoardOptions {
  coordinates?: boolean;
  background?: Background;
  label?: string;
  onIntersection?: (point: Point) => void;
  /** Defaults to 'classic'. 'realistic' falls back to 'classic' where WebGL2 is unavailable. */
  style?: Style;
  /** Defaults to 'top'. */
  view?: View;
}

export interface Board {
  render(frame: Frame): void;
  /** Switches style or view in place, keeping the frame and focus. Resolves to the style in use. */
  setStyle(style: Style, options?: { view?: View }): Promise<Style>;
  readonly style: Style;
  readonly view: View;
  destroy(): void;
}

export function createBoard(container: HTMLElement, options?: BoardOptions): Promise<Board>;
