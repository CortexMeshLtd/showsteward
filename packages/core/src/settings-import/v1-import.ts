/**
 * What an import from Intermission V1 makes besides rules (decision record 59; W-21 to W-27, S-30,
 * S-49): the command videos in the media library, an animation of the streamer's own for each, an
 * alert set and an overlay theme of their own called "Intermission", and a layout for each set of
 * scenes that showed V1's pages, with the overlay added to those scenes in OBS. Also hiding V1's
 * sources in OBS (hidden, not deleted), and taking all of it out again, leaving what the streamer has
 * changed since.
 *
 * Owner's choices (decision record 59): alerts use ShowSteward's own animations and sounds (V1's
 * whoosh never comes); commands wait for alerts, as every command does; chat has ShowSteward's own
 * look in V1's place; V1's sources are hidden only when the streamer asks.
 */
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import {
  ALERT_SETS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  BUILT_IN_ANIMATIONS,
  OVERLAY_THEME_IDS,
  OVERLAY_THEMES,
  type SettingsImportPlaces,
  type SettingsImportUndoPreview,
  type V1Page,
  type V1PlaceGroup as V1PlaceGroupView,
  type V1Record,
} from "@showsteward/protocol";
import type { Alerts } from "../alerts/index.js";
import type { AnimationSets } from "../animation-sets/index.js";
import type { AnimationLibrary } from "../animations/index.js";
import type { AssetStore } from "../assets/index.js";
import type { Commands } from "../commands/index.js";
import type { Rule, RuleStore } from "../engine/index.js";
import type { Obs } from "../obs/index.js";
import type { ObsSources, SceneMemory, SourceKeeper, V1SourceItem, V1Sources } from "../obs-sources/index.js";
import {
  defaultGroupOf,
  freeV1LayoutName,
  groupV1Scenes,
  inDefaultGroup,
  layoutPrint,
  placeV1Layouts,
  sceneLayoutNow,
  unplaceV1Layouts,
  wholeCanvas,
  type ObsSceneRef,
  type Overlay,
  type OverlayTheme,
  type OwnThemes,
  type SavedOverlay,
  type SceneLayouts,
  type V1Box,
  type V1SceneBoxes,
} from "../overlay/index.js";
import type { Logger } from "../ports/index.js";
import { andList, plural } from "./model.js";
import type { ObsWaiting, SceneItemRecord, V1Set, V1Undo } from "./stores.js";
import { mark, type KeptItem } from "./undo.js";
import { copyV1Videos, V1_COMMAND_VIDEOS, type V1Videos } from "./v1-program.js";

export interface V1ImportDeps {
  assets: Pick<AssetStore, "import" | "remove" | "get" | "usage">;
  /** `profilesUsing`: an animation a profile not in use plays stays (animation-sets refuses to delete it). */
  library: Pick<AnimationLibrary, "addAll" | "has" | "list" | "get"> & Partial<Pick<AnimationLibrary, "profilesUsing">>;
  sets: Pick<AnimationSets, "copyBuiltIn" | "remove" | "find" | "list" | "removeAnimation">;
  /** A built-in set's animation documents, as the player builds them. */
  builtInSources: (set: string) => unknown[];
  ownThemes: Pick<OwnThemes, "create" | "remove" | "list">;
  overlayTheme: Pick<OverlayTheme, "get" | "use"> & Partial<Pick<OverlayTheme, "subscribe">>;
  overlay: Pick<Overlay, "saved" | "edit">;
  alerts: Pick<Alerts, "list" | "useSet">;
  commands: Pick<Commands, "settings" | "saveSettings">;
  rules: Pick<RuleStore, "list">;
  /** Null: OBS is switched off for this Core (tests). */
  obs: Pick<Obs, "state"> | null;
  v1Sources: V1Sources | null;
  obsSources: Pick<ObsSources, "ensure"> | null;
  /** Decision 61: the take-out brings OBS in step through it, each scene back to its layout's source or none, and the import's layouts' sources deleted. */
  layoutScenes?: Pick<SceneLayouts, "editScenes" | "perLayout"> | null;
  keeper: Pick<SourceKeeper, "checkNow"> | null;
  /** The scenes the source keeper remembers having the overlay. */
  sceneMemory: SceneMemory | null;
  /** Where videos are copied out to before they go into the media library. */
  tempDir: string;
  newId: () => string;
  logger: Logger;
}

/** What a take-out of V1's part takes away (or, in a dry run, would): S-30-v1-out's lines count only these. */
export interface V1Goes {
  theme: boolean;
  /** The import's own alert set goes; false when it stays with something of the streamer's in it. */
  set: boolean;
  animations: number;
  videos: number;
  bytes: number;
  /** The layouts' ids. */
  layouts: string[];
}

/** "still used by !mydance and Gameplay, so it stays." Cut short to fit the record (300 characters). */
function usedBy(names: readonly string[], then: string): string {
  const shown = names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : [...names];
  const list = andList(shown);
  const room = 300 - then.length - 20;
  return `still used by ${list.length > room ? `${list.slice(0, room - 1)}…` : list}, ${then}`;
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

export const emptyV1Undo = (themeBefore: string, alertSetBefore: string | null): V1Undo => ({
  assets: [],
  animations: [],
  videos: { count: 0, bytes: 0 },
  set: null,
  alertSetBefore,
  theme: null,
  themeBefore,
  sharedBefore: null,
  places: "none",
  layouts: [],
  scenesBefore: [],
  moved: null,
  overlayAdded: [],
  hidden: [],
  sources: [],
});

/** "21.6 MB". */
export function megabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 10 ? `${mb.toFixed(1)} MB` : mb >= 0.1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

const themeName = (id: string, own: readonly { id: string; name: string }[]): string =>
  OVERLAY_THEMES.find((t) => t.id === id)?.name ?? own.find((t) => t.id === id)?.name ?? id;

const PAGE_WORDS: Readonly<Record<V1Page, string>> = { events: "events", commands: "commands", chat: "chat", music: "music" };
const WIDGET_WORDS: Readonly<Record<V1Page, string>> = { events: "alerts", commands: "command videos", chat: "chat", music: "Now playing" };

/** One read of OBS for V1's places, kept until it is used or read again. */
export interface PlacesRead {
  id: string;
  view: SettingsImportPlaces;
  items: V1SourceItem[];
}

/** An animation id that is free, from a base. */
function freeId(base: string, taken: (id: string) => boolean, given: Set<string>): string {
  let id = base;
  for (let n = 2; taken(id) || given.has(id); n++) id = `${base}-${n}`;
  given.add(id);
  return id;
}

export function createV1Import(deps: V1ImportDeps) {
  const log = deps.logger.child("settings-import-v1");
  let lastRead: PlacesRead | null = null;

  const connected = (): boolean => deps.obs?.state().status === "connected";
  const obsScenes = (): ObsSceneRef[] => (connected() ? (deps.obs?.state().scenes ?? []).map(({ name, uuid }) => ({ name, uuid })) : []);

  // ---------------------------------------------------------------- what the record holds

  /** Every alert set the record holds: this import's, and those of earlier imports from V1 joined into it (IMP5-2). */
  const setsOf = (undo: V1Undo): V1Set[] => [...(undo.set ? [undo.set] : []), ...(undo.earlier ?? []).flatMap((e) => (e.set ? [e.set] : []))];
  const themesOf = (undo: V1Undo): { id: string; name: string }[] => [
    ...(undo.theme ? [undo.theme] : []),
    ...(undo.earlier ?? []).flatMap((e) => (e.theme ? [e.theme] : [])),
  ];
  const themeMark = (t: ReturnType<OwnThemes["list"]>[number]): string => mark([t.name, t.parts, t.picture, t.font]);

  /**
   * The animations the import made for a set. A record from before they were kept: the set's members copied from the
   * built-in set it came from when the set was made; one the streamer put in it since is theirs.
   */
  function madeIn(s: V1Set): Set<string> {
    if (s.members) return new Set(s.members);
    const set = deps.sets.find(s.id);
    if (!set) return new Set();
    const from = new Set(BUILT_IN_ANIMATIONS.filter((a) => a.set === s.from).map((a) => a.id));
    const entries = new Map(deps.library.list().animations.map((a) => [a.id, a]));
    return new Set(
      Object.values(set.members).filter((id): id is string => {
        const entry = typeof id === "string" ? entries.get(id) : undefined;
        return entry !== undefined && entry.basedOn !== null && from.has(entry.basedOn) && entry.createdAt !== null && entry.createdAt <= set.createdAt;
      }),
    );
  }

  /** A set's animation the streamer changed since it came in: by its mark, or, in a record from before marks were kept for them, by its date. */
  function memberChanged(s: V1Set, id: string, after: Record<string, string> | undefined): boolean {
    const was = after?.[`setAnimation:${id}`];
    if (was !== undefined) return was !== mark(deps.library.get(id));
    if (s.members) return false;
    const entry = deps.library.list().animations.find((a) => a.id === id);
    return entry !== undefined && entry.updatedAt !== null && entry.createdAt !== null && entry.updatedAt > entry.createdAt;
  }

  /**
   * The set the alerts go back to when the import's set comes out: the one they used before, or, when that has been
   * deleted since, the built-in set the import's was copied from (IMP5-7).
   */
  function alertsBackTo(undo: V1Undo): string[] {
    const ours = new Set(setsOf(undo).map((s) => s.id));
    const before = undo.alertSetBefore;
    const there = (id: string): boolean => ALERT_SETS.some((a) => a.id === id) || deps.sets.find(id) !== undefined;
    return [...new Set([...(before && !ours.has(before) && there(before) ? [before] : []), ...setsOf(undo).map((s) => s.from)])];
  }

  /** The import's themes that the take-out keeps, because the streamer changed them since. */
  function themesKept(undo: V1Undo, after: Record<string, string> | undefined): Set<string> {
    const own = deps.ownThemes.list();
    return new Set(
      themesOf(undo).flatMap((t) => {
        const theme = own.find((o) => o.id === t.id);
        const was = theme ? after?.[`theme:${theme.id}`] : undefined;
        return theme && was !== undefined && was !== themeMark(theme) ? [theme.id] : [];
      }),
    );
  }

  // ---------------------------------------------------------------- videos and animations

  /** Animation ids for each command whose video was found, free now. Nothing is made yet. */
  function animationIds(videos: V1Videos): Map<string, string> {
    const given = new Set<string>();
    return new Map(videos.videos.map((v) => [v.name, freeId(`${v.name}-v1`, (id) => deps.library.has(id), given)] as const));
  }

  /**
   * Copies each video out of V1 and into the media library, then makes its animation. Each thing made
   * goes in `undo` as soon as it is made (`saved` writes the record).
   */
  async function makeAnimations(videos: V1Videos, ids: ReadonlyMap<string, string>, undo: V1Undo, saved: () => Promise<void>): Promise<void> {
    const dir = await mkdtemp(path.join(deps.tempDir, "showsteward-v1-"));
    try {
      const copied = await copyV1Videos(videos, dir);
      const names = new Set(deps.library.list().animations.map((a) => a.name.toLowerCase()));
      const drafts: { document: unknown; basedOn: null }[] = [];
      for (const info of V1_COMMAND_VIDEOS) {
        const file = copied.get(info.name);
        const id = ids.get(info.name);
        if (!file || !id) continue;
        const result = await deps.assets.import({ path: file, name: `${info.label} (V1)` });
        if (!result.added) throw new Error(`V1's video for !${info.name} couldn't be added to the media library: ${result.reason}`);
        if (!result.duplicate) {
          undo.assets.push(result.asset.id);
          await saved();
        }
        undo.videos.count++;
        undo.videos.bytes += result.asset.bytes;
        const width = 1920;
        const height = Math.min(1080, result.asset.width && result.asset.height ? Math.round((result.asset.height * width) / result.asset.width) : info.height);
        const durationMs = Math.max(1000, Math.min(60_000, result.asset.durationMs ?? Math.round(info.seconds * 1000)));
        let name = `${info.label} (V1)`;
        for (let n = 2; names.has(name.toLowerCase()); n++) name = `${info.label} (V1 ${n})`;
        names.add(name.toLowerCase());
        drafts.push({
          basedOn: null,
          document: {
            format: ANIMATION_FORMAT,
            version: ANIMATION_VERSION,
            id,
            name,
            group: "mine",
            footprint: "part",
            stage: { width: 1920, height: 1080 },
            durationMs,
            layers: [
              {
                type: "video",
                id: "v1-video",
                name: `V1's !${info.name}`,
                asset: result.asset.id,
                // Along the bottom, full width, as V1 played it.
                x: 960,
                y: 1080 - height / 2,
                width,
                height,
                fit: "contain",
                volume: 1,
                bus: "effects",
                duck: "lot",
              },
            ],
          },
        });
      }
      if (drafts.length > 0) {
        await deps.library.addAll(drafts);
        undo.animations.push(...drafts.map((d) => (d.document as { id: string }).id));
        await saved();
      }
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  // ---------------------------------------------------------------- the set and the theme

  /** A name for the set no set of the streamer's has yet. */
  function freeSetName(name: string): string {
    const taken = new Set(deps.sets.list().sets.map((s) => s.name.trim().toLowerCase()));
    if (!taken.has(name.trim().toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  function freeThemeName(name: string): string {
    const taken = new Set(deps.ownThemes.list().map((t) => t.name.trim().toLowerCase()));
    if (!taken.has(name.trim().toLowerCase())) return name;
    for (let n = 2; ; n++) if (!taken.has(`${name} ${n}`.toLowerCase())) return `${name} ${n}`;
  }

  async function makeSetAndTheme(setName: string, from: string, undo: V1Undo, saved: () => Promise<void>): Promise<void> {
    const set = await deps.sets.copyBuiltIn(from, deps.builtInSources(from), { name: setName });
    // Its animations, so that taking it out takes only these, and not one the streamer puts in it later (IMP5-1).
    undo.set = { id: set.id, name: set.name, from, members: [...new Set(Object.values(set.members).filter((m): m is string => typeof m === "string"))] };
    await saved();
    const look = (OVERLAY_THEME_IDS as readonly string[]).includes(from) ? (from as (typeof OVERLAY_THEME_IDS)[number]) : "marquee";
    const theme = await deps.ownThemes.create(set.name, { kind: "built-in", id: look }, { ownSet: set.id, freeName: true });
    undo.theme = { id: theme.id, name: theme.name };
    await saved();
  }

  // ---------------------------------------------------------------- places

  /** V1's pages go into Default's layouts, and are found there again, whichever group is in use (decision 77). */
  const layoutsNow = (): SavedOverlay => defaultGroupOf(deps.overlay.saved());

  /** Where V1's pages sat in OBS, read now. */
  async function readPlaces(): Promise<SettingsImportPlaces> {
    const state = layoutsNow();
    const id = deps
      .newId()
      .replace(/[^A-Za-z0-9_-]/g, "")
      .slice(0, 64);
    const blank = (problem: string | null, isConnected: boolean): SettingsImportPlaces => ({
      read: id || "places",
      connected: isConnected,
      problem,
      canvas: state.canvas,
      groups: [],
      without: [],
      sources: 0,
    });
    if (!connected() || !deps.v1Sources) {
      lastRead = null;
      return blank(null, false);
    }
    let read;
    try {
      read = await deps.v1Sources.read();
    } catch (err) {
      lastRead = null;
      return blank(err instanceof Error ? err.message.slice(0, 600) : "ShowSteward could not read OBS's scenes.", true);
    }
    const fx = state.canvas.width / read.canvas.width;
    const fy = state.canvas.height / read.canvas.height;
    const scenes: V1SceneBoxes[] = read.scenes.map((scene) => {
      const items = read.items.filter((i) => i.sceneUuid === scene.uuid);
      const boxes: V1Box[] = [];
      const notes: string[] = [];
      for (const item of items) {
        // One page in one place: the top one, when a scene shows a page twice.
        if (boxes.some((b) => b.page === item.page)) continue;
        boxes.push({ page: item.page, x: item.box.x * fx, y: item.box.y * fy, width: item.box.width * fx, height: item.box.height * fy });
        if (item.turned || item.cropped)
          notes.push(
            `V1's ${PAGE_WORDS[item.page]} was ${item.turned ? "turned or flipped" : "cropped"} in OBS. ShowSteward's ${WIDGET_WORDS[item.page]} sits in the same box, without that.`,
          );
        if (item.under.length > 0 && (item.page === "chat" || item.page === "music"))
          notes.push(
            `V1's ${PAGE_WORDS[item.page]} sat under "${item.under[0]}". The overlay goes on top of the scene, so ${WIDGET_WORDS[item.page]} will sit over it.`,
          );
      }
      if (boxes.length > 0 && !boxes.some((b) => b.page === "commands")) notes.push("No commands page here, so commands don't show in this scene, as in V1.");
      return { name: scene.name, uuid: scene.uuid, boxes, notes };
    });
    const groups = groupV1Scenes(scenes);
    const here = obsScenes();
    const remembered = new Set(deps.sceneMemory?.get() ?? []);
    const given: string[] = [];
    const views: V1PlaceGroupView[] = groups.map((g) => {
      const name = freeV1LayoutName(state, g.name, given);
      given.push(name);
      const sceneViews = g.scenes.map((s) => {
        const layout = sceneLayoutNow(state, s, here);
        return {
          name: s.name,
          uuid: s.uuid,
          layout: layout ? (state.layouts.find((l) => l.id === layout)?.name ?? null) : null,
          overlay: remembered.has(s.uuid),
        };
      });
      return {
        key: g.key,
        name,
        scenes: sceneViews.slice(0, 200),
        boxes: g.boxes.map((b) => ({ ...b, whole: wholeCanvas(b, state.canvas) })).slice(0, 40),
        notes: g.notes.slice(0, 10),
        moves: movesWords(sceneViews, state),
      };
    });
    const view: SettingsImportPlaces = {
      read: id || "places",
      connected: true,
      problem: null,
      canvas: state.canvas,
      groups: views.slice(0, 100),
      without: scenes
        .filter((s) => s.boxes.length === 0)
        .map((s) => s.name)
        .slice(0, 200),
      sources: read.items.length,
    };
    lastRead = { id: view.read, view, items: read.items };
    return view;
  }

  /** S-49: "Both show your layout Main now. They move to this one; Main keeps its other scenes." Null when none has a layout of its own. */
  function movesWords(scenes: readonly { uuid: string; layout: string | null }[], state: ReturnType<Overlay["saved"]>): string | null {
    const own = scenes.filter((s) => s.layout !== null);
    if (own.length === 0) return null;
    const names = [...new Set(own.map((s) => s.layout!))];
    const moving = new Set(scenes.map((s) => s.uuid));
    const leftEmpty = (layout: string): boolean => {
      const id = state.layouts.find((l) => l.name === layout)?.id;
      return !state.scenes.some((s) => s.layout === id && (s.uuid === null || !moving.has(s.uuid)));
    };
    if (names.length === 1) {
      const name = names[0]!;
      const after = leftEmpty(name) ? `, and ${name} is left with no scenes` : `; ${name} keeps its other scenes`;
      if (own.length === 1 && scenes.length === 1) return `Shows your layout ${name} now. It moves to this one${after}.`;
      const who =
        own.length === scenes.length ? (own.length === 2 ? "Both show" : `All ${own.length} show`) : `${plural(own.length, "scene shows", "scenes show")}`;
      return `${who} your layout ${name} now. ${own.length === 1 ? "It moves" : "They move"} to this one${after}.`;
    }
    return `These show your layouts ${andList(names)} now. They move to this one; your layouts keep their other scenes.`;
  }

  /** Makes the layouts for the ticked scenes of a read, and adds the overlay to those scenes. Returns why some could not be. */
  async function place(readId: string, sceneUuids: readonly string[], undo: V1Undo, saved: () => Promise<void>): Promise<string | null> {
    if (!lastRead || lastRead.id !== readId) throw new Error("Read OBS again: ShowSteward no longer has where V1's pages were.");
    const read = lastRead;
    const ticked = new Set(sceneUuids);
    const state = layoutsNow();
    const here = obsScenes();
    const given: string[] = [];
    const toMake = read.view.groups
      .map((g) => ({ g, scenes: g.scenes.filter((s) => ticked.has(s.uuid)) }))
      .filter((x) => x.scenes.length > 0)
      .map(({ g, scenes }) => {
        const name = freeV1LayoutName(state, g.name.replace(/ \(V1(?: \d+)?\)$/, ""), given);
        given.push(name);
        const id = `l-${deps
          .newId()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .slice(0, 12)}`;
        return { id, name, boxes: g.boxes, scenes: scenes.map((s) => ({ name: s.name, uuid: s.uuid })), moves: g.moves };
      });
    if (toMake.length === 0) {
      undo.places = "none";
      await saved();
      return null;
    }
    // The earliest "before" of each scene stands: a scene placed again shows the import's own layout now (IMP5-3).
    for (const l of toMake)
      for (const s of l.scenes)
        if (!undo.scenesBefore.some((b) => b.uuid === s.uuid)) undo.scenesBefore.push({ name: s.name, uuid: s.uuid, layout: sceneLayoutNow(state, s, here) });
    undo.layouts.push(...toMake.map((l) => ({ id: l.id, name: l.name, scenes: l.scenes.map((s) => s.name) })));
    undo.places = "placed";
    const moved = toMake.flatMap((l) => (l.moves ? [l.scenes.map((s) => s.name)] : []));
    if (moved.length > 0) {
      const from = [...new Set(undo.scenesBefore.filter((s) => s.layout !== null).map((s) => state.layouts.find((l) => l.id === s.layout)?.name ?? ""))].filter(
        Boolean,
      );
      undo.moved = `${andList(moved.flat())} moved from your ${from.length === 1 ? "layout" : "layouts"} ${andList(from)}`.slice(0, 400);
    }
    undo.sources = sourcesBy(read.items);
    await saved();
    const edit = (saved: SavedOverlay): SavedOverlay => inDefaultGroup(saved, (state) => placeV1Layouts(state, toMake, here));
    // Below, "the layout of a scene" is the one in the group in use. With another in use, only Default's sources are to be put in.
    const notInUse = deps.overlay.saved().group !== undefined && deps.layoutScenes?.perLayout() === true;
    const placed = notInUse ? await deps.layoutScenes!.editScenes(edit) : null;
    if (!placed) await deps.overlay.edit(edit);
    log.info("layouts made for V1's pages", { layouts: toMake.length, scenes: toMake.reduce((n, l) => n + l.scenes.length, 0) });
    if (placed) return placed.problem;
    if (!deps.obsSources) return null;
    const scenes = toMake.flatMap((l) => l.scenes);
    const result = await deps.obsSources.ensure({ scenes: scenes.map((s) => ({ sceneUuid: s.uuid })), addressOnly: true });
    if (result.error !== null) return result.error.slice(0, 2000);
    const sourceUuid = result.source?.uuid ?? null;
    for (const s of result.scenes) {
      if (s.outcome !== "added" || s.sceneItemId === null || s.sceneUuid === null || !sourceUuid) continue;
      undo.overlayAdded.push({ sceneName: s.sceneName, sceneUuid: s.sceneUuid, sceneItemId: s.sceneItemId, sourceUuid });
    }
    await saved();
    await deps.keeper?.checkNow();
    const problems = result.scenes.filter((s) => s.message !== null && s.outcome === "failed").map((s) => s.message!);
    return problems.length > 0 ? [...new Set(problems)].join(" ").slice(0, 2000) : null;
  }

  function sourcesBy(items: readonly V1SourceItem[]): V1Undo["sources"] {
    const by = new Map<string, V1Undo["sources"][number]>();
    for (const item of items) {
      const scene = by.get(item.sceneUuid) ?? { scene: item.sceneName, sceneUuid: item.sceneUuid, items: [] };
      scene.items.push({ name: item.sourceName, sceneItemId: item.sceneItemId });
      by.set(item.sceneUuid, scene);
    }
    return [...by.values()].slice(0, 200);
  }

  /** W-25 "Hide these in OBS": OBS is read again first, and only V1's sources are hidden. */
  async function hide(undo: V1Undo): Promise<{ hidden: number; problem: string | null }> {
    if (!deps.v1Sources || !connected()) return { hidden: 0, problem: "OBS isn't connected. Open OBS, then try again." };
    const read = await deps.v1Sources.read();
    undo.sources = sourcesBy(read.items);
    const showing = read.items.filter((i) => i.enabled);
    const done = await deps.v1Sources.setShown(showing, false);
    const known = new Set(undo.hidden.map(itemKey));
    // What is hidden now, read again: only those the streamer had showing, so "Take it all out" shows just them again.
    const now =
      done.changed === showing.length ? showing.map((i) => ({ ...i, enabled: false })) : ((await deps.v1Sources.read().catch(() => null))?.items ?? []);
    for (const i of now) {
      if (i.enabled || known.has(itemKey(i)) || !showing.some((s) => itemKey(s) === itemKey(i))) continue;
      undo.hidden.push({ sceneName: i.sceneName, sceneUuid: i.sceneUuid, sceneItemId: i.sceneItemId });
      known.add(itemKey(i));
    }
    return { hidden: done.changed, problem: done.problem };
  }

  // ---------------------------------------------------------------- the record

  /** Marks of what was made, as the import left it: one changed since is kept when it is taken out. */
  function marks(undo: V1Undo): Record<string, string> {
    const out: Record<string, string> = {};
    for (const id of undo.animations) if (deps.library.has(id)) out[`animation:${id}`] = mark(deps.library.get(id));
    const state = layoutsNow();
    for (const l of undo.layouts) {
      const print = layoutPrint(state, l.id);
      if (print) out[`layout:${l.id}`] = mark(print);
    }
    const own = deps.ownThemes.list();
    for (const t of themesOf(undo)) {
      const theme = own.find((o) => o.id === t.id);
      if (theme) out[`theme:${theme.id}`] = themeMark(theme);
    }
    for (const s of setsOf(undo)) for (const id of s.members ?? []) if (deps.library.has(id)) out[`setAnimation:${id}`] = mark(deps.library.get(id));
    if (undo.sharedBefore) out.shared = mark(deps.commands.settings());
    return out;
  }

  function view(undo: V1Undo): V1Record {
    const theme = undo.theme ? deps.ownThemes.list().find((t) => t.id === undo.theme!.id) : undefined;
    const set = undo.set ? deps.sets.find(undo.set.id) : undefined;
    const own = deps.ownThemes.list();
    const count = undo.sources.reduce((n, s) => n + s.items.length, 0);
    return {
      set: set && undo.set ? { id: set.id, name: set.name, from: undo.set.from } : null,
      theme: theme ? { id: theme.id, name: theme.name, inUse: deps.overlayTheme.get().theme === theme.id } : null,
      themeBefore: themeName(undo.themeBefore, own).slice(0, 80),
      videos: undo.videos,
      places: undo.places,
      layouts: undo.layouts.slice(0, 100).map((l) => ({ id: l.id, name: l.name.slice(0, 80), scenes: l.scenes.slice(0, 200) })),
      overlayAdded: undo.overlayAdded.map((o) => o.sceneName).slice(0, 200),
      moved: undo.moved,
      sources: undo.sources.map((s) => ({ scene: s.scene, names: s.items.map((i) => i.name).slice(0, 40) })).slice(0, 200),
      sourceCount: count,
      hidden:
        count > 0 && undo.sources.every((s) => s.items.every((i) => undo.hidden.some((h) => h.sceneUuid === s.sceneUuid && h.sceneItemId === i.sceneItemId))),
    };
  }

  // ---------------------------------------------------------------- taking it out

  /**
   * Before the rules go back: the look and the alerts' set go back first, so the alerts are as the import left them.
   * A theme of the import's that the streamer changed since stays, and stays in use (IMP5-1). The alerts go back to
   * the set they used before, or, when that has gone, to the built-in set the import's was copied from (IMP5-7); a
   * set that can't be used is logged and the take-out goes on.
   */
  async function beforeTakeOut(undo: V1Undo, after?: Record<string, string>): Promise<void> {
    const themes = themesOf(undo);
    const keeping = themesKept(undo, after);
    const inUse = deps.overlayTheme.get().theme;
    if (themes.some((t) => t.id === inUse) && !keeping.has(inUse)) {
      const before = undo.themeBefore;
      const going = themes.some((t) => t.id === before && !keeping.has(t.id));
      const back = !going && ((OVERLAY_THEME_IDS as readonly string[]).includes(before) || deps.ownThemes.list().some((t) => t.id === before));
      await deps.overlayTheme.use(back ? before : "marquee");
    }
    if (!setsOf(undo).some((s) => s.id === deps.alerts.list().set)) return;
    for (const to of alertsBackTo(undo)) {
      try {
        await deps.alerts.useSet(to);
        return;
      } catch (err) {
        log.warn("the alerts could not go back to a set; trying the next", { set: to, error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  /**
   * After the rules: the set, theme, animations, videos and layouts go, and OBS is put back. One
   * changed since, or still used by something of the streamer's, stays and is named in `out.kept`
   * with why. `out.going`: the rules the take-out removes; `out.added`: the rules the import made.
   * `out.dryRun`: nothing changes, and the answer says what would go (S-30-v1-out, before the yes).
   * What OBS still has to do (closed, or it refused some) comes back as `obs`, to wait for it. `obsLater`: the layouts'
   * own sources wait for OBS too, kept by the scene layouts (a source for each layout, decision 61).
   */
  async function takeOut(
    undo: V1Undo,
    after: Record<string, string> | undefined,
    out: { kept: KeptItem[]; going: ReadonlySet<string>; added: ReadonlySet<string>; dryRun?: boolean; ruleNow?: (rule: Rule) => Rule },
  ): Promise<{ removed: number; goes: V1Goes; obs: ObsWaiting | null; obsProblem: string | null; obsLater: boolean }> {
    const dry = out.dryRun === true;
    const kept = out.kept;
    let removed = 0;
    let obsLater = false;
    const goes: V1Goes = { theme: false, set: false, animations: 0, videos: 0, bytes: 0, layouts: [] };
    const changed = (key: string, now: string | null): boolean => now !== null && after?.[key] !== undefined && after[key] !== now;
    const keeping = themesKept(undo, after);
    for (const t of themesOf(undo)) {
      const theme = deps.ownThemes.list().find((o) => o.id === t.id);
      if (!theme) continue;
      if (keeping.has(theme.id))
        kept.push({ name: `the theme ${theme.name}`, why: "you changed it since it came in. Delete it in Look › Themes if you don't want it." });
      else {
        if (!dry) await deps.ownThemes.remove(theme.id, null);
        if (t.id === undo.theme?.id) goes.theme = true;
        removed++;
      }
    }
    // What stays: the streamer's own rules, and the import's own that are kept because they changed since.
    // In a dry run, each rule as the take-out will have it by then (the alerts back on their set).
    const staying = deps.rules
      .list()
      .filter((r) => !out.going.has(r.id))
      .map((r) => (out.ruleNow ? out.ruleNow(r) : r));
    const plays = (r: Rule, id: string): boolean => JSON.stringify(r.actions).includes(`"${id}"`);
    /** The profiles not in use that play it, as the media library names them: such an animation can't be deleted. */
    const inProfiles = (id: string): string[] => (deps.library.profilesUsing?.(id) ?? []).map((p) => `${p} (profile not in use)`);
    // The sets: only the animations the import made that are unchanged and unused go; one the streamer put in a set,
    // or changed, stays, and so does the set with it (IMP5-1).
    for (const s of setsOf(undo)) {
      const set = deps.sets.find(s.id);
      const made = madeIn(s);
      const ids = [...new Set([...made, ...(set ? Object.values(set.members).filter((m): m is string => typeof m === "string") : [])])];
      const yours: string[] = [];
      let staysHere = 0;
      for (const id of ids) {
        if (!deps.library.has(id)) continue;
        const name = deps.library.list().animations.find((a) => a.id === id)?.name ?? id;
        if (!made.has(id)) {
          yours.push(name);
          continue;
        }
        if (memberChanged(s, id, after)) {
          kept.push({ name, why: "you changed it in Animation Studio since it came in. Delete it there if you don't want it." });
          staysHere++;
          continue;
        }
        const users = [...staying.filter((r) => plays(r, id)).map((r) => r.name), ...inProfiles(id)];
        if (users.length > 0) {
          kept.push({
            name,
            why: usedBy(users, "so it stays. Delete it in Animation Studio if you don't want it."),
          });
          staysHere++;
          continue;
        }
        if (!dry) await deps.sets.removeAnimation(id);
        removed++;
      }
      if (!set) continue;
      if (yours.length === 0 && staysHere === 0) {
        if (!dry) await deps.sets.remove(set.id, false);
        if (s.id === undo.set?.id) goes.set = true;
        removed++;
      } else
        kept.push({
          name: `the alert set ${set.name}`,
          why:
            yours.length > 0
              ? `you put ${yours.length === 1 ? "an animation" : "animations"} of your own in it (${andList(yours.slice(0, 3))}${yours.length > 3 ? " and more" : ""}), so it stays with ${yours.length === 1 ? "it" : "them"}. Delete it in Animation Studio, under Your sets, if you don't want it.`.slice(
                  0,
                  300,
                )
              : "some of its animations stay, so it stays with them. Delete it in Animation Studio, under Your sets, if you don't want it.",
        });
    }
    const animationsGoing = new Set<string>();
    for (const id of undo.animations) {
      if (!deps.library.has(id)) continue;
      const name = deps.library.list().animations.find((a) => a.id === id)?.name ?? id;
      if (changed(`animation:${id}`, mark(deps.library.get(id)))) {
        kept.push({ name, why: "you changed it in Animation Studio since it came in. Delete it there if you don't want it." });
        continue;
      }
      const users = staying.filter((r: Rule) => JSON.stringify(r.actions).includes(`"${id}"`));
      // One the import's own kept command plays stays with that command, which is named already.
      const others = [...users.filter((r) => !out.added.has(r.id)).map((r) => r.name), ...inProfiles(id)];
      if (others.length > 0)
        kept.push({
          name,
          why: usedBy(others, "so it stays. Delete it in Animation Studio if you don't want it."),
        });
      if (users.length > 0 || others.length > 0) continue;
      if (!dry) await deps.sets.removeAnimation(id);
      animationsGoing.add(id);
      goes.animations++;
      removed++;
    }
    for (const id of undo.assets) {
      const asset = await deps.assets.get(id).catch(() => null);
      if (!asset) continue;
      // What still uses it once the take-out is done. Its own animations, kept above, say why already.
      const users = deps.assets.usage(id).filter((u) => !(u.where === "animation" && animationsGoing.has(u.id)) && !out.going.has(u.id));
      const others = users.filter((u) => !(u.where === "animation" && undo.animations.includes(u.id)));
      if (others.length > 0)
        kept.push({
          name: asset.name,
          why: usedBy(
            others.map((u) => u.name),
            "so it stays in your media library.",
          ),
        });
      if (users.length > 0) continue;
      if (!dry) {
        const result = await deps.assets.remove(id).catch(() => null);
        if (!result?.removed) {
          if (result) kept.push({ name: asset.name, why: lowerFirst(result.reason) });
          continue;
        }
      }
      goes.videos++;
      goes.bytes += asset.bytes;
      removed++;
    }
    if (undo.layouts.length > 0) {
      const state = layoutsNow();
      const keep = new Set<string>();
      for (const l of undo.layouts) {
        const print = layoutPrint(state, l.id);
        if (print && changed(`layout:${l.id}`, mark(print))) {
          keep.add(l.id);
          kept.push({ name: `the layout ${l.name}`, why: "you changed it since it came in. Delete it in Look › Layouts if you don't want it." });
        } else goes.layouts.push(l.id);
      }
      const before = undo.scenesBefore.map((s) => ({ scene: { name: s.name, uuid: s.uuid }, layout: s.layout }));
      const made = undo.layouts.map((l) => l.id);
      const unplace = (saved: SavedOverlay): SavedOverlay => inDefaultGroup(saved, (state) => unplaceV1Layouts(state, made, before, keep));
      if (!dry && deps.layoutScenes) {
        const { problem, later } = await deps.layoutScenes.editScenes(unplace);
        if (problem) log.warn("the import's layouts did not all come out of OBS", { problem });
        obsLater = later;
      } else if (!dry) await deps.overlay.edit(unplace);
      removed += undo.layouts.length - keep.size;
    }
    if (undo.sharedBefore) {
      if (changed("shared", mark(deps.commands.settings())))
        kept.push({ name: "the waits between commands", why: "you changed them since they came in, so they stay as you have them." });
      else if (!dry) await deps.commands.saveSettings(undo.sharedBefore);
    }
    // OBS: now, or when it next connects; what OBS refuses waits too, and the take-out says so (IMP5-5).
    let obs: ObsWaiting | null = null;
    let obsProblem: string | null = null;
    if (!dry && (undo.overlayAdded.length > 0 || undo.hidden.length > 0)) {
      const work: ObsWaiting = { overlayAdded: [...undo.overlayAdded], hidden: [...undo.hidden] };
      if (connected()) ({ left: obs, problem: obsProblem } = await putBackObs(work));
      else obs = work;
    }
    return { removed, goes, obs, obsProblem, obsLater };
  }

  /**
   * The overlay out of the scenes the import added it to, and V1's sources shown again. `left`: what OBS refused,
   * to be tried again when it next connects; null when all is done.
   */
  async function putBackObs(work: ObsWaiting): Promise<{ problem: string | null; left: ObsWaiting | null }> {
    const problems: string[] = [];
    const out: string[] = [];
    const overlayLeft: ObsWaiting["overlayAdded"] = [];
    for (const item of work.overlayAdded) {
      try {
        if (await deps.v1Sources?.removeItem(item)) out.push(item.sceneUuid);
      } catch (err) {
        problems.push(err instanceof Error ? err.message : String(err));
        overlayLeft.push(item);
      }
    }
    if (out.length > 0 && deps.sceneMemory) {
      const gone = new Set(out);
      deps.sceneMemory.set(deps.sceneMemory.get().filter((uuid) => !gone.has(uuid)));
    }
    const shown = deps.v1Sources ? await deps.v1Sources.setShown(work.hidden, true) : null;
    if (shown?.problem) problems.push(shown.problem);
    // Showing one again that is shown already does nothing, so all of them are tried again.
    const hiddenLeft = shown?.problem ? [...work.hidden] : [];
    await deps.keeper?.checkNow();
    log.info("OBS put back as it was before V1 came across", {
      overlayOut: out.length,
      shown: shown?.changed ?? 0,
      left: overlayLeft.length + hiddenLeft.length,
    });
    return {
      problem: problems.length > 0 ? [...new Set(problems)].join(" ").slice(0, 600) : null,
      left: overlayLeft.length > 0 || hiddenLeft.length > 0 ? { overlayAdded: overlayLeft, hidden: hiddenLeft } : null,
    };
  }

  /** S-30-v1-out's lines: what goes (a dry run's `goes`), and what is put back. */
  function takeOutLines(undo: V1Undo, commands: string[], timed: string[], goes: V1Goes): SettingsImportUndoPreview["lines"] {
    const lines: SettingsImportUndoPreview["lines"] = [];
    const own = deps.ownThemes.list();
    if (commands.length > 0) lines.push({ title: plural(commands.length, "command", "commands"), detail: commands.join(", ").slice(0, 800) });
    if (goes.animations > 0 || goes.videos > 0)
      lines.push({
        title:
          goes.videos === 0
            ? plural(goes.animations, "animation", "animations")
            : goes.animations === 0
              ? plural(goes.videos, "video", "videos")
              : `${plural(goes.animations, "animation", "animations")} and ${goes.videos === 1 ? "video" : "videos"}`,
        detail: `The one for each command above, made from V1's videos${goes.bytes > 0 ? ` (${megabytes(goes.bytes)})` : ""}`,
      });
    if (timed.length > 0) lines.push({ title: plural(timed.length, "timed message", "timed messages"), detail: andList(timed).slice(0, 800) });
    if (undo.set) {
      const to = alertsBackTo(undo)[0] ?? null;
      const name = to === null ? null : (ALERT_SETS.find((a) => a.id === to)?.name ?? deps.sets.find(to)?.name ?? themeName(to, []));
      const detail =
        name === null
          ? "Your alerts go back to the animations they had before"
          : to === undo.alertSetBefore
            ? `Your alerts go back to ${name}, the set they used before`
            : `Your alerts go to ${name}: the set they used before isn't there any more`;
      lines.push(goes.set ? { title: `Alert set: ${undo.set.name}`, detail } : { title: "Alerts", detail });
    }
    if (undo.theme && goes.theme) lines.push({ title: `Theme: ${undo.theme.name}`, detail: `Your look goes back to ${themeName(undo.themeBefore, own)}` });
    const layouts = undo.layouts.filter((l) => goes.layouts.includes(l.id));
    if (layouts.length > 0) {
      const state = layoutsNow();
      const moving = new Set(layouts.flatMap((l) => l.scenes));
      const backTo = new Map<string, string[]>();
      for (const s of undo.scenesBefore) {
        if (s.layout === null || !moving.has(s.name)) continue;
        const name = state.layouts.find((l) => l.id === s.layout)?.name;
        if (name) backTo.set(name, [...(backTo.get(name) ?? []), s.name]);
      }
      const back = [...backTo].map(([layout, scenes]) => `${andList(scenes)} ${scenes.length === 1 ? "goes" : "go"} back to ${layout}`);
      lines.push({
        title: plural(layouts.length, "layout", "layouts"),
        detail: `${andList(layouts.map((l) => l.name))}${back.length > 0 ? `. ${back.join("; ")}` : ""}`.slice(0, 800),
      });
    }
    const obs: string[] = [];
    if (undo.overlayAdded.length > 0)
      obs.push(`The overlay comes out of ${andList([...new Set(undo.overlayAdded.map((o) => o.sceneName))])}, where the import added it`);
    if (undo.hidden.length > 0)
      obs.push(`The ${plural(undo.hidden.length, "V1 source", "V1 sources")} it hid ${undo.hidden.length === 1 ? "is" : "are"} shown again`);
    if (obs.length > 0)
      lines.push({
        title: "In OBS",
        detail: connected() ? obs.join(". ") : `When OBS next connects, ${obs.map((o) => o.charAt(0).toLowerCase() + o.slice(1)).join(", and ")}`.slice(0, 800),
      });
    return lines;
  }

  return {
    animationIds,
    makeAnimations,
    freeSetName,
    freeThemeName,
    makeSetAndTheme,
    readPlaces,
    place,
    hide,
    marks,
    view,
    beforeTakeOut,
    takeOut,
    putBackObs,
    takeOutLines,
    connected,
    /** Taking these layouts out now leaves their own sources in OBS to come out when it next connects (as takeOut's `obsLater`). */
    layoutsWaitForObs: (goes: V1Goes): boolean => !connected() && goes.layouts.length > 0 && (deps.layoutScenes?.perLayout() ?? false),
    alertsBackTo,
    setsOf,
    themesOf,
  };
}

export type V1Import = ReturnType<typeof createV1Import>;

/** Which list of the record a scene item belongs to, for tests. */
export const itemKey = (i: SceneItemRecord): string => `${i.sceneUuid}:${i.sceneItemId}`;
