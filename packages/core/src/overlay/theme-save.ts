/**
 * Writing an exported theme (S-O10, S-O44): whole or not at all, never over a file that is there
 * unless the streamer said so in the save dialog, and each failure in words with a way round it.
 */
import { randomBytes } from "node:crypto";
import { open, rename, rm, writeFile } from "node:fs/promises";
import type { ThemeExportKind } from "@showsteward/protocol";
import { driveOf } from "./theme-file.js";

const MB = 1024 * 1024;
export const sizeWords = (bytes: number): string =>
  bytes >= MB ? `${(bytes / MB).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export interface NotSaved {
  readonly saved: false;
  readonly title: string;
  readonly reason: string;
  readonly bytes: number;
}

/** Null once the file is there; otherwise why it isn't. */
export async function saveThemeAs(file: string, bytes: Buffer, options: { kind: ThemeExportKind; replace: boolean }): Promise<NotSaved | null> {
  const partial = `${file}.${randomBytes(4).toString("hex")}.partial`;
  /** An empty file of ours holds the name, so nothing that arrives meanwhile is written over. */
  let holding = false;
  try {
    if (!options.replace) {
      await (await open(file, "wx")).close();
      holding = true;
    }
    await writeFile(partial, bytes, { flag: "wx" });
    await rename(partial, file);
    return null;
  } catch (err) {
    await rm(partial, { force: true }).catch(() => undefined);
    if (holding) await rm(file, { force: true }).catch(() => undefined);
    const failed = (title: string, reason: string): NotSaved => ({ saved: false, bytes: bytes.length, title, reason });
    switch ((err as NodeJS.ErrnoException).code) {
      case "ENOSPC": {
        const drive = driveOf(file);
        return failed(
          `There isn't enough space on ${drive ? `drive ${drive}` : "that drive"}`,
          `The ${options.kind} needs ${sizeWords(bytes.length)}. Free some space, or save it somewhere else, such as a USB stick.`,
        );
      }
      case "EEXIST":
        return failed("A file of that name is there already", "Nothing was written over it. Try again, or save it somewhere else.");
      case "EACCES":
      case "EPERM":
      case "EROFS":
        return failed("That folder can't be written to", "Save it somewhere else, such as your Documents folder.");
      case "ENOENT":
      case "ENODEV":
      case "ENXIO":
      case "EIO":
        return failed("The drive isn't there any more", "It may have been removed. Put it back and try again, or save it somewhere else.");
      default:
        return failed("The file couldn't be saved", (err instanceof Error ? err.message : String(err)).slice(0, 500));
    }
  }
}
