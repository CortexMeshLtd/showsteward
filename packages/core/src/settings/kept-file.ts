/**
 * A small JSON file the Core keeps beside the settings areas (the Activity list, what assistants have
 * done), held to the same rules as an area:
 *
 * - A file that is there but could not be read (locked by antivirus or a backup) is never written
 *   over. It is tried again, sooner at first, and only then is anything saved.
 * - A damaged file is moved aside, not replaced; if that fails it counts as one that can't be read.
 * - A save that failed is kept and tried again.
 *
 * `problem()` words either for Diagnostics while it lasts.
 */
import type { Logger } from "../ports/index.js";
import type { SettingsFileSystem } from "./fs.js";
import { READ_RETRY_MS, retryWait, SAVE_RETRY_MS } from "./store.js";

export interface KeptFileDeps {
  file: string;
  fs: Pick<SettingsFileSystem, "readText" | "writeAtomic" | "rename">;
  logger: Logger;
  /** Names it in a sentence: "the Activity list". */
  what: string;
  /** How long after a change it is written. */
  saveAfterMs: number;
  /** Takes in the file's text, beside what has been noted since the start. Throws when the text is damaged. */
  read: (text: string, late: boolean) => void;
  /** What to write. */
  text: () => string;
  /** Default: setTimeout, unref'd. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export interface KeptFile {
  /** Reads the file. Never throws. */
  load(): Promise<void>;
  /** Something changed: it is written a moment later. */
  changed(): void;
  /** Writes now what is waiting. Never throws. */
  save(): Promise<void>;
  /** Writes what is waiting and tries no more. */
  stop(): Promise<void>;
  /** Words for Diagnostics (app/health.ts joins them) while the file can't be read or saved, else null. */
  problem(): string | null;
}

export function createKeptFile(deps: KeptFileDeps): KeptFile {
  const log = deps.logger;
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  let dirty = false;
  let unread = false;
  let readFailures = 0;
  let saveFailures = 0;
  let stopped = false;
  let cancelTimer: (() => void) | null = null;
  let work: Promise<void> = Promise.resolve();

  const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));

  function soon(ms: number): void {
    if (stopped) return;
    cancelTimer ??= setTimer(() => {
      cancelTimer = null;
      void save();
    }, ms);
  }

  async function tryLoad(): Promise<void> {
    const late = unread;
    let text: string | null;
    try {
      text = await deps.fs.readText(deps.file);
      if (text !== null) {
        try {
          deps.read(text, late);
        } catch (err) {
          // Damaged: kept beside the new one, never replaced by it.
          await deps.fs.rename(deps.file, `${deps.file}.unreadable`);
          log.warn(`${deps.what} could not be read back; the file was moved aside and a new one starts`, { error: words(err) });
        }
      }
      unread = false;
      readFailures = 0;
    } catch (err) {
      unread = true;
      log.warn(`${deps.what} could not be read; trying again before anything is saved over it`, { error: words(err) });
      soon(retryWait(READ_RETRY_MS, readFailures++));
    }
  }

  async function write(): Promise<void> {
    if (unread) await tryLoad();
    if (unread || !dirty) return;
    dirty = false;
    try {
      await deps.fs.writeAtomic(deps.file, deps.text());
      saveFailures = 0;
    } catch (err) {
      dirty = true;
      log.warn(`${deps.what} could not be saved; trying again`, { error: words(err) });
      soon(retryWait(SAVE_RETRY_MS, saveFailures++));
    }
  }

  function save(): Promise<void> {
    cancelTimer?.();
    cancelTimer = null;
    work = work.then(write);
    return work;
  }

  return {
    load: () => (work = work.then(tryLoad)),
    changed() {
      dirty = true;
      soon(deps.saveAfterMs);
    },
    save,
    async stop() {
      stopped = true;
      await save();
    },
    problem() {
      if (unread) return `${deps.what} could not be read, so the file is left as it is and nothing is saved over it; ShowSteward keeps trying`;
      return saveFailures > 0 ? `${deps.what} could not be saved, and ShowSteward keeps trying` : null;
    },
  };
}
