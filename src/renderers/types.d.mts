// The contract between the Board and the renderers that draw it. Internal: not exported from index.mjs.
import type { Color, Mark, Point, Size, Stone, View } from '../index.mjs';

/** What sits behind the board. For a transparent board this is the page, sampled by the Board. */
export type ResolvedBackground = 'dark' | 'light' | 'transparent-on-dark' | 'transparent-on-light';

/** The app's Frame after the Board has checked it and settled what to show. */
export interface ResolvedFrame {
  size: Size;
  /** One entry per intersection, row by row from the top-left. */
  stones: ReadonlyArray<Color | null>;
  marks: ReadonlyArray<Mark>;
  /** Already left out when a mark sits on that point. */
  lastMove?: Point;
  /**
   * While scoring and after the game: each side's territory, dead stones' points included, and how
   * strongly each point is held (0 weak to 1 strong, row by row) for sizing its marker.
   */
  territory?: { readonly black: ReadonlyArray<Point>; readonly white: ReadonlyArray<Point>; readonly strength?: Float32Array };
  /** While scoring and after the game: stones marked dead. They are left out of `stones` and drawn faded. */
  dead?: ReadonlyArray<Stone>;
  /** While scoring and after the game: points that count for neither side (dame, or regions marked neutral). */
  neutral?: ReadonlyArray<Point>;
  background: ResolvedBackground;
}

/** Where the player is pointing or has moved keyboard focus. Changes far more often than the frame. */
export interface Cursor {
  /** Only set on an empty point of an interactive board. */
  previewStone?: Stone;
  /** Keyboard focus box. */
  focus?: Point;
}

export interface Renderer {
  /** Show a new frame, with the cursor that goes with it. */
  setFrame(frame: ResolvedFrame, cursor: Cursor): void;
  /** Only the cursor changed. */
  setCursor(cursor: Cursor): void;
  /** x and y are CSS pixels from the top-left corner of the container. */
  intersectionAt(x: number, y: number): Point | undefined;
  /** Shows or hides frame rate and sampling progress. Renderers without them ignore it. */
  showStats(on: boolean): void;
  destroy(): void;
}

export interface RendererOptions {
  coordinates: boolean;
  /** The realistic renderer's camera. The classic renderer ignores it. */
  view: View;
  /** Start with frame rate and sampling progress shown (see Renderer.showStats). */
  stats: boolean;
  /** The renderer can no longer draw, e.g. after WebGL context loss. The Board falls back to classic. */
  onFailure(error: Error): void;
}

export type CreateRenderer = (container: HTMLElement, options: RendererOptions) => Promise<Renderer>;
