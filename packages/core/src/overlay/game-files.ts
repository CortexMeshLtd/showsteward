/**
 * A game as a file (decision 78; S-O82 Export, S-O83 Import): the file methods of `gameLayouts.*`.
 *
 * - Out: the game's name, its layouts, the pictures and counters they use (a counter by its name alone), and its theme with
 *   its HTML. Nothing of the streamer's that isn't one of these: game-place.ts and GAME_FILE_LEFT_OUT say what stays.
 * - In: `inspect` copies the file aside, checks all of it (game-file.ts) and adds nothing. `import` names the hash of what was
 *   looked at, and reads it again the same way: a file changed since is refused.
 * - It adds a game, its layouts as a group of their own, its theme beside the streamer's, and the pictures and counters that
 *   aren't there. It never replaces anything, and the game isn't picked, so nothing on stream changes. OBS holds every group's
 *   sources all the time, so it is given these as any other group's (scene-layouts.ts).
 * - All of it or nothing. The game and its layouts go in last, in one change; what went before them is taken back when a step
 *   fails, and at the next start (`recover`) when ShowSteward stopped half way.
 * - Undo takes back what an import added, but for what something else has come to use, which it names.
 */
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  COUNTERS_LIMITS,
  DEFAULT_LAYOUT_GROUP,
  freeThemeName,
  GAME_FILE_FORMAT,
  GAME_FILE_LIMITS,
  GAME_FILE_VERSION,
  GAME_LAYOUT_LIMITS,
  gameLayoutNameProblem,
  IPC_MAX_MESSAGE_BYTES,
  isBuiltInOverlayTheme,
  layoutGroupNameProblem,
  OVERLAY_THEMES,
  OWN_THEME_LIMITS,
  overlayThemeTweak,
  widgetLabel,
  type AppMethodHandlers,
  type ArrivedLookInfo,
  type GameExportCheck,
  type GameExportResult,
  type GameFileInspection,
  type GameFileList,
  type GameFileRefusal,
  type GameFileScene,
  type GameImportResult,
  type GameUndoImportResult,
  type LeavingLook,
  type SavedGameLayout,
  type SavedLayoutGroup,
} from "@showsteward/protocol";
import type { AssetStore } from "../assets/index.js";
import type { ArrivedLook, CarriedLook } from "../look-files/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { createJournal, type SettingsFileSystem } from "../settings/index.js";
import type { OverlaySettings } from "./area.js";
import { OverlayError } from "./errors.js";
import { checkGameList, gameFileBytes, hashOfFile, notAGame, readGameFile, refusals, sha256Of, type GameFileContent } from "./game-file.js";
import { idOf, type GameLayouts } from "./game-layouts.js";
import { layoutsOut, placeLayouts, printOfGroup, type LayoutsOut } from "./game-place.js";
import { addGroup, allGroups, everyLayout, groupOf, numberedName, removeGroup } from "./groups.js";
import { windowChange } from "./layout-ipc.js";
import { inStepWith } from "./layouts.js";
import type { Overlay } from "./overlay.js";
import type { LookLeaving, OwnThemes } from "./own-themes.js";
import type { SceneLayouts } from "./scene-layouts.js";
import type { OverlayTheme } from "./theme.js";
import { themeFileBytes } from "./theme-file.js";
import { saveThemeAs, sizeWords } from "./theme-save.js";

export type GameFilesMethod = `gameLayouts.${"exportCheck" | "export" | "inspect" | "import" | "undoImport"}`;

/** A counter as far as a game's file goes: what it is called, and whether it has counted. */
export interface GameCounter {
  readonly id: string;
  readonly name: string;
  readonly value: number;
  readonly last: unknown;
}

export interface GameFilesDeps {
  games: Pick<GameLayouts, "state" | "change">;
  overlay: Pick<Overlay, "saved">;
  scenes: Pick<SceneLayouts, "scenes" | "editScenes">;
  theme: Pick<OverlayTheme, "get">;
  ownThemes: Pick<OwnThemes, "list" | "import" | "undoImport" | "remove" | "clearFolder" | "freeId" | "describe" | "content" | "htmlLeaving">;
  assets: Pick<AssetStore, "get" | "resolve" | "import" | "remove">;
  counters: {
    list(): readonly GameCounter[];
    /** An id for a counter of this name; none of `taken`. */
    idFor(name: string, taken: ReadonlySet<string>): string;
    /** From nothing, and with no chat command: a file never gives viewers one. */
    create(id: string, name: string): Promise<unknown>;
    remove(id: string): Promise<void>;
    /** A command, a rule or a show uses it. */
    used(id: string): boolean;
  };
  /** What an import that was cut short left: `file` keeps its record, and `canTell` is false while part of the settings can't be read. */
  leftovers: { file: string; fs: Pick<SettingsFileSystem, "readText" | "writeAtomic" | "remove">; canTell: () => boolean };
  /** Where files wait while they are read and copied in. Default: the system's temp folder. */
  tempDir?: string;
  newId: () => string;
  clock: Clock;
  logger: Logger;
}

export interface GameFiles {
  /** True while an import runs, so the profile isn't changed under it. */
  importing(): boolean;
  /** Takes away what an import that was cut short last time had added. Once, at the start. */
  recover(): Promise<void>;
  /** Ends an import that is running, with what it added taken back. */
  stop(): Promise<void>;
  readonly handlers: Pick<AppMethodHandlers, GameFilesMethod>;
}

/** What an import adds, by id: on the disk before each is added. The theme and the counters may not be there yet. */
interface Added {
  readonly format: "showsteward-game-import";
  readonly version: 1;
  readonly done: boolean;
  readonly game: string;
  readonly group: string;
  readonly theme: string | null;
  readonly counters: readonly string[];
  /** Files new to the media library. */
  readonly files: readonly string[];
}
const NOTHING_ADDED: Added = { format: "showsteward-game-import", version: 1, done: true, game: "", group: "", theme: null, counters: [], files: [] };
function isAdded(value: unknown): value is Added {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  const names = (list: unknown): boolean => Array.isArray(list) && list.every((one) => typeof one === "string");
  return (
    v.format === NOTHING_ADDED.format &&
    v.version === 1 &&
    typeof v.done === "boolean" &&
    typeof v.game === "string" &&
    typeof v.group === "string" &&
    (v.theme === null || typeof v.theme === "string") &&
    names(v.counters) &&
    names(v.files)
  );
}

const CHANGED = "The file has changed since you looked at it, so nothing was added. Import it again.";
const STOPPED = "ShowSteward is closing, so nothing was added.";
const NOTHING = "Nothing was added.";
const HEADROOM = 64 * 1024;

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));
/** A refusal that comes from another part of ShowSteward, in its own words. */
const inWords = (err: unknown): never => {
  throw new OverlayError("invalid", messageOf(err));
};
const listed = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const low = (name: string): string => name.trim().toLowerCase();

export function createGameFiles(deps: GameFilesDeps): GameFiles {
  const { games, overlay, scenes, ownThemes, assets, counters } = deps;
  const log = deps.logger.child("game-files");
  const newId = (kind: string): string => idOf(kind, deps.newId());
  const journal = createJournal<Added>({ ...deps.leftovers, logger: log }, "a game's import", NOTHING_ADDED, isAdded);
  let importing = false;
  let stopping = false;

  /** One file at a time. */
  let queue: Promise<unknown> = Promise.resolve();
  const answer = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(
      () => windowChange(run, log),
      () => windowChange(run, log),
    );
    queue = next.catch(() => undefined);
    return next;
  };

  const gamesOf = (saved: OverlaySettings): readonly SavedGameLayout[] => saved.games ?? [];
  const themeNamed = (id: string): string => OVERLAY_THEMES.find((t) => t.id === id)?.name ?? ownThemes.list().find((t) => t.id === id)?.name ?? id;

  // ---------------------------------------------------------------- out

  interface Leaving {
    readonly name: string;
    readonly group: SavedLayoutGroup;
    readonly out: LayoutsOut;
    readonly theme: { readonly id: string; readonly own: boolean };
    /** The HTML for kinds of widget and for these widgets that can go, and the names of what can't. */
    readonly kinds: readonly CarriedLook[];
    readonly ones: readonly { readonly look: CarriedLook; readonly widget: string }[];
    readonly leftOut: readonly string[];
    readonly notes: readonly string[];
  }

  /** What of a game would go, as it is now. */
  async function leavingOf(id: string): Promise<Leaving> {
    const saved = overlay.saved();
    const game = gamesOf(saved).find((g) => g.id === id);
    if (!game) throw new OverlayError("invalid", "That game is not in the list any more. It may have been deleted in another window.");
    const wrong = games.state().games.find((g) => g.id === id)?.wrong ?? [];
    const notes: string[] = [];
    if (wrong.includes("layouts-gone")) notes.push("Its own layouts were deleted, so Default's go in the file.");
    const group = groupOf(saved, wrong.includes("layouts-gone") ? DEFAULT_LAYOUT_GROUP : (game.group ?? DEFAULT_LAYOUT_GROUP));
    const themeId = wrong.includes("theme-gone") ? games.state().themeWithoutGame : game.theme;
    if (wrong.includes("theme-gone")) notes.push(`Its own theme was deleted, so ${themeNamed(themeId)} goes in the file.`);
    const own = !isBuiltInOverlayTheme(themeId);
    const { accent, font } = overlayThemeTweak(deps.theme.get(), themeId);
    if (!own) {
      const stay = [
        ...(accent !== null || font !== "theme" ? ["the colour and font you changed on it"] : []),
        ...(Object.keys(deps.theme.get().picks[themeId] ?? {}).length > 0 ? ["the animations you picked for its alerts"] : []),
      ];
      if (stay.length > 0) notes.push(`${themeNamed(themeId)} goes by name, without ${stay.join(", or ")}.`);
    }

    const there = new Set<string>();
    for (const widget of group.layouts.flatMap((l) => l.widgets)) {
      const { asset } = widget.props;
      if (widget.type !== "image" || typeof asset !== "string" || asset === "" || there.has(asset)) continue;
      const found = await assets.get(asset).catch(() => null);
      if (found?.kind === "image") there.add(asset);
      else
        notes.push(
          found
            ? `${found.name} can't go in the file. Only still pictures can.`
            : "One of its pictures isn't in your media library any more, so it can't go in the file.",
        );
    }
    const known = new Set(counters.list().map((c) => c.id));
    const out = layoutsOut(group, { media: (asset) => there.has(asset), counter: (counter) => known.has(counter) });

    const html = own ? await ownThemes.htmlLeaving(themeId, [...out.numbers.keys()]) : { kinds: [], ones: [] };
    const kinds: CarriedLook[] = [];
    const ones: { look: CarriedLook; widget: string }[] = [];
    const stays: { name: string; why: string }[] = [];
    const says: string[] = [];
    const take = ({ info, look }: LookLeaving, name: string, put: (look: CarriedLook) => unknown): void => {
      if (!look) stays.push({ name, why: info.why ?? "" });
      else if (kinds.length + ones.length >= GAME_FILE_LIMITS.looks)
        stays.push({ name, why: `A game's file has room for ${GAME_FILE_LIMITS.looks} pieces of HTML.` });
      else {
        put(look);
        says.push(...saysWords(info, name));
      }
    };
    for (const kind of html.kinds) take(kind, kind.info.name, (look) => kinds.push(look));
    for (const one of html.ones) take(one, labelHere(group, one.widget), (look) => ones.push({ look, widget: one.widget }));
    if (stays.length === 1) notes.push(`The HTML for ${stays[0]!.name} can't go with it. ${stays[0]!.why}`.trim());
    if (stays.length > 1) notes.push(`HTML for ${stays.length} widgets can't go with it: ${listed(stays.map((s) => s.name))}. Open the theme to see why.`);
    notes.push(...says);
    return {
      name: game.name,
      group,
      out,
      theme: { id: themeId, own },
      kinds,
      ones,
      leftOut: stays.map((s) => s.name),
      notes: [...new Set(notes)].slice(0, 8).map((n) => n.slice(0, 400)),
    };
  }
  /** The channel's name, typed in the HTML: to know before it goes to somebody else. */
  const saysWords = ({ says }: LeavingLook, name: string): string[] =>
    says[0] ? [`The HTML for ${name} says "${says[0].word}" on line ${says[0].line} of its ${says[0].part === "html" ? "HTML" : "CSS"}.`] : [];
  /** What a widget is called where it is shown: a counter's by the counter's name. */
  function labelHere(group: SavedLayoutGroup, id: string): string {
    const widget = group.layouts.flatMap((l) => l.widgets).find((w) => w.id === id);
    if (!widget) return "a widget";
    const counter = widget.type === "counter" ? counters.list().find((c) => c.id === widget.props.counter)?.name : undefined;
    return widgetLabel(counter === undefined ? widget : { ...widget, props: { ...widget.props, label: counter } });
  }

  async function exportCheck(id: string): Promise<GameExportCheck> {
    const { name, out, theme, kinds, ones, leftOut, notes } = await leavingOf(id);
    return {
      name,
      layouts: out.layouts.length,
      media: out.media.length,
      theme: { name: themeNamed(theme.id), own: theme.own, looks: kinds.length + ones.length, looksLeftOut: [...leftOut] },
      counters: out.counters.length,
      goals: out.goals,
      notes: [...notes],
    };
  }

  async function exportGame(id: string, file: string, withTheme: boolean, replace: boolean): Promise<GameExportResult> {
    const failed = (title: string, reason: string, bytes = 0): GameExportResult => ({ saved: false, title, reason: reason.slice(0, 600), bytes });
    const { name, out, theme, kinds, ones } = await leavingOf(id);
    const own = theme.own && withTheme;
    const at = deps.clock.now();

    const media: Buffer[] = [];
    const mediaList: GameFileList["media"] = [];
    for (const asset of out.media) {
      const { name: called, format } = await assets.get(asset);
      const found = await assets.resolve(asset);
      const data = found && (await readFile(found.file).catch(() => null));
      if (!data)
        return failed(
          "One of its pictures is missing",
          `${called} isn't in your media library any more. Choose another in Overlay layouts, then export it again.`,
        );
      media.push(data);
      mediaList.push({ name: called.slice(0, 120), format, sha256: sha256Of(data) });
    }
    const mediaBytes = media.reduce((sum, data) => sum + data.length, 0);
    if (mediaBytes > GAME_FILE_LIMITS.mediaBytes)
      return failed(
        "Its pictures are too big",
        `They come to ${sizeWords(mediaBytes)}, and a game's file can hold ${sizeWords(GAME_FILE_LIMITS.mediaBytes)}. Use smaller ones, then export it again.`,
        mediaBytes,
      );

    let themeBytes: Buffer | null = null;
    if (own) {
      try {
        themeBytes = await themeFileBytes({ ...(await ownThemes.content(theme.id)), looks: kinds }, at);
      } catch (err) {
        return failed("Its theme can't go in the file", `${messageOf(err)} You can also export the game without its theme.`);
      }
      if (themeBytes.length > OWN_THEME_LIMITS.themeFileBytes)
        return failed(
          "Its theme is too big",
          `It is ${sizeWords(themeBytes.length)}, and a theme can be up to ${sizeWords(OWN_THEME_LIMITS.themeFileBytes)} in a file. Use smaller pictures in it, or export the game without its theme.`,
          themeBytes.length,
        );
    }
    const carried = own ? ones : [];
    const names = new Map(counters.list().map((c) => [c.id, c.name]));
    // As it will be read: what is only `undefined` here isn't in the file.
    const list: unknown = JSON.parse(
      JSON.stringify({
        format: GAME_FILE_FORMAT,
        version: GAME_FILE_VERSION,
        name,
        canvas: { width: overlay.saved().canvas.width, height: overlay.saved().canvas.height },
        layouts: out.layouts,
        defaultLayout: out.defaultLayout,
        media: mediaList,
        counters: out.counters.map((counter) => ({ name: names.get(counter) ?? "" })),
        theme: own ? { kind: "own" } : theme.own ? null : { kind: "built-in", id: theme.id },
        widgetHtml: carried.map(({ widget }) => ({ widget: out.numbers.get(widget)! })),
      } satisfies GameFileList),
    );
    const checked = checkGameList(list);
    if (typeof checked === "string") {
      log.warn("a game could not be written as a file that can be read again", { id });
      return failed(
        "The game couldn't be exported",
        "Something in its layouts can't be written in a file. Open each of them in Overlay layouts, then try again.",
      );
    }
    const bytes = await gameFileBytes({ list: checked, media, theme: themeBytes, widgetLooks: carried.map((c) => c.look) }, at);
    if (bytes.length > GAME_FILE_LIMITS.fileBytes)
      return failed(
        "It is too big for a file",
        `It is ${sizeWords(bytes.length)}, and a game's file can be up to ${sizeWords(GAME_FILE_LIMITS.fileBytes)}. Use smaller pictures, or leave its theme out.`,
        bytes.length,
      );
    const problem = await saveThemeAs(file, bytes, { kind: "file", replace });
    if (problem) return { ...problem, reason: problem.reason.slice(0, 600) };
    log.info("game exported", { id, layouts: checked.layouts.length, theme: own, bytes: bytes.length });
    return { saved: true, bytes: bytes.length };
  }

  // ---------------------------------------------------------------- in

  interface Opened {
    readonly file: { readonly name: string; readonly bytes: number };
    readonly hash: string;
    /** A folder of its own, gone once it is done with. */
    readonly folder: string;
    readonly content: GameFileContent;
  }

  /** Copies the file aside, so what is checked is what is used, and reads it. `expected`: the hash of what was looked at. */
  async function opened<T>(
    source: string,
    use: (opened: Opened) => Promise<T>,
    refused: (refusal: GameFileRefusal, file: Opened["file"]) => T,
    expected?: string,
  ): Promise<T> {
    const name = path.basename(source).slice(-260);
    const bytes = await stat(source).then(
      (s) => s.size,
      () => 0,
    );
    const file = { name, bytes };
    const other = await notAGame(source, name);
    if (other) return refused(other, file);
    const folder = await mkdtemp(path.join(deps.tempDir ?? tmpdir(), "showsteward-game-"));
    try {
      const copy = path.join(folder, "game");
      try {
        await copyFile(source, copy);
      } catch {
        return refused(refusals(name).unreadable, file);
      }
      const hash = await hashOfFile(copy);
      if (expected !== undefined && hash !== expected) throw new OverlayError("invalid", CHANGED);
      const read = await readGameFile(copy, name, path.join(folder, "theme.showsteward-theme"));
      return read.ok ? await use({ file, hash, folder, content: read.content }) : refused(read.refusal, file);
    } finally {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /** The counters of the file: the streamer's own of that name, or null for one to add. */
  const countersFor = (list: GameFileList): { name: string; id: string | null }[] => {
    const here = new Map(counters.list().map((c) => [low(c.name), c.id]));
    return list.counters.map(({ name }) => ({ name, id: here.get(low(name)) ?? null }));
  };

  /** What there is no room for; null when there is room for all of it. */
  function full(list: GameFileList): GameFileRefusal | null {
    const say = (title: string, text: string): GameFileRefusal => ({ kind: "full", title, text: `${text}, then import it again. ${NOTHING}` });
    const saved = overlay.saved();
    if (gamesOf(saved).length >= GAME_LAYOUT_LIMITS.games)
      return say("There's no room for another game", `You have ${GAME_LAYOUT_LIMITS.games} games, the most there can be. Delete one you don't play`);
    if (allGroups(saved).length > GAME_LAYOUT_LIMITS.groups)
      return say(
        "There's no room for another workspace",
        `You have ${GAME_LAYOUT_LIMITS.groups} workspaces besides Default, the most there can be. Delete one in Overlay layouts`,
      );
    if (list.theme?.kind === "own" && ownThemes.list().length >= OWN_THEME_LIMITS.themes)
      return say("There's no room for another theme", `You have ${OWN_THEME_LIMITS.themes} themes of your own, the most there can be. Delete one in Themes`);
    const more = countersFor(list).filter((c) => c.id === null).length;
    if (more > 0 && counters.list().length + more > COUNTERS_LIMITS.max)
      return say(
        `There's no room for its ${more === 1 ? "counter" : "counters"}`,
        `It would add ${more}, and you can have up to ${COUNTERS_LIMITS.max} counters. Delete ${more === 1 ? "one" : "some"} you don't use`,
      );
    return null;
  }

  /** What the HTML for each single widget is called: the widget's own name. */
  const namesOfWidgets = (list: GameFileList): string[] =>
    list.widgetHtml.map(({ widget }) => {
      const found = list.layouts.flatMap((l) => l.widgets).find((w) => w.number === widget)!;
      const counter = found.type === "counter" && found.counter !== undefined ? { label: list.counters[found.counter - 1]!.name } : {};
      return widgetLabel({ ...found, id: "w", props: { ...found.settings, ...counter } });
    });

  const inspect = (source: string): Promise<GameFileInspection> =>
    opened<GameFileInspection>(
      source,
      async ({ file, hash, content }) => {
        const { list, theme } = content;
        const say = refusals(file.name);
        const no = (refusal: GameFileRefusal): GameFileInspection => ({ ok: false, file, refusal });
        const wanted = countersFor(list);
        const saved = overlay.saved();
        // Only to know that it fits and what it would add: these ids are nobody's.
        const placed = placeLayouts(list, saved, {
          group: "g-new",
          name: list.name,
          media: () => "",
          counter: (n) => wanted[n - 1]!.id ?? `new-${n}`,
          scenes: [],
          newId,
        });
        if (!placed) return no(say.wrong);
        const noRoom = full(list);
        if (noRoom) return no(noRoom);

        const mine = gamesOf(saved);
        const taken = (name: string): boolean => gameLayoutNameProblem(name, mine) !== null;
        const here: GameFileScene[] = scenes
          .scenes()
          .slice(0, 1000)
          .map(({ name, uuid }) => ({ name, uuid }));
        const free = [...here];
        const layouts = list.layouts.map(({ name, scenes: were }) => {
          const match = were.map((scene) => free.find((s) => s.name === scene)).find((s) => s !== undefined) ?? null;
          if (match) free.splice(free.indexOf(match), 1);
          return { name, scenes: were, match };
        });
        const looks: ArrivedLookInfo[] = theme ? await ownThemes.describe([...theme.looks, ...content.widgetLooks]) : [];
        namesOfWidgets(list).forEach((name, i) => {
          const at = theme!.looks.length + i;
          looks[at] = { ...looks[at]!, name };
        });
        const settings = theme?.content.settings;
        const inspection: GameFileInspection = {
          ok: true,
          file,
          hash,
          name: list.name,
          suggested: numberedName(list.name, taken, GAME_LAYOUT_LIMITS.name),
          taken: taken(list.name) ? (mine.find((g) => low(g.name) === low(list.name))?.name ?? list.name) : null,
          layouts,
          scenes: here,
          media: list.media.length,
          theme: settings
            ? {
                name: freeThemeName(settings.name, themeTaken),
                own: true,
                look: settings.look,
                parts: settings.parts,
                knobs: settings.knobs,
                font: settings.font ? { family: settings.font.family } : null,
                looks,
              }
            : list.theme?.kind === "built-in" && isBuiltInOverlayTheme(list.theme.id)
              ? { name: themeNamed(list.theme.id), own: false, look: list.theme.id, parts: null, font: null, looks: [] }
              : null,
          adds: { counters: wanted.flatMap((c) => (c.id === null ? [c.name] : [])), goals: placed.goals.map((g) => g.slice(0, 60)) },
        };
        // It goes to the window in one message, and all of its HTML has to be there to be read.
        return Buffer.byteLength(JSON.stringify(inspection)) > IPC_MAX_MESSAGE_BYTES - HEADROOM
          ? no({ ...say.tooBig, text: `Its HTML is too long to show you before it is added. ${NOTHING}` })
          : inspection;
      },
      (refusal, file) => ({ ok: false, file, refusal }),
    );
  const themeTaken = (name: string): boolean => ownThemes.list().some((t) => low(t.name) === low(name));

  /** The HTML that was kept, each as it was seen. Any that isn't there, or can't be used, stops everything. */
  function chosen(content: GameFileContent, kept: readonly string[]): { kinds: string[]; ones: { look: ArrivedLook; number: number }[]; leftOut: string[] } {
    const wanted = new Set(kept);
    const kinds = content.theme?.looks ?? [];
    const names = [...kinds.map((l) => l.name.slice(0, 200)), ...namesOfWidgets(content.list)];
    const all = [...kinds, ...content.widgetLooks];
    for (const hash of wanted) {
      const at = all.findIndex((l) => l.hash === hash);
      if (at < 0) throw new OverlayError("invalid", CHANGED);
      if (!all[at]!.ok) throw new OverlayError("invalid", `The HTML for ${names[at] || "one widget"} can't be used as it is, so it can't be added. ${NOTHING}`);
    }
    const isKept = (look: ArrivedLook): boolean => look.hash !== null && wanted.has(look.hash);
    return {
      kinds: kinds.filter(isKept).map((l) => l.hash!),
      ones: content.widgetLooks.flatMap((look, i) => (isKept(look) ? [{ look, number: content.list.widgetHtml[i]!.widget }] : [])),
      leftOut: names.filter((_name, i) => !isKept(all[i]!)),
    };
  }

  /** What the last imports added, by game, until ShowSteward is closed. */
  const imported = new Map<string, Added & { readonly print: string; readonly counterNames: ReadonlyMap<string, string> }>();

  /** Adds all of it, or takes back what it had added and says why. */
  async function add({ content, folder }: Opened, name: string, on: readonly (GameFileScene | null)[], kept: readonly string[]): Promise<GameImportResult> {
    const { list, media, theme } = content;
    const taken = gameLayoutNameProblem(name, gamesOf(overlay.saved()));
    if (taken) throw new OverlayError("invalid", taken);
    const noRoom = full(list);
    if (noRoom) throw new OverlayError("invalid", `${noRoom.title}. ${noRoom.text}`);
    if (on.length !== list.layouts.length) throw new OverlayError("invalid", CHANGED);
    on.forEach((scene, i) => {
      if (scene && on.findIndex((s) => s?.uuid === scene.uuid) < i)
        throw new OverlayError("invalid", `A scene can show only one of the game's layouts. Choose another for ${list.layouts[i]!.name}.`);
    });
    const html = chosen(content, kept);

    let added: Added = {
      ...NOTHING_ADDED,
      done: false,
      game: newId("game"),
      group: newId("g"),
      theme: theme ? ownThemes.freeId() : null,
    };
    const note = async (more: Partial<Added>): Promise<void> => {
      // Before anything can fail: what is there already has to be taken back.
      added = { ...added, ...more };
      if (stopping) throw new OverlayError("invalid", STOPPED);
      await journal.write(added);
    };
    const noteFile = (asset: string): Promise<void> => note({ files: [...added.files, asset] });
    try {
      await note({});
      const pictures: string[] = [];
      for (const [i, data] of media.entries()) {
        const called = list.media[i]!.name;
        const at = path.join(folder, `picture-${i + 1}`);
        await writeFile(at, data);
        const result = await assets.import({ path: at, name: called, resave: true });
        if (!result.added) throw new OverlayError("invalid", `${called} couldn't be added: ${result.reason} ${NOTHING}`);
        if (!result.duplicate) await noteFile(result.asset.id);
        pictures.push(result.asset.id);
      }

      const ids = new Set(counters.list().map((c) => c.id));
      const counterNames = new Map<string, string>();
      const counterIds = countersFor(list).map(({ name: called, id }) => {
        if (id !== null) return id;
        const made = counters.idFor(called, ids);
        ids.add(made);
        counterNames.set(made, called);
        return made;
      });
      await note({ counters: [...counterNames.keys()] });
      for (const [id, called] of counterNames) await counters.create(id, called).catch(inWords);

      const placed = placeLayouts(list, overlay.saved(), {
        group: added.group,
        name: numberedName(name, (n) => layoutGroupNameProblem(n, allGroups(overlay.saved())) !== null, GAME_LAYOUT_LIMITS.name),
        media: (n) => pictures[n - 1]!,
        counter: (n) => counterIds[n - 1]!,
        scenes: on,
        newId,
      });
      if (!placed) throw new OverlayError("invalid", `Its layouts don't fit your canvas. ${NOTHING}`);

      let themeId = list.theme?.kind === "built-in" ? list.theme.id : games.state().themeWithoutGame;
      if (theme && added.theme !== null) {
        const ones = html.ones.map(({ look, number }) => ({ look, widget: placed.ids.get(number)! }));
        await ownThemes.import(theme.file, "keep-both", html.kinds, { id: added.theme, ones, noted: noteFile }).catch(inWords);
        themeId = added.theme;
      }

      await note({});
      const { problem } = await games.change(() =>
        scenes.editScenes((saved) => {
          const problemNow = gameLayoutNameProblem(name, gamesOf(saved));
          if (problemNow) throw new OverlayError("invalid", problemNow);
          if (gamesOf(saved).length >= GAME_LAYOUT_LIMITS.games)
            throw new OverlayError("invalid", `You can have up to ${GAME_LAYOUT_LIMITS.games} games. ${NOTHING}`);
          // A goal that is there already has whatever it has got to by now.
          const layouts = placed.group.layouts.map((l) => ({ ...l, widgets: l.widgets.map((w) => inStepWith(saved, w)) }));
          const next = addGroup(saved, { ...placed.group, layouts });
          return { ...next, games: [...gamesOf(saved), { id: added.game, name: name.trim(), group: added.group, theme: themeId }] };
        }),
      );
      await journal.end();
      imported.set(added.game, { ...added, print: printOfGroup(allGroups(overlay.saved()).find((g) => g.id === added.group) ?? placed.group), counterNames });
      log.info("game imported", { id: added.game, layouts: list.layouts.length, pictures: added.files.length, counters: added.counters.length });
      return { id: added.game, name: name.trim(), state: games.state(), leftOut: html.leftOut, problem: problem?.slice(0, 2000) ?? null };
    } catch (err) {
      log.warn("a game could not be imported, so what it had added is taken back", { error: messageOf(err) });
      await takeBack(added);
      await journal.end();
      throw err;
    }
  }

  /** The overlay without this game and, unless another uses it, its group. */
  const without =
    (game: string, group: string | null) =>
    (saved: OverlaySettings): OverlaySettings => {
      const { games: all = [], ...rest } = saved;
      const left = all.filter((g) => g.id !== game);
      const next: OverlaySettings = { ...rest, ...(left.length > 0 ? { games: left } : {}) };
      return group !== null && allGroups(next).some((g) => g.id === group) ? removeGroup(next, group).state : next;
    };

  /** Takes away everything an import had added that was never whole. What can't be is said in the log, and the rest still goes. */
  async function takeBack({ game, group, theme, counters: made, files }: Added): Promise<void> {
    const kept: string[] = [];
    const each = async (what: string, take: () => Promise<unknown>): Promise<void> => {
      try {
        if ((await take()) === false) kept.push(what);
      } catch (err) {
        kept.push(what);
        log.warn("something a game's import left could not be taken away", { what, error: messageOf(err) });
      }
    };
    const saved = overlay.saved();
    if (gamesOf(saved).some((g) => g.id === game) || allGroups(saved).some((g) => g.id === group))
      await each("layouts", () => games.change(() => scenes.editScenes(without(game, group))));
    if (theme !== null && ownThemes.list().some((t) => t.id === theme))
      await each("theme", async () => (deps.theme.get().theme === theme ? false : ownThemes.remove(theme, null, "delete")));
    else if (theme !== null) await each("animations", () => ownThemes.clearFolder(theme));
    for (const id of made) if (counters.list().some((c) => c.id === id)) await each(`counter ${id}`, async () => (untouched(id) ? counters.remove(id) : false));
    for (const id of files) if (await assets.get(id).catch(() => null)) await each(`file ${id}`, async () => (await assets.remove(id)).removed);
    if (kept.length > 0) log.warn("some of what a game's import added stays", { kept });
  }
  /** It has never counted. */
  const untouched = (id: string): boolean => {
    const counter = counters.list().find((c) => c.id === id);
    return counter?.value === 0 && counter.last === null;
  };

  async function undo(id: string): Promise<GameUndoImportResult> {
    const was = imported.get(id);
    const no = (reason: string): GameUndoImportResult => ({ ok: false, reason });
    if (!was) return no("It can't be taken back any more. You can delete the game instead.");
    const saved = overlay.saved();
    const name = gamesOf(saved).find((g) => g.id === id)?.name ?? "The game";
    if (saved.game === id) return no(`${name} is on your stream now. Pick another game first.`);
    const others = gamesOf(saved).filter((g) => g.id !== id);
    const kept: string[] = [];

    const group = allGroups(saved).find((g) => g.id === was.group);
    const sharing = others.find((g) => g.group === was.group);
    let going: string | null = null;
    if (group && sharing) kept.push(`Its layouts stay, because ${sharing.name} uses them.`);
    else if (group && printOfGroup(group) !== was.print) kept.push("Its layouts stay, because you have changed them.");
    else if (group) going = group.id;
    await games.change(() => scenes.editScenes(without(id, going)));
    imported.delete(id);

    const theme = ownThemes.list().find((t) => t.id === was.theme);
    if (theme) {
      const using = gamesOf(overlay.saved()).find((g) => g.theme === theme.id);
      const { themeWithoutGame } = overlay.saved();
      if (using) kept.push(`${theme.name} stays, because ${using.name} uses it.`);
      else if (deps.theme.get().theme === theme.id || themeWithoutGame === theme.id) kept.push(`${theme.name} stays, because your overlay uses it.`);
      else if (!(await ownThemes.undoImport(theme.id)).ok) kept.push(`${theme.name} stays, because you have changed it.`);
    }
    for (const [counter, called] of was.counterNames) {
      const now = counters.list().find((c) => c.id === counter);
      if (!now) continue;
      const shown = everyLayout(overlay.saved()).some((l) => l.widgets.some((w) => w.props.counter === counter));
      if (shown || counters.used(counter)) kept.push(`The counter ${now.name} stays, because something else uses it.`);
      else if (!untouched(counter) || now.name !== called) kept.push(`The counter ${now.name} stays, because it has been used or changed.`);
      else
        await counters.remove(counter).catch((err: unknown) => {
          log.warn("a counter could not be taken back", { counter, error: messageOf(err) });
          kept.push(`The counter ${now.name} stays, because it couldn't be deleted.`);
        });
    }
    let files = 0;
    for (const file of was.files) {
      // The theme took its own with it.
      if (!(await assets.get(file).catch(() => null))) continue;
      const gone = await assets.remove(file).then(
        (r) => r.removed,
        () => false,
      );
      if (!gone) files++;
    }
    if (files > 0)
      kept.push(
        `${files === 1 ? "One of its pictures or fonts stays" : `${files} of its pictures and fonts stay`} in your media library, because something uses ${files === 1 ? "it" : "them"}.`,
      );
    log.info("a game's import taken back", { id, kept: kept.length });
    return { ok: true, state: games.state(), kept: shortened(kept) };
  }
  /** At most ten lines, the last of them for the rest. */
  const shortened = (lines: readonly string[]): string[] => {
    const all = lines.map((l) => l.slice(0, 300));
    return all.length <= 10 ? all : [...all.slice(0, 9), `${all.length - 9} more things it added stay, because they are used or changed.`];
  };

  return {
    importing: () => importing,

    async recover() {
      const left = await journal.left();
      if (left) {
        if (!deps.leftovers.canTell()) log.warn("a game's import was cut short, and what it added stays: part of your settings could not be read");
        // The game goes in last, with its layouts: once it is there, so is everything else.
        else if (!gamesOf(overlay.saved()).some((g) => g.id === left.game)) {
          await takeBack(left);
          log.info("a game's import that was cut short was taken away");
        }
      }
      // Only ever for the next start: after that, what it lists may be in use.
      await journal.end();
    },

    async stop() {
      stopping = true;
      await queue;
    },

    handlers: {
      "gameLayouts.exportCheck": ({ id }) => answer(() => exportCheck(id)),
      "gameLayouts.export": ({ id, path: file, theme, replace }) => answer(() => exportGame(id, file, theme, replace)),
      "gameLayouts.inspect": ({ path: file }) => answer(() => inspect(file)),
      "gameLayouts.import": ({ path: file, hash, name, scenes: on, looks }) =>
        answer(async () => {
          importing = true;
          try {
            return await opened(
              file,
              (found) => add(found, name, on, looks),
              (refusal): GameImportResult => {
                throw new OverlayError("invalid", `${refusal.title}. ${refusal.text}`);
              },
              hash,
            );
          } finally {
            importing = false;
          }
        }),
      "gameLayouts.undoImport": ({ id }) => answer(() => undo(id)),
    },
  };
}
