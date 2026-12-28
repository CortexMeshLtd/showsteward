/**
 * How each version of some HTML draws, by its hash, as the Studio's previews found out: how long one change takes, and why it
 * can't be drawn. The theme's Save looks here, so nothing goes on stream that hasn't been drawn first (S-O75).
 */
import { useSyncExternalStore } from "react";
import type { LookCheck, LookMoves, LookType } from "@showsteward/protocol";
import type { PreviewedItem } from "./look-preview.js";
import { drawnAsAll, isError, undrawnWords } from "./looks-format.js";

export interface DrawnSay {
  /** How long one change takes to draw; undefined while all there is to know isn't known. */
  readonly ms: number | undefined;
  /** How smoothly it moves, which is known a while later. */
  readonly moves?: LookMoves | undefined;
  /** Why it can't be drawn, or null. */
  readonly undrawn: string | null;
}

export interface DrawnBook {
  /** What a preview that measures says of what it draws. */
  note(type: LookType, item: Pick<PreviewedItem, "drawn"> | null): void;
  of(hash: string): DrawnSay | null;
  readonly subscribe: (listener: () => void) => () => void;
  readonly version: () => number;
}

export function createDrawnBook(): DrawnBook {
  const said = new Map<string, DrawnSay>();
  const listeners = new Set<() => void>();
  let version = 0;
  return {
    note(type, item) {
      const drawn = item?.drawn;
      // One that was stopped by another beside it is drawn again in a moment.
      if (!drawn || (drawn.state === "undrawn" && drawn.why === "beside")) return;
      const say: DrawnSay = { ms: drawnAsAll(type, drawn) ? drawn.ms : undefined, moves: drawn.moves, undrawn: undrawnWords(drawn) };
      const was = said.get(drawn.hash);
      if ((say.ms === undefined && say.undrawn === null) || (was && JSON.stringify(was) === JSON.stringify(say))) return;
      said.set(drawn.hash, say);
      version++;
      [...listeners].forEach((listener) => listener());
    },
    of: (hash) => said.get(hash) ?? null,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    version: () => version,
  };
}

export const useDrawnBook = (book: DrawnBook): void => void useSyncExternalStore(book.subscribe, book.version);

/**
 * What keeps some HTML off the stream, as the button that would save it says it; null when nothing does, or it isn't known yet.
 * Being slow doesn't: the Checks tab says so, and on stream a slow one gives way to the theme's.
 */
export function whyNotSaved(name: string, check: Pick<LookCheck, "ok" | "problems">, drawn: DrawnSay | null): string | null {
  if (!check.ok || check.problems.some(isError)) return `Fix the problems in ${name} first`;
  if (drawn?.undrawn) return `${name} couldn't be drawn. Its Checks tab says why`;
  return null;
}
