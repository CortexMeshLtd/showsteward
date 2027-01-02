/**
 * Themes of the streamer's own (decision 37; S-O01 "Your themes", S-O06 to S-O11).
 *
 * - Kept in the `overlay-own-themes` settings area, newest first. The theme in use stays the
 *   `overlay-theme` area's `theme` (theme.ts), which may name one of these.
 * - "Make a copy" (S-O08) takes everything from the theme it is made from: a built-in theme's look
 *   with the accent and font set on its card, or one of theirs with its picture and font. "Start from
 *   scratch" takes plain defaults. A copy keeps the alert animations of the theme it came from; one from
 *   scratch brings Clean's.
 * - One picture and one font per theme, as media library assets (added through `assets.import`, so
 *   they are copied in and checked there, and served at /assets/<id>). The library shows the theme
 *   as a use of them, so they cannot be deleted from under it; deleting the theme deletes them unless
 *   something else uses them.
 * - Sharing (S-O09, S-O10; S-O43 to S-O48): as a web page (theme-page.ts) or a theme file
 *   (theme-file.ts). Importing either re-saves the picture and font through the media library; nothing
 *   is added unless everything in the file can be used, but for its widget looks.
 * - Its HTML (decisions 73 and 76): a theme names its looks by id, those for a kind of widget (`looks`) and those for one
 *   widget or alert (`ones`), and no two themes have the same. So a Save, a copy, an import and a deletion change the theme
 *   and its looks in one step (../settings/together.ts), or neither. What is in them is kept by `ThemeHtmlStore`.
 * - In a file (S-O51 to S-O55) each look is read by itself, and one that can't be used never stops the rest. Only those named
 *   by the hash the streamer said "Keep it" to are added. `ones` never go in a theme's file: nobody else has those widgets.
 *   A game's file (decision 78, game-files.ts) has the widgets too, so it takes theirs along.
 */
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  ASSET_LIMITS,
  builtInThemeKnobs,
  builtInThemeParts,
  fontNameOf,
  freeThemeName,
  IPC_MAX_MESSAGE_BYTES,
  isBuiltInOverlayTheme,
  OVERLAY_THEMES,
  OWN_THEME_FONT_FORMATS,
  OWN_THEME_LIMITS,
  OWN_THEME_PICTURE_FORMATS,
  overlayThemeTweak,
  ownThemesSettingsSchema,
  scratchThemeParts,
  THEME_FILE_EXTENSION,
  THEME_FILE_FORMAT,
  THEME_FILE_VERSION,
  THEME_PAGE_LIMITS,
  themeFileSettingsSchema,
  type AddedLook,
  type ArrivedLookInfo,
  type ImportUndoResult,
  type LeavingLook,
  type LookPlace,
  type OverlayThemeSettings,
  type OwnTheme,
  type OwnThemeExportCheck,
  type OwnThemeExportResult,
  type OwnThemeFontFile,
  type OwnThemeInspection,
  type OwnThemeParts,
  type OwnThemePicture,
  type ThemeFilePick,
  type ThemePicks,
  type OwnThemeSaveResult,
  type OwnThemesSettings,
  type OwnThemeStart,
  type ThemeExportKind,
  type ThemeHtml,
  type ThemeHtmlChange,
} from "@showsteward/protocol";
import { bufferSource, limitProblem, sniffMedia, type AssetStore, type AssetUseOf } from "../assets/index.js";
import { CHANGED_SINCE_TEXT } from "../engine/index.js";
import type { ArrivedLook, CarriedLook } from "../look-files/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { areaChange, defineArea, setTogether, type AreaChange, type Settings } from "../settings/index.js";
import { overlayThemeArea, withPicks, type OverlayTheme } from "./theme.js";
import type { MakeSmallerPicture, SmallerPicture } from "./smaller-picture.js";
import { looksLikeThemeFile, readThemeFile, refuseFile, themeFileBytes, type ThemeFileContent, type ThemeFileRead, type ThemeToWrite } from "./theme-file.js";
import { linesToChange, readThemePage, themePageHtml } from "./theme-page.js";
import { saveThemeAs, sizeWords } from "./theme-save.js";

/** S-O09: what a theme file's check keeps back of one IPC answer for everything but the preview's picture and font. */
const PREVIEW_HEADROOM = 96 * 1024;

export function parseOwnThemesSettings(data: unknown): OwnThemesSettings {
  const parsed = ownThemesSettingsSchema.safeParse(data);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "not overlay theme settings");
  return parsed.data;
}

/** Decision 92: a theme brings no alert set of the streamer's own any more. Which it was is kept until its animations are picks. */
function withoutSets(data: unknown): unknown {
  const settings = data as { themes?: unknown };
  if (!Array.isArray(settings.themes)) return data;
  const cameWith: Record<string, string> = {};
  const themes = settings.themes.map((theme: { id?: unknown; ownSet?: unknown }) => {
    const { ownSet, ...rest } = theme;
    if (typeof ownSet === "string" && typeof theme.id === "string") cameWith[theme.id] = ownSet;
    return rest;
  });
  return { ...settings, themes, ...(Object.keys(cameWith).length > 0 ? { cameWith } : {}) };
}

export const ownThemesArea = defineArea<OwnThemesSettings>({
  name: "overlay-own-themes",
  version: 2,
  defaults: { themes: [] },
  parse: parseOwnThemesSettings,
  migrations: [{ from: 1, migrate: withoutSets }],
});

/** Why a Save wasn't made (overlayThemes.save). */
type NotSaved = Extract<OwnThemeSaveResult, { ok: false }>;

/**
 * A refusal the streamer can act on. A Save answers with it, `why` and the `place` whose HTML it is about; anything else
 * sends its words as a bad request.
 */
export class OwnThemeError extends Error {
  constructor(
    message: string,
    readonly why: NotSaved["why"] = "file",
    readonly place: LookPlace | null = null,
  ) {
    super(message);
    this.name = "OwnThemeError";
  }
}

/** The theme with this HTML in place of what it had. Nothing is written where it has none, as in every theme without. */
export function withThemeHtml(theme: OwnTheme, { looks = {}, ones }: ThemeHtml): OwnTheme {
  const { looks: _looks, ones: _ones, ...rest } = theme;
  return {
    ...rest,
    ...(Object.keys(looks).length > 0 ? { looks } : {}),
    ...(ones && Object.keys(ones.widgets).length + Object.keys(ones.alerts).length > 0 ? { ones } : {}),
  };
}

/** Looks on their way in with a theme: their files are in the media library, and nothing else has changed yet. */
export interface BroughtLooks {
  /** Gives them to this theme, over what it has now. Changes nothing by itself. Throws when there is no room for them. */
  add(theme: string, has: ThemeHtml): { readonly added: readonly AddedLook[]; readonly html: ThemeHtml; readonly change: AreaChange | null };
  /** Takes back what `add` did, and everything started in a theme that wasn't there before. */
  undo(theme: string, isNew: boolean): AreaChange;
  /** The theme's HTML has been changed since `add`, or something new was started in it. */
  changedSince(theme: string): boolean;
  /** Deletes the files it put in the media library. */
  dropFiles(): Promise<void>;
}

/** A theme's HTML, worked out for a change to the theme and made together with it (../widget-looks/theme-html.ts, which knows themes and so can't be imported). */
export interface ThemeHtmlStore {
  /** What a Save makes of it. Throws an OwnThemeError, naming the place, when any of it can't be saved as it was seen. */
  save(theme: OwnTheme, changes: readonly ThemeHtmlChange[]): { readonly html: ThemeHtml; readonly change: AreaChange | null };
  /** Looks of its own for a theme with this new id, the same as those `from` has saved. */
  copy(from: OwnTheme, theme: string): { readonly html: ThemeHtml; readonly change: AreaChange | null };
  /** All of a theme's gone, with its drafts. `dropFiles` once that is so. */
  without(theme: string): { readonly change: AreaChange | null; readonly dropFiles: () => Promise<void> };
  /** "Don't save": every draft of the theme, and every look it never had saved. */
  discard(theme: OwnTheme): Promise<void>;
}

/** Animations made for a theme, and what its alerts play of them. */
export interface BroughtAnimations {
  /** Null: nothing was said of its alerts, so what is picked stays. */
  readonly picks: ThemePicks | null;
  readonly names: readonly string[];
  /** Takes the animations away again. One used or changed since stays. */
  readonly undo: () => Promise<void>;
}

/** Decision 92: the animations in a theme's folder and what its alerts were given (../theme-alerts/theme-folders.ts). A refusal is thrown in words for the streamer. */
export interface ThemeFolders {
  /** Copies of the streamer's own animations in `from`'s folder, in `to`'s, and the picks of `from` with the copies in place of what they are of. */
  copy(from: string, to: string): Promise<BroughtAnimations>;
  /** What goes in a file with the theme, of at most so many bytes. */
  leaving(theme: string, mostBytes: number): Promise<{ readonly picks: ThemeFilePick[]; readonly animations: Buffer[] }>;
  /** The names of the animations that would. */
  names(theme: string): string[];
  /** Checks what came in a file, as an animation file is: the animations' names. */
  check(animations: readonly Buffer[]): Promise<string[]>;
  bring(theme: string, from: Pick<ThemeFileContent, "settings" | "animations">, noted?: LooksForOnes["noted"]): Promise<BroughtAnimations>;
  /** The theme has gone: its animations are moved to Base, or deleted. One another profile plays is moved. */
  empty(theme: string, animations: "base" | "delete"): Promise<void>;
}

/** Decision 78: HTML for one widget each, which only a game's file has, beside a theme's for a kind of widget. */
export interface LooksForOnes {
  readonly ones: readonly { readonly look: ArrivedLook; readonly widget: string }[];
  /** Told of each file as soon as it is new to the media library. */
  readonly noted?: (asset: string) => Promise<void>;
}

/** A theme that comes with a game (decision 78): under this id, and with HTML for these widgets of the game's. */
export interface WithGame extends LooksForOnes {
  readonly id: string;
}

/** A look as it would go into a theme's file; `look` null when it can't, for the reason in `info`. */
export interface LookLeaving {
  readonly info: LeavingLook;
  readonly look: CarriedLook | null;
}

/** Themes' looks in files (../widget-looks/arriving.ts). */
export interface ThemeLookFiles {
  /** What windows are told of looks in a file, and their frames to draw them in. */
  describe(looks: readonly ArrivedLook[]): Promise<ArrivedLookInfo[]>;
  bring(looks: readonly ArrivedLook[], from: string, more?: LooksForOnes): Promise<BroughtLooks>;
  leaving(id: string): Promise<LookLeaving | null>;
}

export interface OwnThemesDeps {
  /** Open, with `ownThemesArea` and `overlayThemeArea` registered. */
  settings: Settings;
  theme: Pick<OverlayTheme, "get" | "use">;
  assets: Pick<AssetStore, "get" | "import" | "remove" | "resolve">;
  clock: Clock;
  logger: Logger;
  /** Where imported files wait while the media library copies them in. Default: the system's temp folder. */
  tempDir?: string;
  /** Decision 76: the themes' own HTML. */
  looks?: ThemeHtmlStore & ThemeLookFiles;
  /** Decision 92: their animations. */
  folders?: () => ThemeFolders;
  /** The built theme page (packages/player/dist/theme-page-file/theme-page.html), read when a page is made. */
  themePage: () => Promise<string>;
  /** S-O43's smaller copy of a picture too big for a page. */
  smallerPicture: MakeSmallerPicture;
  /** New theme ids' random part (tests pass their own). */
  randomId?: () => string;
}

export interface OwnThemes {
  list(): readonly OwnTheme[];
  /** As saved: the themes, and the kind last picked for an export. */
  settings(): OwnThemesSettings;
  /**
   * What is picked for the alerts of the one it is made from, and the animations in its folder, are copied too. `freeName`:
   * a name already taken gets a number ("Intermission 2") instead of being refused. `useOnSave`: S-O76's copy
   * of the built-in theme in use, which its first Save puts on the overlay. `look`: how it looks from the first, in place
   * of what it is made from.
   */
  create(
    name: string,
    from: OwnThemeStart,
    options?: { freeName?: boolean; useOnSave?: boolean; look?: Pick<OwnTheme, "parts" | "picture" | "font" | "knobs"> },
  ): Promise<OwnTheme>;
  /**
   * The theme and its HTML, all of it or nothing. `readAt` is the `updated` of the version the changes were made from: a
   * newer one is not written over. `used`: it was put on the overlay as well.
   */
  save(input: {
    id: string;
    name: string;
    parts: OwnThemeParts;
    picture: OwnThemePicture | null;
    font: OwnThemeFontFile | null;
    /** The settings only its look has. Left out: they stay as they are. */
    knobs?: OwnTheme["knobs"];
    /** The places whose HTML changed. Every other stays as it is. */
    html?: readonly ThemeHtmlChange[];
    readAt?: number;
    /** What it no longer uses stays in the media library. */
    keepFiles?: boolean | undefined;
  }): Promise<{ theme: OwnTheme; used: boolean }>;
  /** "Don't save": what was typed in its HTML and not saved goes. */
  discard(id: string): Promise<void>;
  /** What an import that was cut short left in the folder of a theme that never came. */
  clearFolder(id: string): Promise<void>;
  /** With its picks. `animations`: what becomes of the streamer's own in its folder. */
  remove(id: string, switchTo: string | null, animations?: "base" | "delete"): Promise<OverlayThemeSettings>;
  inspect(file: string): Promise<OwnThemeInspection>;
  /**
   * `looks`: the hashes of those the streamer kept, as they saw them. Any other in the file is left out. A theme that is
   * replaced keeps its other HTML, and each of these is the next version of what it had. `game`: it comes with a game, always
   * as a new one.
   */
  import(
    file: string,
    clash: "keep-both" | "replace",
    looks?: readonly string[],
    game?: WithGame,
  ): Promise<{ theme: OwnTheme; replaced: boolean; looks: AddedLook[]; leftOut: string[]; animations: number }>;
  /** Takes back the last import, or one that came with a game, while the theme and its HTML are as it left them. */
  undoImport(id: string): Promise<ImportUndoResult>;
  /** Decision 78, for a game's file: an id no theme has; what windows are told of the HTML in a file; and what a theme takes along. */
  freeId(): string;
  describe(looks: readonly ArrivedLook[]): Promise<ArrivedLookInfo[]>;
  /** The theme as a theme file has it. Throws an OwnThemeError when one of its files is missing. */
  content(id: string): Promise<ThemeFileContent>;
  /** Its HTML for kinds of widget, and that for these widgets alone. */
  htmlLeaving(id: string, widgets: readonly string[]): Promise<{ kinds: LookLeaving[]; ones: (LookLeaving & { readonly widget: string })[] }>;
  /** What a page or a file of this theme would be, before anything is written (S-O43). */
  exportCheck(id: string): Promise<OwnThemeExportCheck>;
  export(
    id: string,
    file: string,
    options?: { kind?: ThemeExportKind; remember?: boolean; replace?: boolean; looks?: readonly string[] },
  ): Promise<OwnThemeExportResult>;
  /** S-O47: a starting theme page, for changing by hand. The streamer's own themes are left alone. */
  makePage(input: {
    name: string;
    from: Exclude<OwnThemeStart, { kind: "own" }>;
    picture: string | null;
    font: string | null;
    path: string;
  }): Promise<OwnThemeExportResult>;
  /** The media library's uses: each theme's picture and font. */
  assetUses(): AssetUseOf[];
  subscribe(listener: (settings: OwnThemesSettings) => void): () => void;
  /** Lets go of the files kept for taking back the last import. */
  stop(): Promise<void>;
}

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase("en-GB") === b.trim().toLocaleLowerCase("en-GB");
const builtInName = (id: string): string => OVERLAY_THEMES.find((t) => t.id === id)?.name ?? id;
const goneWords = (file: string): string => `${file} isn't in your media library any more. Add it again, or save the theme without it.`;

/** What the computer says when it won't write a file ("ENOSPC: no space left on device, write") is not for streamers. Anything else speaks for itself. */
function notWritten(err: unknown): unknown {
  const { code } = (err ?? {}) as NodeJS.ErrnoException;
  if (code === undefined || !/^E[A-Z]+$/.test(code)) return err;
  if (code === "ENOSPC") return new OwnThemeError("There isn't enough space on this computer for it. Nothing was added. Free some space and try again.");
  return new OwnThemeError("It couldn't be saved on this computer. Nothing was added. Try again in a moment.");
}

/** Reads a file as what it is: a theme file by its content or its name, and a theme page otherwise. */
async function readTheme(file: string): Promise<{ kind: ThemeExportKind; read: ThemeFileRead }> {
  const isFile = file.toLowerCase().endsWith(THEME_FILE_EXTENSION) || (await looksLikeThemeFile(file));
  return isFile ? { kind: "file", read: await readThemeFile(file) } : { kind: "page", read: await readThemePage(file) };
}

/** "stars.png" as the JPEG it became: "stars.jpg". */
const renamed = (name: string, format: "png" | "jpeg"): string => `${name.replace(/\.[a-z0-9]{1,5}$/i, "").slice(0, 110)}.${format === "jpeg" ? "jpg" : "png"}`;

export function createOwnThemes(deps: OwnThemesDeps): OwnThemes {
  const log = deps.logger.child("own-themes");
  const all = (): readonly OwnTheme[] => deps.settings.get(ownThemesArea).themes;
  const find = (id: string, among = all()): OwnTheme => {
    const theme = among.find((t) => t.id === id);
    if (!theme) throw new OwnThemeError("That theme is not there any more.", "gone");
    return theme;
  };
  /** Every change moves a theme's stamp on, also two in one millisecond. */
  const stampAfter = (theme: OwnTheme): number => Math.max(deps.clock.now().getTime(), theme.updated + 1);
  const written = (themes: readonly OwnTheme[]): AreaChange => areaChange(ownThemesArea, (saved) => ({ ...saved, themes: [...themes] }));
  /** The themes, and the looks and picks that go with them, in one step or not at all. */
  const write = (themes: readonly OwnTheme[], ...more: (AreaChange | null | undefined)[]): Promise<void> =>
    setTogether(deps.settings, [...more.filter((change) => change != null), written(themes)]);
  const picksOf = (theme: string): ThemePicks => deps.settings.get(overlayThemeArea).picks[theme] ?? {};
  const picked = (theme: string, picks: ThemePicks | null): AreaChange | null =>
    picks && areaChange(overlayThemeArea, (settings) => withPicks(settings, theme, picks));
  const samePicks = (a: ThemePicks, b: ThemePicks): boolean =>
    Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, animation]) => b[key] === animation);
  const nameTaken = (name: string, except: string | null) => all().some((t) => t.id !== except && sameName(t.name, name));
  const newId = (): string => {
    for (;;) {
      const id = `own-${deps.randomId?.() ?? randomBytes(5).toString("hex")}`;
      if (!all().some((t) => t.id === id)) return id;
    }
  };
  const checkRoom = () => {
    if (all().length >= OWN_THEME_LIMITS.themes) throw new OwnThemeError(`You can keep up to ${OWN_THEME_LIMITS.themes} themes of your own. Delete one first.`);
  };

  /** The picture and font must be the media library's own files of the right kind. */
  async function checkFiles(picture: OwnThemePicture | null, font: OwnThemeFontFile | null): Promise<void> {
    if (picture) {
      const asset = await deps.assets.get(picture.asset).catch(() => null);
      if (!asset) throw new OwnThemeError(goneWords(picture.name));
      if (asset.kind !== "image" || !(OWN_THEME_PICTURE_FORMATS as readonly string[]).includes(asset.format))
        throw new OwnThemeError(`${picture.name} can't be used. Themes can use PNG, JPG or WebP pictures.`);
    }
    if (font) {
      const asset = await deps.assets.get(font.asset).catch(() => null);
      if (!asset) throw new OwnThemeError(goneWords(font.name));
      if (asset.kind !== "font" || !(OWN_THEME_FONT_FORMATS as readonly string[]).includes(asset.format))
        throw new OwnThemeError(`${font.name} can't be used. Themes can use TTF, OTF or WOFF2 fonts.`);
    }
  }

  /**
   * Deletes files no theme uses any more. The media library keeps any that something else uses, and
   * any the streamer added themselves: the same picture is kept once, so a theme's can be theirs.
   */
  async function dropFiles(ids: readonly (string | null | undefined)[]): Promise<void> {
    const kept = new Set(all().flatMap((t) => [t.picture?.asset, t.font?.asset]));
    for (const id of ids) {
      if (!id || kept.has(id)) continue;
      try {
        await deps.assets.remove(id, { onlyForTheme: true });
      } catch (err) {
        log.warn("could not delete a theme's file", { asset: id, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  function startFrom(from: OwnThemeStart): Pick<OwnTheme, "madeFrom" | "look" | "alertSet" | "parts" | "picture" | "font" | "knobs"> {
    if (from.kind === "scratch") return { madeFrom: null, look: "marquee", alertSet: "clean", parts: scratchThemeParts(), picture: null, font: null };
    if (from.kind === "built-in") {
      const tweak = overlayThemeTweak(deps.settings.get(overlayThemeArea), from.id);
      const knobs = builtInThemeKnobs(from.id, tweak);
      return {
        madeFrom: builtInName(from.id),
        look: from.id,
        alertSet: from.id,
        parts: builtInThemeParts(from.id, tweak),
        picture: null,
        font: null,
        ...(knobs ? { knobs } : {}),
      };
    }
    const source = find(from.id);
    return {
      madeFrom: source.name,
      look: source.look,
      alertSet: source.alertSet,
      parts: source.parts,
      picture: source.picture,
      font: source.font,
      ...(source.knobs ? { knobs: source.knobs } : {}),
    };
  }

  /** Copies the file's picture or font into the media library; throws with the reason when it can't. A file it made goes in `made`. */
  async function addFile(
    folder: string,
    name: string,
    data: Buffer,
    kind: "picture" | "font",
    made: string[],
    noted?: LooksForOnes["noted"],
  ): Promise<{ asset: string; bytes: number }> {
    const file = path.join(
      folder,
      [...name]
        .map((c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? "_" : c))
        .join("")
        .slice(0, 120) || kind,
    );
    await writeFile(file, data);
    const result = await deps.assets.import({ path: file, name, resave: true, forTheme: true });
    if (!result.added) throw new OwnThemeError(`The ${kind} inside couldn't be added: ${result.reason} Nothing was added.`);
    if (!result.duplicate) {
      made.push(result.asset.id);
      await noted?.(result.asset.id);
    }
    const wanted = kind === "picture" ? "image" : "font";
    if (result.asset.kind !== wanted) throw new OwnThemeError(`The ${kind} inside isn't a ${kind}. Nothing was added.`);
    return { asset: result.asset.id, bytes: result.asset.bytes };
  }

  async function inspect(file: string): Promise<OwnThemeInspection> {
    const name = path.basename(file);
    const { kind, read } = await readTheme(file);
    const bytes = await stat(file).then(
      (s) => s.size,
      () => 0,
    );
    const refused = (read: Extract<ThemeFileRead, { ok: false }>): OwnThemeInspection => ({
      ok: false,
      file: { name, bytes, kind },
      reason: read.reason,
      refusal: read.refusal,
    });
    if (!read.ok) return refused(read);
    let animations: string[];
    try {
      animations = (await deps.folders?.().check(read.content.animations ?? [])) ?? [];
    } catch (err) {
      const why = err instanceof Error ? err.message.replace(/ Nothing was added\.$/, "") : "";
      return refused(refuseFile(`An animation inside can't be used. ${why} Nothing was added.`) as Extract<ThemeFileRead, { ok: false }>);
    }
    const s = read.content.settings;
    const taken = nameTaken(s.name, null);
    // The answer goes to the window in one IPC message, so the picture and the font sent for the
    // preview share what the rest leaves of it (base64 makes 3 bytes 4). One that doesn't fit is
    // left out and the preview goes without it, rather than the whole check failing.
    // The looks come first: they are what has to be read.
    const looks = (await deps.looks?.describe(read.looks)) ?? [];
    let room = Math.floor((Math.max(0, IPC_MAX_MESSAGE_BYTES - PREVIEW_HEADROOM - Buffer.byteLength(JSON.stringify(looks))) * 3) / 4);
    const picture = read.content.picture;
    const previewPicture =
      picture && s.picture && picture.length <= Math.min(OWN_THEME_LIMITS.previewPictureBytes, room)
        ? `data:image/${s.picture.format};base64,${picture.toString("base64")}`
        : null;
    if (previewPicture && picture) room -= picture.length;
    // S-O09: the font comes with the check, so the preview shows it before anything is added. Only
    // its bytes: the window loads it for the preview and drops it when the dialog closes.
    const font = read.content.font;
    const previewFont = font && s.font && font.length <= Math.min(OWN_THEME_LIMITS.previewFontBytes, room) ? font.toString("base64") : null;
    const size = read.content.pictureSize ?? null;
    return {
      ok: true,
      file: { name, bytes, kind },
      theme: {
        name: s.name,
        madeFrom: s.madeFrom,
        look: s.look,
        alertSet: s.alertSet,
        parts: s.parts,
        ...(s.knobs ? { knobs: s.knobs } : {}),
        picture: s.picture && picture ? { ...s.picture, width: size?.width ?? null, height: size?.height ?? null, bytes: picture.length } : null,
        font: s.font && font ? { ...s.font, bytes: font.length } : null,
      },
      previewPicture,
      previewFont,
      clash: taken ? (all().find((t) => sameName(t.name, s.name))?.name ?? s.name) : null,
      keepBothName: freeThemeName(s.name, (n) => nameTaken(n, null)),
      looks,
      animations,
      picks: s.picks?.length ?? 0,
    };
  }

  /** The looks the streamer kept, as the file holds them now. One that isn't there as it was seen stops everything. */
  function chosenLooks(arrived: readonly ArrivedLook[], kept: readonly string[]): ArrivedLook[] {
    return [...new Set(kept)].map((hash) => {
      const look = arrived.find((l) => l.hash === hash);
      if (!look) throw new OwnThemeError("The file has changed since you looked at its HTML. Look at it again first. Nothing was added.");
      if (!look.ok) throw new OwnThemeError(`${look.name || "Its HTML"} can't be used as it is, so it can't be added. Nothing was added.`);
      return look;
    });
  }

  /** A theme as it was last saved, with its files; with the animations that go with it when `mostBytes` says how many there is room for. */
  async function contentOf(id: string, mostBytes: number | null = null): Promise<{ theme: OwnTheme; content: ThemeFileContent }> {
    const theme = find(id);
    const readAsset = async (asset: string | undefined): Promise<Buffer | null> => {
      if (!asset) return null;
      const resolved = await deps.assets.resolve(asset);
      if (!resolved) throw new OwnThemeError("One of the theme's files is missing from your media library. Open the theme and add it again.");
      return readFile(resolved.file);
    };
    let leaving: Awaited<ReturnType<ThemeFolders["leaving"]>> | undefined;
    try {
      leaving = mostBytes === null ? undefined : await deps.folders?.().leaving(id, mostBytes);
    } catch (err) {
      throw new OwnThemeError(err instanceof Error ? err.message : String(err));
    }
    const { picks = [], animations = [] } = leaving ?? {};
    const settings: ThemeFileContent["settings"] = {
      format: THEME_FILE_FORMAT,
      // 1 while there is nothing in it that an older ShowSteward doesn't know.
      version: picks.length + animations.length > 0 ? THEME_FILE_VERSION : 1,
      name: theme.name,
      madeFrom: theme.madeFrom,
      look: theme.look,
      alertSet: theme.alertSet,
      parts: theme.parts,
      ...(theme.knobs ? { knobs: theme.knobs } : {}),
      picture: theme.picture ? { name: theme.picture.name, format: theme.picture.format } : null,
      font: theme.font ? { name: theme.font.name, family: theme.font.family, format: theme.font.format } : null,
      ...(picks.length > 0 ? { picks } : {}),
    };
    return { theme, content: { settings, animations, picture: await readAsset(theme.picture?.asset), font: await readAsset(theme.font?.asset) } };
  }

  /** The last smaller copy made, by its asset: S-O43 says how big it is, and Export straight after uses the same one. */
  let lastSmaller: { asset: string; copy: SmallerPicture } | null = null;

  type ForPage =
    { readonly fits: true; readonly content: ThemeFileContent; readonly smaller: { bytes: number } | null } | { readonly fits: false; readonly reason: string };

  /** The theme as a page holds it: with a smaller copy of a picture that is too big, or why it can't be one (S-O43). */
  async function forPage(content: ThemeFileContent, asset: string | null): Promise<ForPage> {
    const { settings, picture, font } = content;
    const tooBig = (what: "picture" | "font", bytes: number, limit: number): ForPage => ({
      fits: false,
      reason: `Its ${what} is ${sizeWords(bytes)}, and a page holds up to ${sizeWords(limit)}. Pick a smaller ${what} in the theme to use this.`,
    });
    if (font && font.length > THEME_PAGE_LIMITS.fontBytes) return tooBig("font", font.length, THEME_PAGE_LIMITS.fontBytes);
    if (!picture || !settings.picture || picture.length <= THEME_PAGE_LIMITS.pictureBytes) return { fits: true, content, smaller: null };
    const copy = asset !== null && lastSmaller?.asset === asset ? lastSmaller.copy : await deps.smallerPicture(picture, THEME_PAGE_LIMITS.pictureBytes);
    if (asset !== null && copy) lastSmaller = { asset, copy };
    return copy ? withSmaller(content, settings.picture.name, copy) : tooBig("picture", picture.length, THEME_PAGE_LIMITS.pictureBytes);
  }

  const withSmaller = (content: ThemeFileContent, name: string, { data, format }: SmallerPicture): ForPage => ({
    fits: true,
    content: { ...content, settings: { ...content.settings, picture: { name: renamed(name, format), format } }, picture: data },
    smaller: { bytes: data.length },
  });

  const template = (): Promise<string> =>
    deps.themePage().catch((err: unknown) => {
      log.error("the built theme page could not be read", { error: err });
      throw new OwnThemeError("The theme page is missing from this copy of ShowSteward. Reinstalling puts it back. You can still export the theme file.");
    });

  /** A picture or font chosen for a starting page (S-O47), checked as the media library checks one. */
  async function chosenFile(file: string, kind: "image" | "font"): Promise<{ name: string; format: string; data: Buffer }> {
    const name = path.basename(file);
    const wanted = kind === "image" ? "PNG, JPG or WebP pictures" : "TTF, OTF or WOFF2 fonts";
    const formats: readonly string[] = kind === "image" ? OWN_THEME_PICTURE_FORMATS : OWN_THEME_FONT_FORMATS;
    const size = await stat(file).then(
      (s) => s.size,
      () => null,
    );
    if (size === null) throw new OwnThemeError(`${name} couldn't be opened. It may have moved. Choose it again.`);
    const limit = ASSET_LIMITS.maxBytes[kind];
    if (size > limit) throw new OwnThemeError(`${name} is ${sizeWords(size)}. The most it can be is ${sizeWords(limit)}.`);
    const data = await readFile(file);
    const sniffed = await sniffMedia(bufferSource(data));
    if (!sniffed.ok || sniffed.facts.kind !== kind || !formats.includes(sniffed.facts.format))
      throw new OwnThemeError(`${name} can't be used. Themes can use ${wanted}.`);
    const problem = limitProblem(sniffed.facts, data.length);
    if (problem) throw new OwnThemeError(`${name} can't be used. ${problem}`);
    return { name: name.slice(-120), format: sniffed.facts.format, data };
  }

  /** The last import, for "Undo": the theme as it left it, and as it was before (null: it wasn't there). The files of one it replaced (`old`) are kept until it can't be taken back any more. */
  interface Imported {
    readonly theme: OwnTheme;
    readonly before: OwnTheme | null;
    readonly brought: BroughtLooks | null;
    readonly made: readonly string[];
    readonly old: readonly (string | undefined)[];
    readonly animations: BroughtAnimations | null;
    /** What its alerts were given before, and by it. */
    readonly picks: { readonly before: ThemePicks; readonly after: ThemePicks };
  }
  let last: Imported | null = null;
  /** Those that came with a game, by the theme's id. None replaced anything, so nothing is kept for them. */
  const withGames = new Map<string, Imported>();
  async function letGo(): Promise<void> {
    const gone = last;
    last = null;
    if (gone) await dropFiles([...gone.old]);
  }

  /** The page's room for looks: what its other parts leave of the whole. */
  const lookRoom = (page: string, { picture, font }: ThemeFileContent): number => {
    const asText = (bytes: number): number => Math.ceil(bytes / 3) * 4 * (161 / 160);
    return Math.max(
      0,
      Math.floor(THEME_PAGE_LIMITS.fileBytes - 16 * 1024 - Buffer.byteLength(page) - asText(picture?.length ?? 0) - asText(font?.length ?? 0)),
    );
  };
  const leavingLooks = async (theme: OwnTheme) => {
    const { looks } = deps;
    const found = looks ? await Promise.all(Object.values(theme.looks ?? {}).map((id) => looks.leaving(id))) : [];
    return found.filter((l) => l !== null);
  };

  const refusedCopy = (err: unknown): never => {
    throw new OwnThemeError(`Its animations couldn't be copied, so no theme was made. ${err instanceof Error ? err.message : ""}`.trim());
  };

  return {
    list: all,
    settings: () => deps.settings.get(ownThemesArea),

    async create(name, from, options = {}) {
      checkRoom();
      if (options.look) await checkFiles(options.look.picture, options.look.font);
      let clean = name.trim();
      if (nameTaken(clean, null)) {
        if (!options.freeName) throw new OwnThemeError(`You already have a theme called ${clean}`, "name");
        clean = freeThemeName(clean, (n) => nameTaken(n, null));
      }
      const start = startFrom(from);
      const now = deps.clock.now().getTime();
      const id = newId();
      const animations = from.kind === "scratch" ? null : ((await deps.folders?.().copy(from.id, id).catch(refusedCopy)) ?? null);
      const copied = from.kind === "own" ? deps.looks?.copy(find(from.id), id) : undefined;
      const theme = withThemeHtml(
        {
          id,
          name: clean,
          ...start,
          ...options.look,
          ...(options.useOnSave && from.kind === "built-in" ? { useOnSave: true } : {}),
          origin: start.parts,
          created: now,
          updated: now,
        },
        copied?.html ?? {},
      );
      try {
        if (nameTaken(clean, null)) throw new OwnThemeError(`You already have a theme called ${clean}`, "name");
        checkRoom();
        await write([theme, ...all()], copied?.change, picked(id, animations?.picks ?? null));
      } catch (err) {
        await animations?.undo();
        throw err;
      }
      log.info("own theme made", { id: theme.id, from: from.kind });
      return theme;
    },

    async save(input) {
      const { id, parts, picture, font, readAt } = input;
      const name = input.name.trim();
      /** The theme as it is now, when these changes can go over it. */
      const current = (): OwnTheme => {
        const now = find(id);
        if (readAt !== undefined && readAt !== now.updated) throw new OwnThemeError(CHANGED_SINCE_TEXT, "stale");
        if (nameTaken(name, id)) throw new OwnThemeError(`You already have a theme called ${name}`, "name");
        return now;
      };
      current();
      await checkFiles(picture, font);
      // Asked again in the one step that saves it: another window may have saved meanwhile.
      const before = current();
      const saved = deps.looks?.save(before, input.html ?? []);
      const { useOnSave, ...now } = before;
      const changed: OwnTheme = { ...now, name, parts, picture, font, ...(input.knobs ? { knobs: input.knobs } : {}), updated: stampAfter(before) };
      const theme = saved ? withThemeHtml(changed, saved.html) : changed;
      await write(
        all().map((t) => (t.id === id ? theme : t)),
        saved?.change,
      );
      const gone = [before.picture?.asset, before.font?.asset].filter((asset) => asset !== picture?.asset && asset !== font?.asset);
      if (!input.keepFiles) await dropFiles(gone);
      let used = false;
      // S-O76: it takes the place of the built-in theme it was made from, unless another was put on since.
      if (useOnSave && deps.theme.get().theme === before.look)
        try {
          await deps.theme.use(id);
          used = true;
        } catch (err) {
          log.warn("a new theme was saved, but could not be put on the overlay", { id, error: err instanceof Error ? err.message : String(err) });
        }
      return { theme, used };
    },

    discard: async (id) => deps.looks?.discard(find(id)),

    async clearFolder(id) {
      if (!all().some((t) => t.id === id)) await deps.folders?.().empty(id, "delete");
    },

    async remove(id, switchTo, animations = "base") {
      const theme = find(id);
      if (deps.theme.get().theme === id) {
        const target = switchTo ?? "clean";
        if (target === id) throw new OwnThemeError("Pick another theme for your overlay first.");
        if (!isBuiltInOverlayTheme(target) && !all().some((t) => t.id === target)) throw new OwnThemeError("That theme is not there any more. Pick another.");
        await deps.theme.use(target);
      }
      const html = deps.looks?.without(id);
      await write(
        all().filter((t) => t.id !== id),
        html?.change,
        picked(id, {}),
      );
      await deps.folders?.().empty(id, animations);
      await html?.dropFiles();
      await dropFiles([theme.picture?.asset, theme.font?.asset]);
      log.info("own theme deleted", { id });
      return deps.theme.get();
    },

    inspect,

    async import(file, clash, kept = [], game) {
      const { read } = await readTheme(file);
      if (!read.ok) throw new OwnThemeError(read.reason);
      const { settings: s, picture, font } = read.content;
      const chosen = chosenLooks(read.looks, deps.looks ? kept : []);
      const leftOut = read.looks.filter((l) => !chosen.includes(l)).map((l) => l.name.slice(0, 200));
      const mine = () => (clash === "replace" ? (all().find((t) => sameName(t.name, s.name)) ?? null) : null);
      if (!mine()) checkRoom();
      const folder = await mkdtemp(path.join(deps.tempDir ?? tmpdir(), "showsteward-theme-"));
      /** The files this import put in the media library, taken away again if a later step fails. */
      const made: string[] = [];
      let brought: BroughtLooks | null = null;
      let animations: BroughtAnimations | null = null;
      try {
        const now = deps.clock.now().getTime();
        let pictureRef: OwnThemePicture | null = null;
        if (s.picture && picture) {
          const added = await addFile(folder, s.picture.name, picture, "picture", made, game?.noted);
          const asset = await deps.assets.get(added.asset);
          pictureRef = {
            asset: added.asset,
            name: s.picture.name,
            format: s.picture.format,
            bytes: added.bytes,
            width: asset.width,
            height: asset.height,
            added: now,
          };
        }
        let fontRef: OwnThemeFontFile | null = null;
        if (s.font && font) {
          const added = await addFile(folder, s.font.name, font, "font", made, game?.noted);
          fontRef = { asset: added.asset, name: s.font.name, family: s.font.family, format: s.font.format, bytes: added.bytes, added: now };
        }
        const content = {
          madeFrom: s.madeFrom,
          look: s.look,
          alertSet: s.alertSet,
          parts: s.parts,
          knobs: s.knobs,
          origin: s.parts,
          picture: pictureRef,
          font: fontRef,
        };
        if (deps.looks) brought = await deps.looks.bring(chosen, `From the theme ${s.name}`, game);

        const into = mine()?.id ?? game?.id ?? newId();
        animations = (await deps.folders?.().bring(into, read.content, game?.noted)) ?? null;

        // From here nothing waits until all are changed: names and versions are the ones there now.
        const existing = mine();
        if (!existing) checkRoom();
        const id = existing?.id ?? into;
        if (id !== into) throw new OwnThemeError("Your themes were changed in another window meanwhile, so nothing was added. Try again.");
        const picks = { before: picksOf(id), after: animations?.picks ?? picksOf(id) };
        const given = brought?.add(id, existing ?? {});
        // Replaced, it keeps its id, so a theme in use changes on stream at once.
        const theme = withThemeHtml(
          existing
            ? { ...existing, ...content, updated: stampAfter(existing) }
            : { id, name: freeThemeName(s.name, (n) => nameTaken(n, null)), ...content, created: now, updated: now },
          given?.html ?? existing ?? {},
        );
        await write(existing ? all().map((t) => (t.id === id ? theme : t)) : [theme, ...all()], given?.change, picked(id, animations?.picks ?? null));
        if (!game) await letGo();
        const old = [existing?.picture?.asset, existing?.font?.asset].filter((asset) => asset !== pictureRef?.asset && asset !== fontRef?.asset);
        const done: Imported = { theme, before: existing, brought, made, old, animations, picks };
        if (game) withGames.set(id, done);
        else last = done;
        const added = given?.added ?? [];
        log.info("own theme imported", { id, looks: added.length, replaced: existing !== null });
        return { theme, replaced: existing !== null, looks: [...added], leftOut, animations: animations?.names.length ?? 0 };
      } catch (err) {
        await animations?.undo();
        await brought?.dropFiles();
        await dropFiles(made);
        throw notWritten(err);
      } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => undefined);
      }
    },

    async undoImport(id) {
      const done = last?.theme.id === id ? last : withGames.get(id);
      if (!done) return { ok: false, reason: "It can't be taken back any more." };
      const { theme, before, brought, made, animations, picks } = done;
      if (all().find((t) => t.id === id)?.updated !== theme.updated || brought?.changedSince(id) || !samePicks(picksOf(id), picks.after))
        return { ok: false, reason: "The theme has been changed since, so it stays." };
      if (!before && deps.theme.get().theme === id) return { ok: false, reason: "The theme is on your stream now. Use another one first." };
      try {
        await write(
          all().flatMap((t) => (t.id !== id ? [t] : before ? [before] : [])),
          brought?.undo(id, before === null),
          picked(id, picks.before),
        );
      } catch (err) {
        log.warn("could not take back a theme that was added", { error: err instanceof Error ? err.message : String(err) });
        return { ok: false, reason: "It couldn't be taken back. Your themes are as they were." };
      }
      if (done === last) last = null;
      withGames.delete(id);
      await animations?.undo();
      await brought?.dropFiles();
      await dropFiles([...made]);
      log.info("own theme's import taken back", { id });
      return { ok: true };
    },

    freeId: newId,
    describe: async (looks) => (await deps.looks?.describe(looks)) ?? [],
    content: async (id) => (await contentOf(id, OWN_THEME_LIMITS.themeFileBytes)).content,
    async htmlLeaving(id, widgets) {
      const theme = find(id);
      const ones: (LookLeaving & { widget: string })[] = [];
      for (const widget of widgets) {
        const look = theme.ones?.widgets[widget];
        const leaving = look === undefined ? null : await deps.looks?.leaving(look);
        if (leaving) ones.push({ ...leaving, widget });
      }
      return { kinds: await leavingLooks(theme), ones };
    },

    async exportCheck(id) {
      const { theme, content } = await contentOf(id);
      const page = await forPage(content, theme.picture?.asset ?? null);
      const last = deps.settings.get(ownThemesArea).exportKind ?? "page";
      return {
        kind: page.fits ? last : "file",
        picture: theme.picture && content.picture ? { name: theme.picture.name, bytes: content.picture.length } : null,
        font: theme.font && content.font ? { name: theme.font.name, bytes: content.font.length } : null,
        limitBytes: THEME_PAGE_LIMITS.pictureBytes,
        page: page.fits ? { fits: true, smallerPicture: page.smaller } : { fits: false, reason: page.reason },
        animations: deps.folders?.().names(id) ?? [],
        looks: (await leavingLooks(theme)).map((l) => l.info),
        ones: Object.keys(theme.ones?.widgets ?? {}).length + Object.keys(theme.ones?.alerts ?? {}).length,
        lookRoomBytes: page.fits ? lookRoom(await deps.themePage().catch(() => ""), page.content) : 0,
      };
    },

    async export(id, file, { kind = "file", remember = false, replace = false, looks: ticked = [] } = {}) {
      const { theme, content } = await contentOf(id, kind === "page" ? THEME_PAGE_LIMITS.fileBytes : OWN_THEME_LIMITS.themeFileBytes).catch(
        (err: unknown): Awaited<ReturnType<typeof contentOf>> | { theme: null; content: string } => {
          if (!(err instanceof OwnThemeError)) throw err;
          return { theme: null, content: err.message };
        },
      );
      if (!theme) return { saved: false, bytes: 0, title: "It couldn't be exported", reason: content };
      const looks: CarriedLook[] = [];
      for (const { info, look } of ticked.length > 0 ? await leavingLooks(theme) : []) {
        if (!ticked.includes(info.id)) continue;
        if (!look)
          return {
            saved: false,
            bytes: 0,
            title: `${info.name} can't go with it`,
            reason: `${info.why ?? ""} Untick it to export the theme without it.`.trim(),
          };
        looks.push(look);
      }
      if (ticked.some((look) => !Object.values(theme.looks ?? {}).includes(look)))
        return {
          saved: false,
          bytes: 0,
          title: "Some of its HTML isn't in the theme any more",
          reason: "It was changed in another window. Look at the list again, then export it.",
        };
      if (remember) await deps.settings.update(ownThemesArea, (saved) => ({ ...saved, exportKind: kind }));
      let bytes: Buffer;
      if (kind === "page") {
        const page = await forPage(content, theme.picture?.asset ?? null);
        if (!page.fits) return { saved: false, bytes: 0, title: "It is too big for a page", reason: page.reason };
        const whole: ThemeToWrite = { ...page.content, looks };
        bytes = Buffer.from(themePageHtml(await template(), whole), "utf8");
        if (bytes.length > THEME_PAGE_LIMITS.fileBytes)
          return {
            saved: false,
            bytes: bytes.length,
            title: "It is too big for a page",
            reason: `${content.animations?.length ? "Its animations" : "The pictures and fonts in its HTML"} make it ${sizeWords(bytes.length)}, and a page can be up to ${sizeWords(THEME_PAGE_LIMITS.fileBytes)}. ${content.animations?.length ? "Export the theme file instead." : "Untick some of it, or export the theme file."}`,
          };
      } else {
        bytes = await themeFileBytes({ ...content, looks }, deps.clock.now());
        if (bytes.length > OWN_THEME_LIMITS.themeFileBytes)
          return {
            saved: false,
            bytes: bytes.length,
            title: "It is too big for a theme file",
            reason: `It is ${sizeWords(bytes.length)}, and a theme file can be up to ${sizeWords(OWN_THEME_LIMITS.themeFileBytes)}. ${content.animations?.length ? "Move an animation with a large video or picture to Base first, and pick another for the alerts that play it" : "Untick some of its HTML, or use smaller pictures in it"}.`,
          };
      }
      const problem = await saveThemeAs(file, bytes, { kind, replace });
      if (problem) return problem;
      log.info("own theme exported", { id, kind, bytes: bytes.length });
      return {
        saved: true,
        bytes: bytes.length,
        picture: theme.picture?.name ?? null,
        font: theme.font?.name ?? null,
        lines: [],
        looks: looks.map((l) => l.name),
      };
    },

    async makePage({ name, from, picture, font, path: file }) {
      const { madeFrom, look, alertSet, parts, knobs } = startFrom(from);
      const ownPicture = picture === null ? null : await chosenFile(picture, "image");
      const ownFont = font === null ? null : await chosenFile(font, "font");
      const content: ThemeFileContent = {
        settings: themeFileSettingsSchema.parse({
          format: THEME_FILE_FORMAT,
          version: THEME_FILE_VERSION,
          name,
          madeFrom,
          look,
          alertSet,
          knobs,
          // In use on the alerts straight away, so whoever chose them sees them, and sees the line that does it.
          parts: { ...parts, alerts: { ...parts.alerts, ...(ownPicture ? { fill: "picture" } : {}), ...(ownFont ? { font: "own" } : {}) } },
          picture: ownPicture && { name: ownPicture.name, format: ownPicture.format },
          font: ownFont && { name: ownFont.name, family: fontNameOf(ownFont.name), format: ownFont.format },
        }),
        picture: ownPicture?.data ?? null,
        font: ownFont?.data ?? null,
      };
      const page = await forPage(content, null);
      if (!page.fits) return { saved: false, bytes: 0, title: "It is too big for a page", reason: page.reason.replace(" in the theme", "") };
      const html = themePageHtml(await template(), page.content);
      const bytes = Buffer.from(html, "utf8");
      const problem = await saveThemeAs(file, bytes, { kind: "page", replace: false });
      if (problem) return problem;
      log.info("starting theme page made", { from: from.kind, bytes: bytes.length });
      return { saved: true, bytes: bytes.length, picture: ownPicture?.name ?? null, font: ownFont?.name ?? null, lines: linesToChange(html), looks: [] };
    },

    assetUses() {
      return all().flatMap((t) =>
        [t.picture?.asset, t.font?.asset]
          .filter((a): a is string => typeof a === "string")
          .map((asset) => ({ asset, where: "theme" as const, id: t.id, name: t.name })),
      );
    },

    subscribe: (listener) => deps.settings.subscribe(ownThemesArea, listener),
    stop: letGo,
  };
}
