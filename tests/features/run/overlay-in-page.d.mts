export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** Words on the overlay that somebody can see, and how they are drawn. In px of the page. */
export interface SeenWords {
  words: string;
  /** Nobody sees them yet: an animation is about to show them. Those have no boxes, and `RealOverlay.words` waits for them. */
  comes: boolean;
  /** They end in "…" because there is no room for the rest. */
  cut: boolean;
  /** 0 to 1: under 1 while it comes in or goes out, or because its theme has it so. */
  opacity: number;
  /** How high its letters are. */
  size: number;
  colour: string;
  /** Its font, and those there are in its place. */
  font: string;
  /** Each line of them: what can be seen of it, and all of it. */
  boxes: Box[];
  whole: Box[];
  /** What is drawn round them. Null: nothing is. */
  card: Box | null;
  /** The widget they are in, and the alert or other animation, each by its id. */
  widget: string | null;
  play: string | null;
}
/** Something on the overlay, by what its theme calls it in its HTML. */
export interface LooksLike {
  /** What was asked for of its style. */
  style: Record<string, string>;
  /** The fonts that are in, where it is. */
  fonts: string[];
  /** Where it is, and whether its words are more than it has room for. */
  box: Box;
  isCut: boolean;
  /** What is in it, one after the other. `picture`: its bytes in base64; empty where it is a broken one. */
  parts: { words: string; picture?: string }[];
  /** What a canvas has on it now. */
  drawing?: string;
}
/** Something of a widget or an animation that is moving: for how long, in ms, and Infinity while it goes round. */
export interface Moving {
  widget: string | null;
  play: string | null;
  ms: number;
}
/** Where a frame is on the page. */
export interface Place {
  x: number;
  y: number;
  scale: number;
  clip: Box;
  opacity: number;
  card: Box | null;
  widget: string | null;
  play: string | null;
}
export type Said = { socket: number; opens: string; key: string } | { socket: number; text: string } | { socket: number; closes: true };
/** What every frame of the page has for the test, as `overlayThere`. */
export interface InOverlay {
  begins(): void;
  gives(socket: number, type: "open" | "message" | "close", data?: unknown): void;
  rest(draws: boolean): Promise<{ said: number; changes: number }>;
  seen(at?: Place): SeenWords[];
  looksLike(selector: string, style: readonly string[]): Promise<LooksLike[]>;
  moving(at?: Place): Moving[];
  placeOf(frame: unknown): Place | null;
  contrasts(picture: string, boxes: readonly Box[]): Promise<number[]>;
}
export function overlayInPage(where?: { isStudio?: boolean }): void;
