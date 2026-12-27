/**
 * What an import has added so far, on the disk before each thing is added (lesson 7): a file in the data folder, there only
 * while one runs. When ShowSteward stops part-way (a crash, the power), the next start finds it and takes away what was
 * added, so importing again doesn't add second copies.
 */
import type { Logger } from "../ports/index.js";
import type { SettingsFileSystem } from "./fs.js";

export interface Journal<T> {
  /** Throws when it can't be written: the import then adds nothing more. */
  readonly write: (now: T) => Promise<void>;
  /** The import ended, added or undone. False when neither the file's end nor its "done" could be written. */
  readonly end: () => Promise<boolean>;
  /** What an import that never ended left behind; null when there is none, or it can't be told. */
  readonly left: () => Promise<T | null>;
}

export interface JournalDeps {
  file: string;
  fs: Pick<SettingsFileSystem, "readText" | "writeAtomic" | "remove">;
  logger: Logger;
}

/** `done`: it was all added, and only the file could not be deleted, so nothing is to be taken away. `what`: "a pack's import". */
export function createJournal<T extends { readonly done: boolean }>(
  deps: JournalDeps,
  what: string,
  done: T,
  isRecord: (value: unknown) => value is T,
): Journal<T> {
  const { file, fs, logger: log } = deps;
  const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));
  const write = (now: T): Promise<void> => fs.writeAtomic(file, `${JSON.stringify(now)}\n`);
  return {
    write,
    async end() {
      try {
        await fs.remove(file);
        return true;
      } catch (err) {
        log.warn(`the record of ${what} could not be deleted`, { error: words(err) });
      }
      return write(done).then(
        () => true,
        () => false,
      );
    },
    async left() {
      let text: string | null;
      try {
        text = await fs.readText(file);
      } catch (err) {
        // By the next start the streamer may have used what it lists, so it is not kept for then.
        log.warn(`the record of ${what} could not be read, so what it added stays`, { error: words(err) });
        return null;
      }
      if (text === null) return null;
      try {
        const record: unknown = JSON.parse(text);
        if (isRecord(record)) return record.done ? null : record;
      } catch {
        // Damaged: said below.
      }
      log.warn(`the record of ${what} is damaged, so what it added stays`);
      return null;
    },
  };
}
