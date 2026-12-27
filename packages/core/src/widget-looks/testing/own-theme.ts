import { scratchThemeParts, type OwnTheme } from "@showsteward/protocol";

/** A theme of the streamer's own as it is saved, plain, for tests that need one there. */
export function ownTheme(id: string, name: string, more: Partial<OwnTheme> = {}): OwnTheme {
  const parts = scratchThemeParts();
  return { id, name, madeFrom: null, look: "marquee", alertSet: "clean", parts, origin: parts, picture: null, font: null, created: 1, updated: 1, ...more };
}
