/**
 * Looks on their way in and out of files (decisions 72, 73 and 76; S-O38, S-O51 to S-O55, S-O78), for a look's own file and
 * for themes (../overlay/own-themes.ts). What a file holds is read and checked in ../look-files; this gives it a place.
 *
 * - Nothing that arrives is kept until it is named by the hash the streamer said "Keep it" to. Until then only its picture
 *   can be drawn: in the same closed frame as every look, from a temp folder that goes with the next file checked.
 * - A look's own file becomes the draft of one place in a theme, and waits for the theme's Save like anything typed.
 * - With a theme, `bring` does the slow part (its pictures and fonts, re-saved through the media library), and `add` works
 *   out the rest, so the versions it goes by are the ones there now: the theme's first HTML for each kind, or its next version.
 */
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ASSET_MIME,
  isLookWidgetType,
  LOOK_FILE_LIMITS,
  LOOK_LIMITS,
  linesNaming,
  lookContentSchema,
  looksOfTheme,
  lookPlaceType,
  withLookAt,
  writeLookText,
  type AddedLook,
  type ArrivedLookInfo,
  type LeavingLook,
  type LookAuthor,
  type LookContent,
  type LookDocument,
  type LookExportResult,
  type LookFile,
  type LookFileInspection,
  type LookHome,
  type LookPlace,
  type LookProblem,
  type LookRefusal,
  type LookResult,
  type LookType,
  type SavedLook,
  type ThemeHtml,
} from "@showsteward/protocol";
import { assetsArea, type AssetStore } from "../assets/index.js";
import {
  lookFileBytes,
  lookHash,
  readLookFile,
  readLooks,
  sha32,
  usedFiles,
  type ArrivedFile,
  type ArrivedLook,
  type CarriedLook,
} from "../look-files/index.js";
import { sizeWords } from "../media-convert/index.js";
import { lookPageBytes, ownThemesArea, saveThemeAs, type BroughtLooks, type LooksForOnes, type ThemeLookFiles } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { areaChange, type Settings } from "../settings/index.js";
import { widgetLooksArea } from "./area.js";
import {
  contentFor,
  currentVersion,
  freeLookId,
  FULL,
  isNamed,
  lookAt,
  lookDocument,
  lookKindName,
  newLook,
  versionOf,
  whatFor,
  withNextVersion,
} from "./looks.js";
import type { WidgetLooks } from "./widget-looks.js";

export interface ArrivingLooksDeps {
  settings: Settings;
  looks: Pick<WidgetLooks, "check" | "drawMs" | "undrawable" | "draftAt">;
  assets: Pick<AssetStore, "import" | "remove" | "resolve">;
  clock: Clock;
  logger: Logger;
  /** What the streamer's channel is called, to look for before a look is shared. */
  channelNames: () => readonly string[];
  /** Default: the system's temp folder. */
  tempDir?: string;
  newId?: () => string;
}

/** A refusal in words for the streamer. */
export class LookFileError extends Error {}

const FILE: LookAuthor = { who: "file", name: null };
export const CHANGED_FILE = "The file has changed since you looked at it. Look at it again first. Nothing was added.";
const NOT_PASSED = "This HTML can't be used as it is. Nothing was added.";

export interface ArrivingLooks extends ThemeLookFiles {
  /** The frame of a look not added yet, and its files. Null for any other. */
  document(id: string, hash: string): LookDocument | null;
  file(id: string, hash: string, name: string): { root: string; file: string; contentType: string; immutable: boolean } | null;
  inspectFile(file: string): Promise<LookFileInspection>;
  /** Makes it the draft of this place. `withProblems`: also one that didn't pass, to put right in the editor. */
  importFile(input: { path: string; hash: string; home: LookHome; withProblems: boolean }): Promise<LookResult>;
  exportCheck(id: string): Promise<LeavingLook | null>;
  exportFile(id: string, file: string, replace: boolean): Promise<LookExportResult>;
  /** Clears the temp folder. */
  stop(): Promise<void>;
}

export function createArrivingLooks(deps: ArrivingLooksDeps): ArrivingLooks {
  const { settings, looks, assets } = deps;
  const log = deps.logger.child("arriving-looks");
  const all = (): readonly SavedLook[] => settings.get(widgetLooksArea).looks;
  const now = (): number => deps.clock.now().getTime();

  // ---------------------------------------------------------------- the looks here already

  /** The media library's own copy of a file that arrives: kept to the byte, or as it was re-saved when it came in before. */
  async function already(look: Pick<ArrivedLook, "type" | "html" | "css">, file: ArrivedFile): Promise<string | null> {
    const sha = sha32(file.data);
    const kept = settings
      .get(assetsArea)
      .items.find(
        (i) =>
          i.kind === (file.kind === "font" ? "font" : "image") &&
          (i.id.startsWith(`${sha}.`) || (i.original?.file.startsWith(`${sha}.`) && i.width === file.width && i.height === file.height)),
      );
    if (kept) return kept.id;
    // One that comes with ShowSteward isn't named by what is in it: looked at where a look of the same words has one.
    for (const own of all()) {
      if (own.type !== look.type) continue;
      const { html, css, files } = currentVersion(own);
      const asset = html === look.html && css === look.css ? files.find((f) => f.name === file.name)?.asset : undefined;
      const at = asset === undefined ? null : await assets.resolve(asset);
      const data = at && (await readFile(at.file).catch(() => null));
      if (asset !== undefined && data && sha32(data) === sha) return asset;
    }
    return null;
  }

  // ---------------------------------------------------------------- drawn before it is added

  let shown: {
    folder: string;
    looks: Map<string, { hash: string; document: LookDocument; files: Map<string, { file: string; contentType: string }> }>;
  } | null = null;

  async function clear(): Promise<void> {
    const gone = shown;
    shown = null;
    if (gone) await rm(gone.folder, { recursive: true, force: true }).catch(() => undefined);
  }

  /** Puts the looks' files where the overlay server can read them, and answers with a frame's name for each. */
  async function draw(ready: readonly ArrivedLook[]): Promise<Map<ArrivedLook, { look: string; hash: string }>> {
    await clear();
    const frames = new Map<ArrivedLook, { look: string; hash: string }>();
    if (ready.length === 0) return frames;
    const folder = await mkdtemp(path.join(deps.tempDir ?? tmpdir(), "showsteward-looks-"));
    const kept: NonNullable<typeof shown>["looks"] = new Map();
    const run = randomBytes(6).toString("hex");
    for (const [n, look] of ready.entries()) {
      if (look.type === null || look.hash === null) continue;
      const files = new Map<string, { file: string; contentType: string }>();
      for (const [m, { name, data, format }] of look.files.entries()) {
        // By number: a name that is fine in a look may not be one Windows allows.
        const file = path.join(folder, `${n}-${m}`);
        await writeFile(file, data);
        files.set(name, { file, contentType: ASSET_MIME[format] });
      }
      const id = `arriving-${run}-${n}`;
      kept.set(id, { hash: look.hash, files, document: { ...lookDocument(look.type, { ...look, files: [] }), files: [...files.keys()] } });
      frames.set(look, { look: id, hash: look.hash });
    }
    // Two files checked at once: the last one stays.
    await clear();
    shown = { folder, looks: kept };
    return frames;
  }

  async function describe(arrived: readonly ArrivedLook[]): Promise<ArrivedLookInfo[]> {
    const frames = await draw(arrived.filter((l) => l.ok));
    return arrived.map((look): ArrivedLookInfo => {
      const { type, html, css } = look;
      const ready = look.ok && type !== null;
      return {
        state: ready ? "ready" : look.newer ? "newer" : "problems",
        name: look.name.slice(0, 200),
        widget: look.widget.slice(0, 200),
        type,
        hash: look.hash,
        bytes: Buffer.byteLength(html) + Buffer.byteLength(css),
        html: ready ? { line: look.htmlLine, text: html } : null,
        css: ready ? { line: look.cssLine, text: css } : null,
        files: look.files.slice(0, LOOK_LIMITS.files).map((f) => ({ name: f.name, kind: f.kind, bytes: f.data.length })),
        frame: frames.get(look) ?? null,
        problems: look.problems.map((p) => ({ ...p, short: p.short.slice(0, 120), text: p.text.slice(0, 400) })),
        errors: look.errors,
      };
    });
  }

  // ---------------------------------------------------------------- coming in

  async function dropFiles(made: readonly string[]): Promise<void> {
    for (const id of made)
      await assets
        .remove(id, { onlyForTheme: true })
        .catch((err: unknown) => log.warn("could not delete a look's file", { asset: id, error: err instanceof Error ? err.message : String(err) }));
  }

  /** Copies the files into the media library, or finds them there. Those it made go in `made`. */
  async function filesOf(look: ArrivedLook, folder: string, made: string[], noted?: LooksForOnes["noted"]): Promise<LookFile[]> {
    const files: LookFile[] = [];
    for (const [n, file] of look.files.entries()) {
      let asset = await already(look, file);
      if (asset === null) {
        const at = path.join(folder, String(n));
        await writeFile(at, file.data);
        const result = await assets.import({ path: at, name: file.name, resave: true, forTheme: true, fullSize: true });
        if (!result.added) throw new LookFileError(`${file.name}, in ${look.name}, couldn't be added: ${result.reason} Nothing was added.`);
        if (!result.duplicate) {
          made.push(result.asset.id);
          await noted?.(result.asset.id);
        }
        if (result.asset.kind !== (file.kind === "font" ? "font" : "image"))
          throw new LookFileError(`${file.name}, in ${look.name}, isn't a ${file.kind} a widget's HTML can use. Nothing was added.`);
        asset = result.asset.id;
      }
      files.push({ name: file.name, asset });
    }
    return files;
  }
  async function inTemp<T>(run: (folder: string) => Promise<T>): Promise<T> {
    const folder = await mkdtemp(path.join(deps.tempDir ?? tmpdir(), "showsteward-look-"));
    try {
      return await run(folder);
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async function bring(kept: readonly ArrivedLook[], from: string, { ones, noted }: LooksForOnes = { ones: [] }): Promise<BroughtLooks> {
    const made: string[] = [];
    const ready: { type: LookType; place: LookPlace; content: LookContent }[] = [];
    const each: { look: ArrivedLook; widget?: string }[] = [...kept.map((look) => ({ look })), ...ones];
    try {
      for (const { look, widget } of each) {
        const { type } = look;
        if (!look.ok || type === null || (widget !== undefined && !isLookWidgetType(type))) throw new LookFileError(NOT_PASSED);
        // Known once its picture has been drawn, which is where it is looked at.
        if ((look.hash === null ? 0 : (looks.drawMs(look.hash) ?? 0)) > LOOK_LIMITS.draw.mostMs)
          throw new LookFileError(`${look.name} is too slow to draw, so it could slow your stream. Nothing was added.`);
        const undrawable = look.hash === null ? null : looks.undrawable(look.hash);
        if (undrawable !== null) throw new LookFileError(`${look.name} can't be added. ${undrawable} Nothing was added.`);
        const files = await inTemp((folder) => filesOf(look, folder, made, noted));
        const place: LookPlace = widget !== undefined && isLookWidgetType(type) ? { kind: "widget", type, widget } : { kind: "type", type };
        ready.push({ type, place, content: contentFor(type, { ...look, files }) });
      }
    } catch (err) {
      await dropFiles(made);
      throw err;
    }
    const ofTheme = (theme: string): SavedLook[] => all().filter((l) => l.home.theme === theme);
    /** The theme's looks as `add` found them, and as it left them. */
    let before: readonly SavedLook[] = [];
    let after: readonly SavedLook[] = [];
    return {
      add(theme, has) {
        const at = now();
        before = ofTheme(theme);
        let list = [...all()];
        let html: ThemeHtml = { looks: has.looks, ones: has.ones };
        const named = new Set(looksOfTheme(has));
        const added = ready.map(({ type, place, content }): AddedLook => {
          const home: LookHome = { theme, place };
          const mine = lookAt(list, home);
          // The next version of what the theme has. The streamer's own draft of it stays.
          const look: SavedLook = mine
            ? { ...withNextVersion(mine, content, { by: FILE, from, at }), held: false }
            : newLook(freeLookId(list, deps.newId), home, [versionOf(type, content, { number: 1, by: FILE, from, at })]);
          list = mine ? list.map((l) => (l === mine ? look : l)) : [look, ...list];
          html = withLookAt(html, home.place, look.id);
          return { id: look.id, type, how: mine && named.has(mine.id) ? "next-version" : "added" };
        });
        if (list.length > LOOK_LIMITS.looks) throw new LookFileError(`${FULL} Nothing was added.`);
        after = list.filter((l) => l.home.theme === theme);
        return { added, html, change: added.length > 0 ? areaChange(widgetLooksArea, () => ({ looks: list })) : null };
      },
      undo: (theme, isNew) =>
        areaChange(widgetLooksArea, (saved) => ({
          looks: saved.looks.flatMap((look) => {
            if (look.home.theme !== theme) return [look];
            const was = before.find((l) => l.id === look.id);
            return isNew || !was ? [] : [was];
          }),
        })),
      // Stopped for being slow is no change of the streamer's.
      changedSince(theme) {
        const seen = (list: readonly SavedLook[]): string => JSON.stringify(list.map((l) => [l.id, l.revision]).sort());
        return seen(ofTheme(theme)) !== seen(after);
      },
      dropFiles: () => dropFiles(made),
    };
  }

  // ---------------------------------------------------------------- going out

  /** `byItself`: for a file of its own, called by its theme too: "Creeper Cosy goal bar", where the theme's file has "Goal bar". */
  async function leaving(id: string, byItself = false): Promise<{ info: LeavingLook; look: CarriedLook | null } | null> {
    const saved = all().find((l) => l.id === id);
    const theme = saved && settings.get(ownThemesArea).themes.find((t) => t.id === saved.home.theme);
    if (!saved || !theme) return null;
    const { type } = saved;
    const kind = lookKindName(type);
    const name = byItself ? `${theme.name.slice(0, LOOK_LIMITS.name - kind.length - 1).trimEnd()} ${kind.toLowerCase()}` : kind;
    const version = currentVersion(saved);
    const { html, css, ownWay } = version;
    let why: string | null = null;
    if (!isNamed(saved, theme)) why = "It isn't saved in its theme yet. Save the theme first.";
    else if (saved.held) why = "It came from a file or a backup, and is waiting for you to look at it.";
    else if (saved.stopped?.hash === version.hash)
      why = saved.stopped.why ? "It is switched off, because it stopped answering." : "It is switched off, because it was slowing your stream.";
    else if (!looks.check(type, version).ok) why = "It doesn't pass the checks any more. Open it in the editor to see why.";
    const files: { name: string; data: Buffer }[] = [];
    if (why === null)
      for (const { name: file, asset } of usedFiles(version, version.files)) {
        const at = await assets.resolve(asset);
        const data = at && (await readFile(at.file).catch(() => null));
        if (data) files.push({ name: file, data });
        else why ??= `Its file ${file} is missing from your media library.`;
      }
    const look: CarriedLook = { name, type, html, css, files, ...(ownWay ? { ownWay } : {}) };
    if (why === null) {
      // Read as the other end will: what can't come back the same doesn't go.
      const [back] = await readLooks([{ text: writeLookText(look), line: 1, files }]);
      const problem = back?.problems.find((p) => p.severity === "error");
      if (problem) why = problem.text;
      else if (!back || back.name !== name || lookHash(type, { ...back, files: [] }) !== lookHash(type, { html, css, ownWay, files: [] }))
        why = "It has a letter in it that can't be written in a file.";
    }
    const texts = [
      ["html", html],
      ["css", css],
    ] as const;
    const info: LeavingLook = {
      id,
      name,
      type,
      bytes: Buffer.byteLength(html) + Buffer.byteLength(css) + files.reduce((sum, f) => sum + f.data.length, 0),
      files: files.map((f) => f.name),
      pageBytes: why === null ? lookPageBytes(look) : 0,
      why: why?.slice(0, 300) ?? null,
      says: texts
        .flatMap(([part, text]) => linesNaming(text, deps.channelNames()).map((p) => ({ part, line: p.line, word: p.word.slice(0, 60) })))
        .slice(0, 10),
    };
    return { info, look: why === null ? look : null };
  }

  const refuse = (why: LookRefusal["why"], reason: string, problems: LookProblem[] = []): LookRefusal => ({ ok: false, why, reason, problems, look: null });

  return {
    describe,
    bring,
    leaving: (id) => leaving(id),

    document(id, hash) {
      const found = shown?.looks.get(id);
      return found?.hash === hash ? found.document : null;
    },
    file(id, hash, name) {
      const found = shown?.looks.get(id);
      const file = found?.hash === hash ? found.files.get(name) : undefined;
      return shown && file ? { root: shown.folder, ...file, immutable: false } : null;
    },
    stop: clear,

    async inspectFile(file) {
      const read = await readLookFile(file);
      const bytes = await stat(file).then(
        (s) => s.size,
        () => 0,
      );
      const facts = { name: path.basename(file).slice(-260), bytes };
      if (!read.ok) return { ok: false, file: facts, newer: read.newer, title: read.title, reason: read.reason };
      const [look] = await describe([read.look]);
      return { ok: true, file: facts, look: look! };
    },

    async importFile({ path: file, hash, home, withProblems }) {
      const read = await readLookFile(file);
      if (!read.ok) return refuse("problems", read.reason);
      const { look } = read;
      if (look.hash !== hash || look.type === null) return refuse("stale", CHANGED_FILE);
      const type = lookPlaceType(home.place);
      if (look.type !== type) return refuse("type", `The HTML in this file is for ${whatFor(look.type)}, and this is for ${whatFor(type)}. Nothing was added.`);
      if (!look.ok && !withProblems)
        return refuse(
          "problems",
          NOT_PASSED,
          look.problems.map(({ severity, within, line, short, text }) => ({
            severity,
            where: within?.part ?? "html",
            line: within?.line ?? line,
            short,
            text,
          })),
        );
      const made: string[] = [];
      try {
        const files = await inTemp((folder) => filesOf(look, folder, made));
        const content = lookContentSchema.safeParse(contentFor(type, { ...look, files }));
        if (!content.success) throw new LookFileError("It is too long to open in the editor. Nothing was added.");
        const result = await looks.draftAt(home, content.data, FILE, "From a file");
        if (!result.ok) {
          await dropFiles(made);
          return result;
        }
        await clear();
        log.info("a look's file is a draft now", { id: result.look.id, type });
        return result;
      } catch (err) {
        await dropFiles(made);
        if (err instanceof LookFileError) return refuse("problems", err.message);
        throw err;
      }
    },

    exportCheck: async (id) => (await leaving(id, true))?.info ?? null,

    async exportFile(id, file, replace) {
      const found = await leaving(id, true);
      const failed = (title: string, reason: string, bytes = 0): LookExportResult => ({ saved: false, title, reason, bytes });
      if (!found) return failed("That HTML isn't there any more", "It may have been put back to the built-in one in another window.");
      if (!found.look) return failed(`${found.info.name} can't be saved as a file`, found.info.why ?? "");
      const bytes = await lookFileBytes(found.look, deps.clock.now());
      if (bytes.length > LOOK_FILE_LIMITS.fileBytes)
        return failed(
          "It is too big for a file",
          `Its pictures and fonts make it ${sizeWords(bytes.length)}, and a file for one widget can be up to ${sizeWords(LOOK_FILE_LIMITS.fileBytes)}. Use smaller ones.`,
          bytes.length,
        );
      const problem = await saveThemeAs(file, bytes, { kind: "file", replace });
      if (!problem) log.info("widget look saved as a file", { id, bytes: bytes.length });
      return problem ?? { saved: true, bytes: bytes.length };
    },
  };
}
