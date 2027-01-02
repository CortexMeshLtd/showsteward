export interface Sentence {
  text: string;
  /** The word it stands after, for "And" and "But" the one above them. */
  kind: "Given" | "When" | "Then";
  line: number;
  /** The rows of a table under it, the first row too. */
  table: string[][] | null;
  /** The text between triple quotes under it. */
  words: string | null;
}
export interface Scenario {
  /** Its name for ever: "music/starts-with-stream". */
  id: string;
  /** Every name it has: a story that shows several steps of the plan has them all. */
  names: string[];
  name: string;
  line: number;
  level: Level;
  toBuild: boolean;
  /** What is heard in it comes from the real music page, and is measured (sound-page.ts). */
  realSound: boolean;
  /** What is on stream in it is drawn by the real overlay page too, and looked at (overlay-browser.ts). */
  realOverlay: boolean;
  /** Only Windows has what it is about: left out on any other system. */
  windows: boolean;
  /** It is about ShowSteward on a Mac: GitHub's Mac tells these. */
  mac: boolean;
  steps: Sentence[];
}
export interface Feature {
  file: string;
  name: string;
  scenarios: Scenario[];
}
export type Level = "core" | "screen" | "journey" | "by-hand";
export const LEVELS: readonly Level[];
export function read(text: string, file: string): Feature;
