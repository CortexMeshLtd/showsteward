import { SettingsError } from "./errors.js";

/** Moves an area's data from schema version `from` to `from + 1`. Receives plain JSON data. */
export interface Migration {
  readonly from: number;
  migrate(data: unknown): unknown;
}

/**
 * Small changes made often to something large, as a draft is while it is typed: each is kept in `<name>.parts.json` until
 * the whole document is next written, so it isn't all checked and written again for every one.
 */
export interface AreaParts<T> {
  /** Checks one part. Throws when it can't be used. */
  parse(part: unknown): unknown;
  /**
   * The value with this part in its place, sharing everything else with it; the same value where the part has no place, or
   * is older than what is there. Also given a file's data before it is checked, and of an older version of the area.
   */
  put(value: T, id: string, part: unknown): T;
}

/**
 * One settings area (app, twitch, obs, rules, layouts, music, ...). The caller owns the schema:
 * `parse` turns plain JSON data into a valid value or throws (a zod schema's `parse` fits).
 */
export interface AreaDefinition<T> {
  /** Lower-case file-name-safe identifier; the document is `<name>.json`. */
  readonly name: string;
  /** Current schema version, an integer from 1. */
  readonly version: number;
  parse(data: unknown): T;
  /**
   * For an area of choices that have nothing to do with each other: what can be read of a file that `parse` refuses, so
   * that one bad choice doesn't cost the others.
   */
  readonly salvage?: (data: unknown) => T;
  /** Used when there is no file, and when a corrupt file has no good backup. Must be JSON. */
  readonly defaults: T;
  /** One per version step, covering every version from 1 to `version - 1`. Order does not matter. */
  readonly migrations?: readonly Migration[];
  /**
   * One backup only, of what was last saved, for an area that is a list of people and not something the
   * streamer made: older copies would keep names the list itself has dropped. It is there for a damaged file.
   */
  readonly oneBackup?: boolean;
  /** The value as it may leave this computer (a set-up file, a support bundle) or come in from a file, where that is less than it holds: without viewers' names. */
  forExport?(value: T): T;
  /**
   * What stays of `now` when a set-up file or a backup takes the area's place: what is running is no part
   * of a set-up, so nothing starts or stops by itself.
   */
  keepRunning?(next: T, now: T): T;
  /**
   * What a whole backup may bring in: it may be somebody else's file (decision 67), so whatever this area trusts comes
   * from `now`, what this PC holds, and never from the file. Not asked for an undo of a restore on this PC.
   */
  fromBackup?(next: T, now: T): T;
  /** The value as a backup saved for the streamer holds it, where that is less than it holds. The copy a restore keeps on this PC for its undo holds all of it. */
  forBackup?(value: T): T;
  /** What `setPart` changes. */
  readonly parts?: AreaParts<T>;
  /** Key names the credential guard should not flag for this area (see guard.ts). */
  readonly allowCredentialKeys?: readonly string[];
}

const AREA_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** Checks a definition once, up front, so a gap in the migration chain fails at start-up, not on a user's machine. */
export function defineArea<T>(def: AreaDefinition<T>): AreaDefinition<T> {
  const fail = (why: string): never => {
    throw new SettingsError("invalid-definition", `Settings area "${def.name}": ${why}`, [def.name]);
  };
  if (!AREA_NAME.test(def.name)) fail("name must match /^[a-z][a-z0-9-]{0,31}$/");
  if (!Number.isInteger(def.version) || def.version < 1) fail("version must be an integer from 1");
  const froms = (def.migrations ?? []).map((m) => m.from);
  for (let v = 1; v < def.version; v++) {
    const count = froms.filter((f) => f === v).length;
    if (count !== 1) fail(`needs exactly one migration from version ${v}, found ${count}`);
  }
  if (froms.some((f) => f >= def.version || f < 1)) fail("has a migration outside 1..version-1");
  return Object.freeze({ ...def });
}

/** The on-disk shape of every settings document. */
export interface SettingsDocument {
  schemaVersion: number;
  data: unknown;
}

export function encodeDocument(schemaVersion: number, data: unknown): string {
  return `${JSON.stringify({ schemaVersion, data }, null, 2)}\n`;
}

export function isDocument(value: unknown): value is SettingsDocument {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const v = (value as { schemaVersion?: unknown }).schemaVersion;
  return Number.isInteger(v) && (v as number) >= 1 && Object.hasOwn(value, "data");
}

export type BadReason = "invalid-json" | "bad-envelope" | "migration-failed" | "invalid-data";

export type Interpretation<T> =
  { kind: "ok"; value: T; fromVersion: number } | { kind: "too-new"; document: SettingsDocument } | { kind: "bad"; reason: BadReason };

/** Runs migrations from `version` up to the area's current version, then `parse`. */
export function upgrade<T>(def: AreaDefinition<T>, doc: SettingsDocument): Interpretation<T> {
  if (doc.schemaVersion > def.version) return { kind: "too-new", document: doc };
  let data = doc.data;
  try {
    for (let v = doc.schemaVersion; v < def.version; v++) {
      const step = def.migrations?.find((m) => m.from === v);
      if (!step) return { kind: "bad", reason: "migration-failed" };
      // Round-trip through JSON so each migration sees exactly what a file would hold.
      data = JSON.parse(JSON.stringify(step.migrate(data))) as unknown;
    }
  } catch {
    return { kind: "bad", reason: "migration-failed" };
  }
  try {
    return { kind: "ok", value: def.parse(data), fromVersion: doc.schemaVersion };
  } catch {
    const isObject = typeof data === "object" && data !== null && !Array.isArray(data);
    if (def.salvage && isObject) return { kind: "ok", value: def.salvage(data), fromVersion: doc.schemaVersion };
    return { kind: "bad", reason: "invalid-data" };
  }
}

/** Decodes a document's text and brings it to the current version. Never throws. */
export function interpret<T>(def: AreaDefinition<T>, text: string): Interpretation<T> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    // Deliberately drop the JSON.parse message: V8 quotes a slice of the file in it.
    return { kind: "bad", reason: "invalid-json" };
  }
  if (!isDocument(raw)) return { kind: "bad", reason: "bad-envelope" };
  return upgrade(def, raw);
}

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
