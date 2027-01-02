/** A song as the made-up player plays it. */
export interface Tone {
  /** Its pitch, and that of the faint tone that says the place in it. */
  hz: number;
  high: number;
  seconds: number;
  /** How high its file's sound reaches, 0 to 1. */
  level: number;
}
export interface Songs {
  songs: Record<string, Tone>;
  /** Songs whose file takes this many ms to come. */
  slow: Record<string, number>;
  refuses: string[];
}
/** What was heard in a hundredth of a second. */
export interface Slice {
  at: number;
  /** `loud`: 1 is as its file is. `players`: how many of the page's play it. */
  sounds: { title: string; loud: number; place: number; players: number }[];
  /** The highest the whole of it reached. */
  peak: number;
  /** The longest silence in it, with what came before it. */
  silentMs: number;
}
export type Said = { socket: number; opens: string; key: string } | { socket: number; text: string } | { socket: number; closes: true };
/** What the page has for the test, as `heard`. */
export interface InPage {
  move(ms: number): Promise<Slice[]>;
  rest(): Promise<{ said: number; still: boolean }>;
  gives(songs: Songs, socket: number, type: "open" | "message" | "close", data?: unknown): void;
  seenByWindows(): boolean;
}
export function soundInPage(options: Songs & { now: number }): void;
