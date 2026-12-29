/**
 * Opening a shared animation by double-clicking it (S-A14). The installer registers the package
 * extension (electron-builder.config.mjs, fileAssociations), so the system starts ShowSteward with
 * the file: on Windows as an argument (at first start in process.argv; when the window process is
 * already running, in the 'second-instance' argv), on a Mac as the 'open-file' event.
 *
 * Anything else on a command line is ignored without a word: only an absolute path to an existing
 * regular file ending in the package extension is opened. The window process then grants exactly
 * that file to the Studio window (file-grants.ts) and opens the window at IMPORT_OPENED_ROUTE; the
 * Import screen asks for "the file I was opened with" (packages.given), never naming a path, and the
 * window process inspects it as it would a file chosen in its own open dialog.
 *
 * Pure apart from the file check (whose stat is passed in for tests).
 */
import type { Stats } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { ASSET_LIMITS, PACKAGE_EXTENSION } from "@showsteward/protocol";
import type { FileGrants } from "../bridge/file-grants.js";

/** The Studio route the Import screen takes "the file ShowSteward was opened with" from (a WINDOW_ROUTE). */
export const IMPORT_OPENED_ROUTE = "#overlay-themes/animations/import/opened";

/** True for a path worth checking on disk: absolute, of a sane length, and ending in the package extension. */
export function looksLikePackagePath(file: unknown): file is string {
  return (
    typeof file === "string" &&
    file.length > PACKAGE_EXTENSION.length &&
    file.length <= ASSET_LIMITS.maxPathLength &&
    !file.includes("\0") &&
    !file.startsWith("-") &&
    path.isAbsolute(file) &&
    file.toLowerCase().endsWith(PACKAGE_EXTENSION)
  );
}

/**
 * The package file a command line asks to open: the last argument that looks like one (a selection
 * opened at once starts one process per file on Windows, so there is normally one). Switches,
 * the app's own folder (in development) and anything Chromium adds are left alone.
 */
export function packageArg(argv: readonly string[]): string | null {
  for (let i = argv.length - 1; i >= 1; i--) {
    if (looksLikePackagePath(argv[i])) return argv[i]!;
  }
  return null;
}

/** The file to open, or null: it must look right and be an existing regular file (not a folder or a device). */
export async function openablePackage(file: unknown, statFile: (file: string) => Promise<Pick<Stats, "isFile">> = stat): Promise<string | null> {
  if (!looksLikePackagePath(file)) return null;
  const resolved = path.resolve(file);
  try {
    return (await statFile(resolved)).isFile() ? resolved : null;
  } catch {
    return null;
  }
}

/**
 * The file each window was opened with, waiting for its Import screen to ask. Giving grants the
 * file to that window through the file grants; taking it hands it over once, and only while the
 * grant still stands (a new page in the window starts with nothing granted).
 */
export interface GivenPackages {
  give(owner: object, file: string): void;
  take(owner: object): string | null;
}

export function createGivenPackages(grants: FileGrants): GivenPackages {
  const waiting = new WeakMap<object, string>();
  return {
    give(owner, file) {
      grants.grant(owner, [file]);
      waiting.set(owner, file);
    },
    take(owner) {
      const file = waiting.get(owner);
      waiting.delete(owner);
      return file !== undefined && grants.allows(owner, file) ? file : null;
    },
  };
}
