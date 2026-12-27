/**
 * The window process's end of sharing a theme of the streamer's own (S-O10; decision 73). The page
 * names the theme; this process picks the file and hands the path to the Core, so a page can never
 * make the Core write a file of its choosing, or have one opened that ShowSteward didn't make.
 *
 *   exportFile   Videos\ShowSteward\Exports\<name>.showsteward.html (or .showsteward-theme), a number added rather than overwriting
 *   saveCopy     the save dialog -> overlayThemes.export
 *   makePage     the exports folder -> overlayThemes.makePage, with a picture and font this window was given
 *   openPage     a page made here, in the streamer's own browser
 *   showFile     a file made here, selected in the file manager
 *   pagePicture  the real page, made in a temp folder and drawn by theme-page-picture.ts
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { shell } from "electron";
import type { IpcClient } from "@showsteward/core/ipc-client";
import {
  ownThemeExportParamsSchema,
  ownThemeIdSchema,
  THEME_PAGE_EXTENSION,
  themeExportKindSchema,
  themePageFileName,
  themePageMakeParamsSchema,
  type AppContract,
  type OwnThemeExportResult,
  type ThemeExportKind,
} from "@showsteward/protocol";
import type { BridgeResponse } from "./api.js";
import { exportedFiles, type ExportsOptions } from "./exported-files.js";
import type { FileGrants } from "./file-grants.js";
import { exists, fileNameOf } from "./theme-files.js";
import { pictureOfPage } from "./theme-page-picture.js";
import { THEME_CHANNELS, type ThemeExported } from "./themes-api.js";
import { handle, refuse, stopHandling } from "./trusted.js";

const looksSchema = ownThemeExportParamsSchema.shape.looks;
const makeSchema = themePageMakeParamsSchema.omit({ path: true });
const GONE = "That theme is not there any more.";
const NOT_YOURS = "Only your own themes can be exported.";

export function startThemesHost(client: IpcClient<AppContract>, grants: FileGrants, options: ExportsOptions = {}): () => void {
  const files = exportedFiles(options);
  /** The handles of those that are pages. */
  const pages = new Set<string>();

  const nameOf = async (id: string): Promise<string | null> => {
    const { themes } = await client.request("overlayThemes.list", {});
    return themes.find((theme) => theme.id === id)?.name ?? null;
  };

  const write = async (file: string, kind: ThemeExportKind, run: () => Promise<OwnThemeExportResult>): Promise<BridgeResponse> => {
    const exported: ThemeExported = { ...(await files.write(file, run)), kind };
    if (exported.file && kind === "page") pages.add(exported.file);
    return { ok: true, result: exported };
  };
  // Long enough for a smaller copy of a big picture to be made.
  const SLOW = { timeoutMs: 180_000 };

  handle(THEME_CHANNELS.exportFile, async (_event, raw, rawOptions) => {
    const id = ownThemeIdSchema.safeParse(raw);
    const { kind: rawKind, remember, looks: rawLooks } = (rawOptions ?? {}) as Record<string, unknown>;
    const wanted = themeExportKindSchema.safeParse(rawKind);
    const looks = looksSchema.safeParse(rawLooks);
    if (!id.success || !wanted.success || !looks.success) return refuse("bad_request", NOT_YOURS);
    const name = await nameOf(id.data).catch(() => null);
    if (name === null) return refuse("bad_request", GONE);
    const kind = wanted.data;
    const file = await files.free(fileNameOf(name, kind));
    return write(file, kind, () =>
      client.request("overlayThemes.export", { id: id.data, path: file, kind, remember: remember === true, looks: looks.data }, SLOW),
    );
  });

  handle(THEME_CHANNELS.saveCopy, async (event, raw, rawKind, rawLooks) => {
    const id = ownThemeIdSchema.safeParse(raw);
    const wanted = themeExportKindSchema.safeParse(rawKind);
    const looks = looksSchema.safeParse(rawLooks);
    if (!id.success || !wanted.success || !looks.success) return refuse("bad_request", NOT_YOURS);
    const name = await nameOf(id.data).catch(() => null);
    if (name === null) return refuse("bad_request", GONE);
    const kind = wanted.data;
    const chosen = await files.chooseCopy(event, { title: "Save a copy of the theme", fileName: fileNameOf(name, kind), kind });
    if (!chosen) return { ok: true, result: null };
    const { file, replace } = chosen;
    return write(file, kind, () => client.request("overlayThemes.export", { id: id.data, path: file, kind, replace, looks: looks.data }, SLOW));
  });

  handle(THEME_CHANNELS.makePage, async (event, raw) => {
    const { picture = null, font = null, ...rest } = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const page = makeSchema.safeParse({ ...rest, picture, font });
    if (!page.success) return refuse("bad_request", "Give the theme a name of up to 40 characters, and pick what it starts from.");
    for (const file of [page.data.picture, page.data.font]) {
      if (file !== null && !grants.allows(event.sender, file))
        return refuse("forbidden", "ShowSteward only reads files you choose on this window. Choose the file again.");
    }
    const file = await files.free(themePageFileName(page.data.name));
    return write(file, "page", () => client.request("overlayThemes.makePage", { ...page.data, path: file }, SLOW));
  });

  handle(THEME_CHANNELS.openPage, async (_event, raw) => {
    const page = typeof raw === "string" && pages.has(raw) ? files.fileOf(raw) : null;
    if (page === null) return refuse("forbidden", "ShowSteward only opens theme pages it made itself.");
    if (!(await exists(page))) return refuse("bad_request", "The page isn't there any more. It may have been moved or deleted.");
    const problem = await shell.openPath(page);
    return problem ? refuse("internal", "Your browser didn't open the page. Open it from its folder instead.") : { ok: true, result: null };
  });

  handle(THEME_CHANNELS.showFile, (_event, raw) => files.show(raw));

  handle(THEME_CHANNELS.pagePicture, async (_event, raw, rawLooks) => {
    const id = ownThemeIdSchema.safeParse(raw);
    const looks = looksSchema.safeParse(rawLooks);
    if (!id.success || !looks.success) return refuse("bad_request", NOT_YOURS);
    const folder = await mkdtemp(path.join(os.tmpdir(), "showsteward-page-"));
    try {
      const file = path.join(folder, `theme${THEME_PAGE_EXTENSION}`);
      const result = await client.request("overlayThemes.export", { id: id.data, path: file, kind: "page", looks: looks.data }, SLOW);
      // Export works without its picture, so one that can't be drawn is only left out.
      return { ok: true, result: result.saved ? await pictureOfPage(file).catch(() => null) : null };
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  return () => stopHandling(Object.values(THEME_CHANNELS));
}
