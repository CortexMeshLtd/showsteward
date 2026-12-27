/**
 * What a pack's import has added so far (../settings/journal.ts), in `pack-import.json` in the data folder: the next
 * start takes away what one that was cut short had added (pack-files.ts `recover`).
 */
import { createHash } from "node:crypto";
import type { AnimationDocument, Asset } from "@showsteward/protocol";
import type { Clock } from "../ports/index.js";
import { createJournal, type JournalDeps } from "../settings/index.js";

export interface PackImportRecord {
  readonly format: "showsteward-pack-import";
  readonly version: 1;
  /** It was all added, and only this file could not be deleted: nothing is to be taken away. */
  readonly done: boolean;
  /** Files new to the media library, as they were added. */
  readonly files: readonly { readonly id: string; readonly name: string; readonly streamSafety: string }[];
  /** Animations about to be added, with what they hold (`contentHash`). */
  readonly animations: readonly { readonly id: string; readonly hash: string }[];
  /** Commands about to be added, by name: none answered to these words at `commandsFrom`. */
  readonly commands: readonly string[];
  readonly commandsFrom: number;
}

const listOf = (value: unknown, keys: readonly string[]): boolean =>
  Array.isArray(value) &&
  value.every((v) => typeof v === "object" && v !== null && keys.every((key) => typeof (v as Record<string, unknown>)[key] === "string"));

function isRecord(value: unknown): value is PackImportRecord {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.format === "showsteward-pack-import" &&
    v.version === 1 &&
    typeof v.done === "boolean" &&
    listOf(v.files, ["id", "name", "streamSafety"]) &&
    listOf(v.animations, ["id", "hash"]) &&
    Array.isArray(v.commands) &&
    v.commands.every((name) => typeof name === "string") &&
    typeof v.commandsFrom === "number"
  );
}

/** A document's content, whatever order its keys are in. */
export function contentHash(document: AnimationDocument): string {
  const text = JSON.stringify(document, (_key, value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value,
  );
  return createHash("sha256").update(text).digest("hex");
}

export interface ImportRecord {
  /** Starts one. Like the notes, it throws when it can't be written: the import then adds nothing more. */
  begin(): Promise<void>;
  /** A file that has just been added. */
  file(asset: Pick<Asset, "id" | "name" | "streamSafety">): Promise<void>;
  /** The animations about to be added, in place of any said before. */
  animations(documents: readonly AnimationDocument[]): Promise<void>;
  /** The commands about to be added. */
  commands(names: readonly string[]): Promise<void>;
  /** The import ended, added or undone. False when neither the file's end nor its "done" could be written. */
  end(): Promise<boolean>;
  /** What an import that never ended left behind; null when there is none, or it can't be told. */
  left(): Promise<PackImportRecord | null>;
}

export function createImportRecord(deps: JournalDeps & { clock: Clock }): ImportRecord {
  const empty = (): PackImportRecord => ({
    format: "showsteward-pack-import",
    version: 1,
    done: false,
    files: [],
    animations: [],
    commands: [],
    commandsFrom: 0,
  });
  const { write: save, end, left } = createJournal(deps, "a pack's import", { ...empty(), done: true }, isRecord);
  let now = empty();
  const write = (next: PackImportRecord): Promise<void> => {
    now = next;
    return save(next);
  };
  return {
    begin: () => write(empty()),
    file: ({ id, name, streamSafety }) => write({ ...now, files: [...now.files, { id, name, streamSafety }] }),
    animations: (documents) => write({ ...now, animations: documents.map((d) => ({ id: d.id, hash: contentHash(d) })) }),
    commands: (names) => write({ ...now, commands: [...names], commandsFrom: deps.clock.now().getTime() }),
    end,
    left,
  };
}
