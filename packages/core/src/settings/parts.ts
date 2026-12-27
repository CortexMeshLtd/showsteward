/**
 * Small changes to something large, in a file of their own (`<name>.parts.json`, LOOK-DRAFT-SAVES): typing a draft of a look's
 * HTML writes the drafts, not every look and version again.
 *
 * - The whole file carries the name of that very save (`saved`), and the parts file the name of the save it goes on top of.
 *   When the whole file is written it has every part in it, and a new name: the parts file of before then counts for
 *   nothing, also when ShowSteward stops before it is deleted. So whatever is cut off, the two together are one whole state.
 * - A whole file with no such name (from a ShowSteward before this, or put there by a restore) is written once more with one
 *   before the first part is.
 * - In memory the area always holds the whole value, so backups, exports, profiles and Undo know nothing of this.
 */
import { randomBytes } from "node:crypto";
import type { AreaParts } from "./area.js";
import type { DocumentText } from "./slices.js";

export const partsName = (area: string): string => `${area}.parts.json`;

const NAMED = /^\{\s*"saved":\s*"[0-9a-f]+",/;
/** The document with the name of its save in it. */
export function withName(text: DocumentText, name: string): DocumentText {
  if (typeof text === "string") return `{\n  "saved": "${name}",${text.slice(1)}`;
  const [first = "{", ...rest] = text;
  return [`{\n  "saved": "${name}",${first.slice(1)}`, ...rest];
}
/** The document as any other, as it goes into a backup. */
export const withoutName = (text: string): string => text.replace(NAMED, "{");
export const nameOf = (document: object): string | null => {
  const { saved } = document as { saved?: unknown };
  return typeof saved === "string" && /^[0-9a-f]+$/.test(saved) ? saved : null;
};

/** What a parts file holds, and the save it goes on top of. Null: it is damaged. */
export function readParts(text: string): { on: string; list: Map<string, unknown> } | null {
  try {
    const raw = JSON.parse(text) as { on?: unknown; parts?: unknown } | null;
    if (typeof raw?.on !== "string" || typeof raw.parts !== "object" || raw.parts === null || Array.isArray(raw.parts)) return null;
    return { on: raw.on, list: new Map(Object.entries(raw.parts)) };
  } catch {
    return null;
  }
}

export const putAll = <T>(parts: AreaParts<T>, value: T, list: ReadonlyMap<string, unknown>): T =>
  [...list].reduce((now, [id, part]) => parts.put(now, id, part), value);

/** Changes made one after another from `root`, up to `tip`. */
interface Run {
  root: unknown;
  tip: unknown;
  list: Map<string, unknown>;
}
/** No value of any area. */
const NOTHING = {};

/** What of one area is on the disk, and in which of its two files. */
export interface PartsKeeper {
  /** The value with one more part in it. */
  put(value: unknown, id: string, part: unknown): unknown;
  /** Writing the parts is enough to save this value: the whole file has all the rest. */
  enough(value: unknown): boolean;
  /** The parts file, for a value that `enough` is true of. */
  text(): string;
  /** The parts file was written: this value is on the disk. */
  written(value: unknown): void;
  /** This value is about to be written whole. Call the answer once it is. */
  whole(value: unknown): { readonly name: string; readonly done: () => void };
  /** Read from the disk. `list`: from the parts file, and in the value already. */
  loaded(value: unknown, name: string | null, list: Map<string, unknown> | null): void;
  /** What was saved last, where that takes both files; else null. */
  apart(): { readonly value: unknown } | null;
}

export function createPartsKeeper(parts: AreaParts<unknown>): PartsKeeper {
  let run: Run = { root: NOTHING, tip: NOTHING, list: new Map() };
  /** The whole file: its name, and what is in it. */
  let name: string | null = null;
  let inWhole: unknown = NOTHING;
  let apart: { value: unknown } | null = null;

  return {
    put(value, id, part) {
      // Changed some other way since the last part: these are parts of another whole.
      if (value !== run.tip) run = { root: value, tip: value, list: new Map() };
      run.list.set(id, part);
      return (run.tip = parts.put(value, id, part));
    },
    enough: (value) => name !== null && value === run.tip && run.root === inWhole,
    text: () => `${JSON.stringify({ on: name, parts: Object.fromEntries(run.list) })}\n`,
    written: (value) => void (apart = { value }),
    whole(value) {
      const next = randomBytes(8).toString("hex");
      const during = value === run.tip ? run : null;
      return {
        name: next,
        done() {
          name = next;
          inWhole = value;
          apart = null;
          if (value === run.tip) run = { root: value, tip: value, list: new Map<string, unknown>() };
          // More parts came while it was written: they, and those that are in it already, go on top of it.
          else if (during === run) run.root = value;
        },
      };
    },
    loaded(value, was, list) {
      name = was;
      inWhole = value;
      run = { root: value, tip: value, list: list ?? new Map<string, unknown>() };
      apart = list ? { value } : null;
    },
    apart: () => apart,
  };
}
