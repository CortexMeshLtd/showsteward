/**
 * The overlay's layouts and OBS's scenes (decision records 47 and 61; S-O02's tabs, S-O19 to S-O22,
 * S-O27, S-O28, X-20): the `overlayLayouts.*` methods, the `overlayLayouts.state` topic, and what keeps
 * the two in step.
 *
 * Decision 61: each layout has its own browser source in OBS (layout-sources.ts), and a scene shows the
 * layout whose source it holds, or no overlay.
 * - Giving scenes a layout puts its source in them, in place of another layout's or on top, and taking a
 *   scene off a layout gives it the default layout's (none, when it was the default's). With OBS closed the
 *   scenes wait in `overlay-scenes` (`pending`) until OBS connects.
 * - What OBS holds counts: a layout's source the streamer added by hand makes that the scene's layout; one
 *   taken out in OBS is remembered (`takenOut`) for X-20's "Put it back" or "Leave it out".
 * - Renaming a layout renames its source; deleting one swaps its scenes to the default layout's source and
 *   deletes its own (with OBS closed: when it next connects; meanwhile its address shows the default layout).
 * - When the overlay is replaced whole (another profile, S-02; a restore; a set-up file), OBS still holds the sources
 *   of the one before: every scene is brought to its layout's source first (`behind`, bringAll), now or when OBS next
 *   connects or opens another scene collection. Until then nothing in OBS counts as the streamer's choice.
 * - The scene on air decides where alerts play (Overlay.setOnAir): its own layout, if its source is there.
 *
 * Layout groups (decision 77): only the group in use is on stream, but OBS holds every group's sources all the time, with
 * their pages loaded, so picking a game waits for nothing to load. Those of the others are hidden, so OBS doesn't draw them
 * (the eyes, below): what comes is shown before the pages change, and what goes is hidden once it has faded. A scene holds
 * the source of the layout each group gives it, once for each number (numbers.ts gives layouts on the same scenes the same
 * one); those of the groups not in use have an empty page. What
 * OBS holds counts for the group in use only. An edit in one group never takes another's source out of a scene.
 *
 * Until the one-time swap (S-O22) a streamer from before keeps the one "ShowSteward Overlay" source
 * (`perLayout` false): a scene with no layout of its own shows the default, the old single source is added
 * to scenes given a layout (ObsSources.ensure), and views from before layouts become layouts (old-views.ts).
 * An overlay with no old source left in OBS needs no swap and moves on by itself.
 *
 * `sources` is what the rest of Core uses for "ShowSteward's source in OBS" (the source keeper, the health
 * check, the wizard, the pre-show check): the old source before the swap, every layout's source after it.
 *
 * A change to the layouts is saved whatever OBS says: `problem` tells the streamer what it would not do.
 */
import {
  createPlaces,
  DEFAULT_LAYOUT_GROUP,
  groupLayoutName,
  layoutSourceName,
  SHARED_OVERLAY_SOURCE,
  type AppMethodHandlers,
  type ObsSourceCheck,
  type OverlayLayoutObs,
  type OverlayLayoutsState,
  type OverlayScenesResult,
  type OverlaySwap,
  type OverlaySwapResult,
  type OverlaySwapRow,
  type Places,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { Obs, ObsData, SceneTarget } from "../obs/index.js";
import {
  holdingsOf,
  layoutsIn,
  oldAddress,
  notConnectedWords,
  overlayAddressOf,
  type EnsureOptions,
  type EnsureResult,
  type LayoutSources,
  type ObsOverlayRead,
  type ObsSources,
  type ObsSourcesPlan,
  type OverlayInput,
  type OverlayOnAir,
  type SceneHolding,
  type SceneResult,
  type SourceKeeper,
  type SourceLayout,
  type ViewSources,
} from "../obs-sources/index.js";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { overlayLayoutArea, type OverlaySettings } from "./area.js";
import { OverlayError } from "./errors.js";
import { allGroups, everyLayout, groupIdOf, groupInUse, groupOfLayout, groupRef, inGroup, swapTo } from "./groups.js";
import { windowChange } from "./layout-ipc.js";
import {
  addLayoutScenes,
  copyWidget,
  countedWidgets,
  createLayout,
  duplicateLayout,
  followScenes,
  hasStage,
  inStepWith,
  layoutForScene,
  layoutOf,
  playerLayoutOf,
  removeLayout,
  renameLayout,
  restoreLayout,
  sceneRows,
  setDefaultLayout,
  setLayoutScenes,
  withWidgets,
  type ObsSceneRef,
  type SceneRef,
} from "./layouts.js";
import { numberOf } from "./numbers.js";
import { foldOldViews } from "./old-views.js";
import type { Overlay } from "./overlay.js";
import { overlayScenesArea } from "./scenes-area.js";
import { overlayViewsArea, viewLabelOf } from "./views-area.js";

type SceneLayoutsMethod = Extract<keyof AppMethodHandlers, `overlayLayouts.${string}`>;

export interface SceneLayoutsDeps {
  /** Open, with the overlay's areas registered. */
  settings: Settings;
  overlay: Pick<Overlay, "saved" | "showing" | "drawn" | "hidden" | "turnWhole" | "edit" | "hold" | "setScene" | "setOnAir" | "setRetired" | "subscribe">;
  /** Null when OBS is switched off for this Core (tests): every scene shows the default layout. */
  obs: Pick<Obs, "state" | "subscribe" | "onEvent"> | null;
  /** The old single source (before the swap). */
  sources: ObsSources | null;
  /** A source for each layout (decision 61). */
  layoutSources: LayoutSources | null;
  keeper: Pick<SourceKeeper, "state" | "checkNow"> | null;
  views: Pick<ViewSources, "read" | "remove"> | null;
  /** The old single address, or null while the overlay server is not running. */
  pageUrl: () => string | null;
  /** A layout's own address, or null while the overlay server is not running. */
  layoutUrl: (number: number) => string | null;
  /** OBS itself has loaded this layout's page, and it is listening. */
  answering: (number: number) => boolean;
  /** Called with every change of `overlayLayouts.state`. */
  publish: (state: OverlayLayoutsState) => void;
  /** Called whenever what this knows may have changed, for the state of every group (game-layouts.ts). */
  looked?: () => void;
  newId: () => string;
  logger: Logger;
  clock?: () => number;
  schedule?: Schedule;
  /** How long a burst of scene changes is waited out before OBS is read. Default 500 ms. */
  settleMs?: number;
}

export interface SceneLayouts {
  start(): void;
  stop(): void;
  /** The layouts of the group in use, or of another (null: Default). */
  state(group?: string | null): OverlayLayoutsState;
  /** The scenes OBS has, or had when it was last seen. */
  scenes(): ObsSceneRef[];
  /** Scenes with more than three layout sources, as OBS was last read: each is a page OBS keeps loaded (decision 77). */
  crowded(): { scene: string; sources: number }[];
  /**
   * Which pages show a layout has changed, or is about to (Overlay.hold): their sources are shown in OBS, where ShowSteward hid
   * them, and those of the pages that are empty now are hidden a moment later. Done once they are shown, or OBS takes too long.
   */
  redrawn(): Promise<void>;
  /** Another layout group is in use: the layout on air is that group's now. */
  swapped(): void;
  /** The source keeper has checked OBS again: which scenes have the overlay may have changed. */
  checked(check: ObsSourceCheck): void;
  /** Publishes the state when it differs from the last one sent (the overlay server started, say). */
  refresh(): void;
  /** One of the overlay's pages has come or gone: which layouts' sources answer may be another now. */
  pagesChanged(): void;
  /** Each layout has its own source (decision 61). */
  perLayout(): boolean;
  /** ShowSteward's source in OBS, as the rest of Core sees it: the old one before the swap, every layout's after it. Null without OBS. */
  readonly sources: ObsSources | null;
  /**
   * A change of layouts, scenes and groups made elsewhere (the V1 import's take-out, S-O81), with OBS brought in step: each scene
   * whose layout changed gets its layout's source, or none, and the sources of layouts that are gone are deleted.
   * With OBS closed, both are done when it connects. `problem`: why OBS said no; `later`: some of it waits for OBS to connect.
   */
  editScenes(edit: (saved: OverlaySettings) => OverlaySettings): Promise<{ problem: string | null; later: boolean }>;
  readonly handlers: Pick<AppMethodHandlers, SceneLayoutsMethod>;
}

const named = ({ name, uuid }: SceneRef): SceneRef => ({ name, uuid });
const targetOf = (s: SceneRef): SceneTarget => (s.uuid !== null ? { sceneUuid: s.uuid } : { sceneName: s.name });
/** How long the scene on air is held while OBS's connection is lost, so a short drop moves nothing (LAY5-5). */
export const ON_AIR_GRACE_MS = 20_000;
/** How soon scenes OBS refused are tried again while it is connected (LAY5-6). */
export const PUT_RETRY_MS = 30_000;

/** The most a game being picked waits for OBS to show its sources. */
const WAKE_MS = 1_000;
/** How long after a page goes empty its source is hidden: the player fades it out first (LAYOUT_FADE_MS). */
export const REST_MS = 1_000;

/** How long a read of OBS may serve the other checks that follow the same event. */
const RECENT_MS = 5_000;
/** How old a read may be for a plain scene switch to go by it, in case OBS said nothing of a change. */
export const SWITCH_TRUSTS_MS = 10 * 60_000;

/**
 * OBS events after which its scenes or ShowSteward's sources may not be as last read (obs-websocket v5). A browser
 * source's address changed by hand is InputSettingsChanged (5.4.0 or later), looked at by itself: other sources' settings change all the time.
 */
const CHANGES_OBS: ReadonlySet<string> = new Set([
  "CurrentSceneCollectionChanged",
  "SceneCreated",
  "SceneRemoved",
  "SceneNameChanged",
  "SceneItemCreated",
  "SceneItemRemoved",
  "SceneItemListReindexed",
  "SceneItemEnableStateChanged",
  "InputCreated",
  "InputRemoved",
  "InputNameChanged",
]);

const joined = (problems: readonly string[]): string | null => (problems.length > 0 ? [...new Set(problems)].join(" ").slice(0, 2000) : null);

interface Read {
  readonly r: ObsOverlayRead;
  /** With what ShowSteward hid itself as if it were shown: only what the streamer hid is hidden. */
  readonly held: Map<string, SceneHolding>;
}

/** A scene to bring in step with the layouts, and the numbers that stay in it if they are there. */
interface Moved {
  readonly scene: ObsSceneRef;
  readonly keep: readonly number[];
}
type Added = Pick<OverlayScenesResult, "added" | "later" | "problem">;

/** More layout sources in one scene than this is said (decision 77's "Pages loaded in OBS"). */
const MANY_SOURCES = 3;

export function createSceneLayouts(deps: SceneLayoutsDeps): SceneLayouts {
  const { overlay, settings, obs } = deps;
  const ls = deps.layoutSources;
  const log = deps.logger.child("overlay-layouts");
  const schedule = deps.schedule ?? systemSchedule;
  const clock = deps.clock ?? Date.now;
  const settleMs = deps.settleMs ?? 500;
  const stops: (() => void)[] = [];
  let running = false;
  let sent = "";
  let cancelTimer: (() => void) | null = null;
  /** The scenes OBS had when it was last read for old views and waiting work. */
  let readScenes = "";
  /** OBS as last read for the layouts' sources; null while OBS is closed or not read yet. */
  let last: Read | null = null;
  /** Counts the events that may have changed what OBS holds; `lastAt` is the count `last` was read at, and `lastTime` when. */
  let changes = 0;
  let lastAt = -1;
  let lastTime = 0;
  /** S-O22's table, as OBS was last read. */
  let swapRows: OverlaySwapRow[] = [];
  let swapViews = 0;
  /** What Overlay.setOnAir was last told; kept through a short loss of OBS's connection. */
  let told: { layout: string | null; scene: string } | null = null;
  /** Running while OBS's connection is lost and what was on air is still held. */
  let cancelGrace: (() => void) | null = null;
  let cancelRetry: (() => void) | null = null;
  /** OBS said it is closing (ExitStarted): it shows nothing now, so what was on air is let go at once, not held. */
  let closing = false;

  const open = (): boolean => obs?.state().status === "connected";
  const obsScenes = (): ObsSceneRef[] => (open() ? (obs?.state().scenes ?? []).map(({ name, uuid }) => ({ name, uuid })) : []);
  const seen = () => settings.get(overlayScenesArea);
  const perLayout = (): boolean => overlay.saved().perLayout;
  const newLayoutId = (): string =>
    `l-${deps
      .newId()
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 12)}`;
  const oneAtATime = (() => {
    let queue: Promise<unknown> = Promise.resolve();
    return <T>(run: () => Promise<T>): Promise<T> => {
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    };
  })();
  /** How many changes are saved here and not yet in OBS, and whether what OBS holds was passed over meanwhile (adopt). */
  let changing = 0;
  let passedOver = false;
  const editSeen = (change: (s: ReturnType<typeof seen>) => ReturnType<typeof seen>): Promise<void> => settings.update(overlayScenesArea, change);
  /** Saves a change, then does it in OBS in its turn. What OBS holds in between is from before it, and is passed over (adopt). */
  async function savedThenInObs<T>(save: () => Promise<void>, inObs: () => Promise<T>): Promise<T> {
    changing += 1;
    try {
      await save();
    } catch (err) {
      changing -= 1;
      // Nothing of this one goes to OBS, so what was passed over meanwhile is taken in now.
      if (passedOver && changing === 0) {
        passedOver = false;
        void oneAtATime(adopt).catch((e: unknown) => log.warn("what OBS holds could not be taken in", { error: String(e) }));
      }
      throw err;
    }
    return oneAtATime(async () => {
      changing -= 1;
      try {
        return await inObs();
      } finally {
        if (passedOver && changing === 0) {
          passedOver = false;
          await adopt();
        }
      }
    });
  }

  // ------------------------------------------------------------ layouts and their numbers

  /** Every source there is to be, one for each number: named after Default's layout with that number, else after the first group's that has it. */
  function allSourceLayouts(saved = overlay.saved()): SourceLayout[] {
    const all = new Map<number, SourceLayout>();
    for (const group of allGroups(saved))
      for (const l of group.layouts) {
        const number = numberOf(l);
        if (!all.has(number)) all.set(number, { number, name: group.id === DEFAULT_LAYOUT_GROUP ? l.name : groupLayoutName(group.name, l.name) });
      }
    return [...all.values()];
  }
  const sourceLayout = (saved: OverlaySettings, id: string | null): SourceLayout | null => {
    const l = id === null ? undefined : everyLayout(saved).find((x) => x.id === id);
    return l ? (allSourceLayouts(saved).find((s) => s.number === numberOf(l)) ?? null) : null;
  };
  /** Two layouts drawn by one source: the same one, or two with the same number. */
  const sameSource = (saved: OverlaySettings, a: string, b: string | null): boolean => {
    const source = sourceLayout(saved, a);
    return source !== null && source.number === sourceLayout(saved, b)?.number;
  };
  /** The layout in use with this number. */
  const idOfNumber = (saved: OverlaySettings, n: number): string | null => saved.layouts.find((l) => numberOf(l) === n)?.id ?? null;
  /** The layout a scene was given; null: none of its own. */
  const givenOf = (scene: SceneRef, saved = overlay.saved()): string | null =>
    sceneRows(saved, scenesNow()).find((row) => (scene.uuid !== null ? row.uuid === scene.uuid : row.name === scene.name))?.given?.layout ?? null;
  /** The numbers that count for the group in use: its own, and any ShowSteward doesn't know. One only another group has is there for that group. */
  function counting(saved: OverlaySettings): (item: { readonly input: OverlayInput }) => boolean {
    const own = new Set(saved.layouts.map(numberOf));
    const known = new Set(everyLayout(saved).map(numberOf));
    return ({ input: { address } }) => address.kind === "layout" && (own.has(address.number) || !known.has(address.number));
  }
  /** What each group gives each scene, by the group's id and the scene's UUID; null for none. */
  const givens = (saved: OverlaySettings): Map<string, Map<string, string | null>> => {
    const scenes = scenesNow();
    return new Map(
      allGroups(saved).map((g) => [
        g.id,
        new Map(
          sceneRows(swapTo(saved, g.id), scenes).flatMap((row) => (row.inObs && row.uuid !== null ? [[row.uuid, row.given?.layout ?? null] as const] : [])),
        ),
      ]),
    );
  };
  /**
   * The sources a scene is to hold: its layout's in the group in use, then each other group's with a number of its own.
   * One the streamer took out in OBS (X-20) isn't among them until it is there again or asked for.
   */
  function wantsOf(saved: OverlaySettings): (uuid: string) => SourceLayout[] {
    const sources = new Map(allSourceLayouts(saved).map((l) => [l.number, l]));
    const numbers = new Map(everyLayout(saved).map((l) => [l.id, numberOf(l)]));
    const given = givens(saved);
    const inUse = groupInUse(saved);
    const order = [inUse, ...[...given.keys()].filter((id) => id !== inUse)];
    const { takenOut } = seen();
    return (uuid) => {
      const holds = layoutsIn(last?.held.get(uuid));
      const out = new Set(takenOut.flatMap((t) => (t.uuid === uuid ? (numbers.get(t.layout) ?? []) : [])));
      const wanted = new Set(order.flatMap((id) => numbers.get(given.get(id)?.get(uuid) ?? "") ?? []));
      return [...wanted].filter((n) => !out.has(n) || holds.includes(n)).flatMap((n) => sources.get(n) ?? []);
    };
  }
  /**
   * What stays in a scene that changed in these groups: the sources of the layouts of every other group, whether
   * ShowSteward put them there or the streamer did. The group in use goes before the others.
   */
  function keptIn(saved: OverlaySettings, changedIn: (group: string) => boolean): number[] {
    const changed = new Set(allGroups(saved).flatMap((g) => (changedIn(g.id) ? g.layouts.map(numberOf) : [])));
    const others = allGroups(saved).flatMap((g) => (changedIn(g.id) ? [] : g.layouts.map(numberOf)));
    const staying = others.filter((n) => !changed.has(n));
    return changedIn(groupInUse(saved)) ? staying : [...saved.layouts.map(numberOf), ...staying];
  }
  /** For scenes whose layout in the group in use may have changed: the other groups' sources stay. */
  const keptByOthers = (saved: OverlaySettings): number[] => keptIn(saved, (id) => id === groupInUse(saved));
  /** The known layouts whose sources a scene holds itself, its own first. */
  function holdsOf(saved: OverlaySettings, uuid: string | null, given: string | null): string[] {
    if (uuid === null || !last) return [];
    const ids = layoutsIn(last.held.get(uuid)).flatMap((n) => idOfNumber(saved, n) ?? []);
    return given !== null && ids.includes(given) ? [given, ...ids.filter((id) => id !== given)] : ids;
  }
  /** The layout a scene shows through a scene nested in it, when it holds none itself. */
  function throughOf(saved: OverlaySettings, uuid: string | null): { layout: string; via: string } | null {
    if (uuid === null || !last) return null;
    const h = last.held.get(uuid);
    if (!h || h.direct.some(counting(saved))) return null;
    for (const n of h.nested) {
      if (n.input.address.kind !== "layout") continue;
      const id = idOfNumber(saved, n.input.address.number);
      if (id) return { layout: id, via: n.via };
    }
    return null;
  }

  // ------------------------------------------------------------ the eyes in OBS of sources that show nothing

  type Asleep = ReturnType<typeof seen>["asleep"][number];
  const sameEye = (a: Asleep, b: Asleep): boolean => a.parent === b.parent && a.item === b.item;
  let cancelRest: (() => void) | null = null;
  /** One at a time, and not behind the rest of the work with OBS: a game being picked waits for it. */
  const eyes = (() => {
    let queue: Promise<unknown> = Promise.resolve();
    return (doing: string, run: () => Promise<void>): Promise<void> => {
      const next = queue.then(() => quietly(doing, run));
      queue = next;
      return next;
    };
  })();
  /** What OBS was read to hold, with what ShowSteward hid itself as if it were shown. */
  function asShown(r: ObsOverlayRead): ObsOverlayRead {
    const { asleep } = seen();
    if (asleep.length === 0) return r;
    const hid = new Set(asleep.map((a) => `${a.parent} ${a.item}`));
    const items = Object.entries(r.items).map(([parent, its]) => [parent, its.map((i) => (hid.has(`${parent} ${i.id}`) ? { ...i, enabled: true } : i))]);
    return { ...r, items: Object.fromEntries(items) as ObsOverlayRead["items"] };
  }
  /** Shows the sources whose pages show a layout, of those ShowSteward hid. */
  const wake = (): Promise<void> =>
    eyes("show the overlay's sources", async () => {
      if (!ls || !open()) return;
      const drawn = new Set(overlay.drawn());
      // One of another scene collection waits until that is open.
      const here = (a: Asleep): boolean => !last || (last.r.items[a.parent] ?? []).some((i) => i.id === a.item);
      const up = seen().asleep.filter((a) => drawn.has(a.number) && here(a));
      if (up.length === 0) return;
      const done = await ls.setEyes(up, true);
      if (done.length > 0) await editSeen((s) => ({ ...s, asleep: s.asleep.filter((a) => !done.some((d) => sameEye(a, d))) }));
      if (done.length < up.length) retryLater();
    });
  /** Hides the sources whose pages are empty. One the streamer has shown since ShowSteward hid it stays, until `anew`: another game. */
  const rest = (anew: boolean): Promise<void> =>
    eyes("hide the overlay's sources that show nothing", async () => {
      if (!ls || !perLayout() || seen().behind) return;
      const read = await readNow(true);
      if (!read) return;
      const { items, inputs } = read.r;
      const drawn = new Set(overlay.drawn());
      const known = new Set(everyLayout(overlay.saved()).map(numberOf));
      const numbers = new Map(inputs.flatMap((i) => (i.address.kind === "layout" ? [[i.uuid, i.address.number] as const] : [])));
      const all = Object.entries(items).flatMap(([parent, its]) =>
        its.flatMap((i) => {
          const number = numbers.get(i.sourceUuid);
          return number === undefined || i.id < 0 ? [] : [{ parent, item: i.id, number, enabled: i.enabled }];
        }),
      );
      const before = seen().asleep;
      const idle = all.filter((e) => e.enabled && known.has(e.number) && !drawn.has(e.number) && (anew || !before.some((a) => sameEye(a, e))));
      // Those no longer in OBS are forgotten.
      const kept = before.flatMap((a) => (items[a.parent] ? all.filter((e) => sameEye(a, e)) : [a]));
      const next = [...kept.filter((a) => !idle.some((e) => sameEye(a, e))), ...idle].map(({ parent, item, number }) => ({ parent, item, number }));
      // Noted before it is hidden: a source hidden with no note of it would never be shown again.
      if (JSON.stringify(next) !== JSON.stringify(before)) await editSeen((s) => ({ ...s, asleep: next.slice(-5000) }));
      if (idle.length > 0) await ls.setEyes(idle, false);
    });
  function restLater(anew: boolean): void {
    cancelRest?.();
    cancelRest = schedule(() => {
      cancelRest = null;
      void rest(anew);
    }, REST_MS);
  }
  async function redrawn(): Promise<void> {
    if (!ls || !open() || !perLayout()) return;
    let cancel = (): void => undefined;
    await Promise.race([wake(), new Promise<void>((resolve) => (cancel = schedule(resolve, WAKE_MS)))]);
    cancel();
    restLater(true);
  }

  // ------------------------------------------------------------ what windows see

  /** Whether a scene has the overlay, by its UUID; undefined when not known. What is remembered was seen with the group in use then. */
  function presence(saved = overlay.saved()): (uuid: string | null) => boolean | undefined {
    const remembered = new Map(seen().seen.flatMap((s) => (s.overlay === null ? [] : [[s.uuid, s.overlay] as const])));
    if (saved.perLayout) {
      if (!open() || !last) return (uuid) => (uuid === null || groupInUse(saved) !== groupInUse(overlay.saved()) ? undefined : remembered.get(uuid));
      const held = last.held;
      const counts = counting(saved);
      return (uuid) => {
        const h = uuid === null ? undefined : held.get(uuid);
        if (!h) return undefined;
        return h.direct.some(counts) || h.nested.some(counts);
      };
    }
    const check = deps.keeper?.state();
    if (!open() || !check?.connected || check.overlay === null) return (uuid) => (uuid === null ? undefined : remembered.get(uuid));
    const has = new Set(check.inScenes.map((s) => s.sceneUuid));
    return (uuid) => (uuid === null ? undefined : has.has(uuid));
  }

  /** The scenes to list: OBS's now, or the ones last seen. */
  const scenesNow = (): ObsSceneRef[] => (open() ? obsScenes() : seen().seen.map(({ name, uuid }) => ({ name, uuid })));

  function obsOf(saved: OverlaySettings, layout: OverlaySettings["layouts"][number]): OverlayLayoutObs | null {
    if (!saved.perLayout || !open() || !last || !ls) return null;
    const n = numberOf(layout);
    const own = ls.ownOf(last.r, sourceLayout(saved, layout.id)!);
    // A source is one with every layout of its number, whichever group's it was put there for.
    const same = new Set(everyLayout(saved).flatMap((l) => (numberOf(l) === n ? [l.id] : [])));
    const placed = new Set(
      seen()
        .placed.filter((p) => same.has(p.layout))
        .map((p) => p.uuid),
    );
    const scenes: OverlayLayoutObs["scenes"] = [];
    for (const s of last.r.scenes) {
      const h = last.held.get(s.uuid);
      if (!h) continue;
      const mine = h.direct.filter((d) => d.input.address.kind === "layout" && d.input.address.number === n);
      if (mine.length > 0) {
        scenes.push({ name: s.name, uuid: s.uuid, how: placed.has(s.uuid) ? "placed" : "hand", via: null, hidden: mine.every((d) => !d.visible) });
        continue;
      }
      const nested = h.nested.filter((x) => x.input.address.kind === "layout" && x.input.address.number === n);
      if (nested.length > 0) scenes.push({ name: s.name, uuid: s.uuid, how: "nested", via: nested[0]!.via, hidden: nested.every((x) => !x.visible) });
    }
    const names = new Map(last.r.scenes.map((s) => [s.uuid, s.name]));
    return {
      source: own?.name ?? null,
      size: own ? { width: Math.max(0, Math.round(own.width)), height: Math.max(0, Math.round(own.height)) } : null,
      scenes: scenes.slice(0, 1000),
      takenOut: seen()
        .takenOut.filter((t) => t.layout === layout.id && names.has(t.uuid))
        .map((t) => ({ name: names.get(t.uuid)!, uuid: t.uuid, since: t.since }))
        .slice(0, 1000),
      muted: own ? last.r.muted[own.uuid] === true : false,
      shared: same.size > 1,
      // As followNames goes by: one with another name was named by the streamer, and keeps it.
      named: own !== null && own.name.startsWith(`${SHARED_OVERLAY_SOURCE}: `) && seen().made.some((m) => m.uuid === own.uuid),
      answering: deps.answering(n),
    };
  }

  function swapOf(saved: OverlaySettings): OverlaySwap | null {
    if (saved.perLayout) return null;
    const answers = saved.swap ?? { seen: false, waiting: false, lineHidden: false, failed: [] };
    // What there is to swap is known only once OBS has been read: until then there is no question to ask, with an empty
    // table, and an overlay whose OBS turns out to have no old source moves on by itself (moveOn).
    if (swapRows.length === 0 && !answers.waiting && answers.failed.length === 0) return null;
    return { rows: swapRows, views: swapViews > 0, viewSources: swapViews, ...answers };
  }

  function state(group?: string | null): OverlayLayoutsState {
    const whole = overlay.saved();
    const id = groupIdOf(whole, group);
    const inUse = id === groupInUse(whole);
    const saved = swapTo(whole, id);
    const has = presence(saved);
    const current = open() ? (obs?.state().currentScene ?? null) : null;
    const onAir = current?.uuid;
    const left = new Set(seen().leftOut);
    const both = new Set(seen().bothKept);
    return {
      group: groupRef(id),
      layouts: saved.layouts.map((l) => ({
        id: l.id,
        name: l.name,
        number: numberOf(l),
        address: deps.layoutUrl(numberOf(l)),
        obs: obsOf(saved, l),
        widgets: countedWidgets(l.widgets),
        alerts: hasStage(l.widgets, "alerts"),
        effects: hasStage(l.widgets, "effects"),
      })),
      defaultLayout: saved.defaultLayout,
      showing: inUse ? overlay.showing() : layoutForScene(saved, current, scenesNow()),
      hidden: overlay.hidden(),
      scenes: sceneRows(saved, scenesNow())
        .slice(0, 1000)
        .map((row) => {
          const layout = row.given?.layout ?? null;
          const inObs = row.inObs && open() ? true : row.inObs;
          return {
            name: row.name,
            uuid: row.uuid,
            layout,
            inObs,
            hasOverlay: row.inObs ? (has(row.uuid) ?? null) : null,
            onAir: row.uuid !== null && row.uuid === onAir,
            holds: row.inObs && saved.perLayout ? holdsOf(saved, row.uuid, layout) : [],
            through: row.inObs && saved.perLayout ? throughOf(saved, row.uuid) : null,
            leftOut: row.uuid !== null && left.has(row.uuid),
            bothKept: row.uuid !== null && both.has(row.uuid),
          };
        }),
      obsOpen: open(),
      address: deps.pageUrl(),
      perLayout: saved.perLayout,
      swap: inUse ? swapOf(saved) : null,
    };
  }

  function crowded(): { scene: string; sources: number }[] {
    if (!open() || !last) return [];
    return [...last.held.values()].flatMap((h) => {
      const sources = new Set(h.direct.filter((d) => d.input.address.kind === "layout").map((d) => d.input.uuid)).size;
      return sources > MANY_SOURCES ? [{ scene: h.name, sources }] : [];
    });
  }

  function refresh(): void {
    deps.looked?.();
    const next = state();
    const text = JSON.stringify(next);
    if (text === sent) return;
    sent = text;
    deps.publish(next);
  }

  // ------------------------------------------------------------ keeping up with OBS

  /** The scenes last seen, for when OBS is closed. */
  async function remember(): Promise<void> {
    if (!open()) return;
    const scenes = obsScenes();
    if (scenes.length === 0) return;
    const has = presence();
    const now = scenes.slice(0, 1000).map((s) => ({ ...s, overlay: has(s.uuid) ?? null }));
    if (JSON.stringify(now) !== JSON.stringify(seen().seen)) await editSeen((saved) => ({ ...saved, seen: now }));
  }

  /** The layout alerts play on: the scene on air's own, if its source is there; else the one it holds or shows through a nested scene; else none. */
  function onAirLayout(saved: OverlaySettings, scene: ObsSceneRef): string | null {
    const given = givenOf(scene, saved);
    if (!last) return given;
    const holds = holdsOf(saved, scene.uuid, given);
    if (holds.length > 0) return holds[0]!;
    return throughOf(saved, scene.uuid)?.layout ?? null;
  }

  function setOnAir(next: { layout: string | null; scene: string } | null): void {
    told = next;
    overlay.setOnAir(next);
  }

  /**
   * Where alerts play. While OBS's connection is lost for a moment (ON_AIR_GRACE_MS), and after it comes back until
   * OBS is read again, the scene on air is held as it was: OBS goes on showing it, so a running alert is not cut and
   * new ones go where viewers see them (LAY5-5).
   */
  function tellOnAir(): void {
    const saved = overlay.saved();
    const current = open() ? obs?.state().currentScene : null;
    if (!saved.perLayout) return setOnAir(null);
    const held = (current === null && cancelGrace !== null) || (current && !last && told?.scene === current.name);
    if (held && told !== null) {
      // Another game may be picked meanwhile: the scene goes on with the layout that game's group gives it.
      const { layout, scene } = told;
      if (layout !== null && !saved.layouts.some((l) => l.id === layout)) setOnAir({ layout: givenOf({ name: scene, uuid: null }, saved), scene });
      return;
    }
    if (!current) return setOnAir(null);
    setOnAir({ layout: onAirLayout(saved, current), scene: current.name });
  }

  /** OBS's connection is lost: what is on air is held for a while, then let go if OBS is still away. Closed on purpose, at once. */
  function holdOnAir(): void {
    if (closing) {
      cancelGrace?.();
      cancelGrace = null;
      return tellOnAir();
    }
    if (cancelGrace !== null || told === null) return tellOnAir();
    cancelGrace = schedule(() => {
      cancelGrace = null;
      if (!open()) tellOnAir();
    }, ON_AIR_GRACE_MS);
  }

  /** Scenes OBS refused are tried again a little later, while it is connected. */
  function retryLater(): void {
    if (!running || cancelRetry !== null) return;
    cancelRetry = schedule(() => {
      cancelRetry = null;
      if (open()) void oneAtATime(() => quietly("try the scenes OBS refused again", catchUp));
    }, PUT_RETRY_MS);
  }

  /** The layout of the scene on air, and the scenes' names. Synchronous first: the overlay changes with the scene. */
  function follow(): void {
    if (!open()) return;
    const scenes = obsScenes();
    const current = obs?.state().currentScene;
    if (current) overlay.setScene({ name: current.name, uuid: current.uuid }, scenes);
    tellOnAir();
    if (followScenes(overlay.saved(), scenes)) void quietly("keep the scenes' names", () => overlay.edit((saved) => followScenes(saved, scenes) ?? saved));
    const key = JSON.stringify(scenes.map((s) => s.uuid));
    if (key !== readScenes) {
      readScenes = key;
      later();
    }
  }

  async function quietly(doing: string, run: () => Promise<unknown>): Promise<void> {
    try {
      await run();
    } catch (err) {
      log.warn(`could not ${doing}`, { error: err });
    }
  }

  function later(): void {
    if (!running) return;
    cancelTimer?.();
    cancelTimer = schedule(() => {
      cancelTimer = null;
      void oneAtATime(() => quietly("bring the overlay's layouts up to date with OBS", catchUp));
    }, settleMs);
  }

  /** Reads the old views' sources and makes layouts of what is new among them. */
  async function readOldViews(): Promise<void> {
    if (!overlay.saved().oldViews || !deps.views || !open() || perLayout()) return;
    const report = await deps.views.read();
    if (report.note !== null) return;
    const labels = settings.get(overlayViewsArea).labels;
    // The ids are made once: the same views are looked at again when the change is saved.
    const ids: string[] = [];
    const idsAgain = () => {
      let n = 0;
      return () => (ids[n++] ??= newLayoutId());
    };
    if (foldOldViews(overlay.saved(), report, labels, idsAgain()) === overlay.saved()) return;
    await overlay.edit((saved) => foldOldViews(saved, report, labels, idsAgain()));
  }

  /** Nothing in OBS has changed since it was last read. */
  const upToDate = (): boolean => running && last !== null && lastAt === changes;
  /** And it was read no longer than this ago. */
  const readWithin = (ms: number): boolean => {
    const age = clock() - lastTime;
    return upToDate() && age >= 0 && age < ms;
  };

  /** Counts an event that may have changed what was last read; a source put in a scene or taken out, and a layout's own muted or not, is looked at soon. */
  function noteEvent(type: string, data: ObsData): void {
    const input = last?.r.inputs.find((i) => i.uuid === data.inputUuid);
    if (type === "InputSettingsChanged") {
      const { url } = (data.inputSettings ?? {}) as { url?: unknown };
      if (!last || input || (typeof url === "string" && overlayAddressOf(url) !== null)) changes++;
    } else if (type === "InputMuteStateChanged") {
      // Not something the source keeper looks at (S-O27 "Muted in the OBS mixer"). The streamer's microphone, muted all through a stream, reads nothing.
      if (last && input?.address.kind !== "layout") return;
      changes++;
      if (perLayout()) later();
    } else if (CHANGES_OBS.has(type)) {
      changes++;
      // The source keeper tells of its check only when that has changed: a source put in and taken out again at once comes out
      // as it was, and nobody would remember that it was taken out (X-20).
      if ((type === "SceneItemCreated" || type === "SceneItemRemoved") && perLayout()) later();
    }
  }

  /** Reads what OBS holds; keeps the last read when OBS could not be read. `recent`: one made a moment ago will do, if nothing has changed since. */
  async function readNow(recent = false): Promise<Read | null> {
    if (!ls || !open()) {
      last = null;
      return null;
    }
    if (recent && readWithin(RECENT_MS)) return last;
    const at = changes;
    try {
      const r = await ls.read();
      last = { r, held: holdingsOf(asShown(r)) };
      lastAt = at;
      lastTime = clock();
    } catch (err) {
      log.warn("could not read the overlay's sources in OBS", { error: err });
    }
    return last;
  }

  /** After OBS connects or its scenes or sources change: what was waiting for OBS, and what OBS holds now. */
  async function catchUp(): Promise<void> {
    if (!open()) return;
    await readOldViews();
    if (!(await readNow(true))) return;
    await followCollection();
    if (!perLayout()) {
      if (!hasOldSources()) await moveOn();
      else {
        swapRows = rowsOf(overlay.saved());
        if (overlay.saved().swap?.waiting) await runSwap();
        else await addWaiting();
      }
    }
    if (perLayout()) {
      await bringAll();
      const { renamed } = await ls!.followNames(allSourceLayouts(), last?.r);
      await applyPending();
      const retiring = seen().retired.length > 0;
      await retireWaiting();
      // Read again only when it is not as it was: something was changed here, or in OBS meanwhile.
      if (renamed > 0 || retiring || !upToDate()) await readNow();
      await adopt();
      await wake();
      if (cancelRest === null) await rest(false);
    }
    tellOnAir();
    await remember();
    refresh();
  }

  /**
   * The swap (S-O22) is made in each OBS scene collection (LAY5-4). The overlay's `perLayout` and `swap` describe the
   * collection open; when another opens, the one left keeps what it had and the one opened takes back what it had.
   * One not seen before goes on as the overlay is, unless it still holds an old source while the overlay has a source
   * for each layout: then it is on the old source, alerts still reach that, and the swap is offered for it.
   */
  async function followCollection(): Promise<void> {
    const name = obs?.state().sceneCollection ?? null;
    if (name === null || !last) return;
    const before = seen();
    if (before.collection === name) return;
    const saved = overlay.saved();
    const had = before.collections.find((c) => c.name === name);
    const leaving = (behind: boolean) =>
      before.collection === null ? [] : [{ name: before.collection, perLayout: saved.perLayout, swap: saved.swap ?? null, behind }];
    const next = had
      ? { perLayout: had.perLayout, swap: had.swap }
      : saved.perLayout && hasOldSources()
        ? { perLayout: false, swap: null }
        : { perLayout: saved.perLayout, swap: saved.swap ?? null };
    if (next.perLayout !== saved.perLayout || JSON.stringify(next.swap) !== JSON.stringify(saved.swap ?? null))
      await overlay.edit((s) => {
        const { swap: _swap, ...rest } = s;
        return next.swap ? { ...rest, perLayout: next.perLayout, swap: next.swap } : { ...rest, perLayout: next.perLayout };
      });
    await editSeen((s) => ({
      ...s,
      collection: name,
      // One seen before says itself whether it is in step; any other goes on as the overlay is.
      behind: s.collections.find((c) => c.name === name)?.behind ?? s.behind,
      collections: [...s.collections.filter((c) => c.name !== name && c.name !== before.collection), ...leaving(s.behind)].slice(-50),
    }));
    log.info("the overlay follows the OBS scene collection open", { perLayout: next.perLayout, known: had !== undefined });
  }

  /** OBS has the old single source, a view's, or one of the streamer's own with the old address: the swap has something to do. */
  const hasOldSources = (): boolean => (last?.r.inputs ?? []).some((i) => i.address.kind === "shared" || i.address.kind === "view");

  /** Nothing to swap: each layout has its own source from now on, and the scenes given a layout get it. */
  async function moveOn(): Promise<void> {
    await overlay.edit((saved) => ({ ...saved, perLayout: true }));
    const wants = wantsOf(overlay.saved());
    const given = scenesNow().filter((s) => wants(s.uuid).length > 0);
    if (given.length > 0) await editSeen((s) => ({ ...s, pending: [...s.pending, ...given.map(named)].slice(-1000) }));
    log.info("no old overlay source in OBS: each layout has its own source from now on");
  }

  /**
   * The overlay was replaced whole (`behind`): every scene OBS has waits for its layout's source, or for none, which
   * applyPending does next. One the streamer took this same layout out of in OBS stays as they left it (X-20). A scene
   * the overlay has never been told about that showed the one before gets the default layout, so it isn't left with a
   * source that is nothing here, or none.
   */
  async function bringAll(): Promise<void> {
    if (!seen().behind || !last) return;
    const saved = overlay.saved();
    const { held } = last;
    const { scenes } = last.r;
    /** What each scene was given, in every group: a layout, or none outright (null). */
    const given = new Map<string | null, (string | null)[]>(scenes.map((s) => [s.uuid, []]));
    for (const group of allGroups(saved))
      for (const row of sceneRows(swapTo(saved, group.id), scenes)) if (row.given) given.get(row.uuid)?.push(row.given.layout);
    const { takenOut } = seen();
    const fresh = scenes.filter((s) => given.get(s.uuid)?.length === 0 && holdsOf(saved, s.uuid, null).length === 0 && layoutsIn(held.get(s.uuid)).length > 0);
    const known = scenes.filter((s) => given.get(s.uuid)?.some((layout) => layout === null || !takenOut.some((t) => t.uuid === s.uuid && t.layout === layout)));
    const all = [...known, ...fresh];
    // Both change in the same turn, so an overlay replaced again meanwhile is never taken for brought.
    await Promise.all([
      fresh.length > 0 ? overlay.edit((s) => fresh.reduce((next, scene) => assign(next, scene, next.defaultLayout), s)) : null,
      editSeen((s) => ({ ...s, behind: false, pending: [...s.pending.filter((p) => !all.some((a) => a.uuid === p.uuid)), ...all.map(named)].slice(-1000) })),
    ]);
    log.info("the overlay was replaced: the scenes get their layouts' sources", { scenes: all.length });
  }

  /** Scenes changed while OBS was closed get their layout's source now. */
  async function applyPending(): Promise<void> {
    const pending = seen().pending;
    if (pending.length === 0 || !last) return;
    // Known by its UUID, or only by its name (another PC's scene, or one from a set-up file).
    const scenes = last.r.scenes;
    const match = (p: SceneRef): ObsSceneRef | undefined => scenes.find((s) => (p.uuid !== null ? s.uuid === p.uuid : s.name === p.name));
    const here = pending.flatMap((p) => match(p) ?? []);
    // One that is not in this scene collection waits for the next; one OBS refuses again goes back (putScenes).
    await editSeen((s) => ({ ...s, pending: s.pending.filter((p) => match(p) === undefined) }));
    const keep = keptByOthers(overlay.saved());
    if (here.length > 0) await putScenes(here.map((scene) => ({ scene, keep })));
  }

  /** Numbers no layout has any more: their sources come out of OBS. Why OBS said no; those wait, and are tried again. */
  async function retireWaiting(): Promise<string | null> {
    const { retired, retiredBlank } = seen();
    if (retired.length === 0 || !ls) return null;
    const saved = overlay.saved();
    const to = defaultSource(saved);
    const all = allSourceLayouts(saved);
    const done: number[] = [];
    const problems: string[] = [];
    for (const n of retired) {
      const problem = all.some((l) => l.number === n) ? null : await ls.retire(n, retiredBlank.includes(n) ? null : to, all, wantsOf(saved));
      if (problem === null) done.push(n);
      else problems.push(problem);
    }
    const left = (numbers: readonly number[]): number[] => numbers.filter((n) => !done.includes(n));
    await editSeen((s) => ({ ...s, retired: left(s.retired), retiredBlank: left(s.retiredBlank) }));
    return joined(problems);
  }

  /**
   * What OBS holds counts, for the group in use: a layout's source added by hand makes it the scene's layout, and a scene
   * whose layout's source was taken out is remembered (X-20), with when that was first seen. A scene given a layout so may
   * leave another group's with a number of its own (numbers.ts): its source is put in, once (`again`).
   */
  async function adopt(again = true): Promise<void> {
    // A change saved here is not in OBS yet: what OBS still holds would undo it.
    if (changing > 0) {
      passedOver = true;
      return;
    }
    // What OBS holds is the overlay's before this one: it says nothing about this one yet (bringAll).
    if (!last || seen().behind) return;
    const saved = overlay.saved();
    const pending = new Set(seen().pending.map((p) => p.uuid));
    const adoptions: { scene: ObsSceneRef; layout: string }[] = [];
    const back: string[] = [];
    const out: { uuid: string; layout: string }[] = [];
    for (const scene of last.r.scenes) {
      if (pending.has(scene.uuid)) continue;
      const given = givenOf(scene, saved);
      const holds = holdsOf(saved, scene.uuid, given);
      const through = throughOf(saved, scene.uuid);
      if (given !== null && (holds.includes(given) || through?.layout === given)) back.push(scene.uuid);
      else if (holds.length > 0) adoptions.push({ scene, layout: holds[0]! });
      else if (given !== null) out.push({ uuid: scene.uuid, layout: given });
      else back.push(scene.uuid);
    }
    if (adoptions.length > 0) {
      await overlay.edit((s) => adoptions.reduce((next, a) => assign(next, a.scene, a.layout), s));
      log.info("scenes given the layout whose source they hold in OBS", { scenes: adoptions.length });
    }
    const now = clock();
    const before = seen();
    const settled = new Set([...back, ...adoptions.map((a) => a.scene.uuid)]);
    const whole = overlay.saved();
    /** One of a group that isn't in use: it stands until that number is in the scene again. */
    const elsewhere = (t: { uuid: string; layout: string }): boolean => {
      const layout = saved.layouts.some((l) => l.id === t.layout) ? undefined : everyLayout(whole).find((l) => l.id === t.layout);
      return layout !== undefined && !layoutsIn(last?.held.get(t.uuid)).includes(numberOf(layout));
    };
    const takenOut = [
      ...before.takenOut.filter((t) => elsewhere(t) || (!settled.has(t.uuid) && out.some((o) => o.uuid === t.uuid && o.layout === t.layout))),
      ...out.filter((o) => !before.takenOut.some((t) => t.uuid === o.uuid && t.layout === o.layout)).map((o) => ({ ...o, since: now })),
    ];
    const leftOut = before.leftOut.filter((uuid) => !adoptions.some((a) => a.scene.uuid === uuid));
    if (JSON.stringify(takenOut) !== JSON.stringify(before.takenOut) || leftOut.length !== before.leftOut.length)
      await editSeen((s) => ({ ...s, takenOut: takenOut.slice(-1000), leftOut }));
    if (!again || adoptions.length === 0) return;
    const without = new Set(lacking(whole));
    const moved = changedScenes(saved, whole).filter((m) => without.has(m.scene.uuid));
    if (moved.length > 0) await putScenes(moved, false);
  }

  /** The scenes without one of the sources they are to hold, on its own or through a nested scene. */
  function lacking(saved: OverlaySettings): string[] {
    if (!last) return [];
    const wants = wantsOf(saved);
    return [...last.held.values()]
      .filter((h) => {
        const there = [...h.direct, ...h.nested].flatMap((d) => (d.input.address.kind === "layout" ? [d.input.address.number] : []));
        return wants(h.uuid).some((l) => !there.includes(l.number));
      })
      .map((h) => h.uuid);
  }

  /** `saved` with one scene's own layout set (null: none). */
  function assign(saved: OverlaySettings, scene: SceneRef, layout: string | null): OverlaySettings {
    const others = saved.scenes.filter((s) => (scene.uuid !== null ? s.uuid !== scene.uuid : !(s.uuid === null && s.name === scene.name)));
    return { ...saved, scenes: [...others, { uuid: scene.uuid, name: scene.name, layout }] };
  }

  // ------------------------------------------------------------ changing OBS, a source for each layout

  /** Brings scenes to the sources they are to hold (or none) in OBS: now, or when OBS next connects. `again`: as adopt's. */
  async function putScenes(moved: readonly Moved[], again = true): Promise<Added> {
    const known = moved.map((m) => m.scene);
    if (known.length === 0) return { added: [], later: [], problem: null };
    if (!ls || !open()) {
      await editSeen((s) => ({ ...s, pending: [...s.pending.filter((p) => !known.some((k) => k.uuid === p.uuid)), ...known.map(named)].slice(-1000) }));
      return { added: [], later: known.map((s) => s.name), problem: null };
    }
    const saved = overlay.saved();
    const wants = wantsOf(saved);
    const results = await ls.put(
      moved.map(({ scene, keep }) => ({ uuid: scene.uuid, layouts: wants(scene.uuid), keep })),
      allSourceLayouts(saved),
    );
    // A scene OBS refused is not "taken out in OBS" (X-20): it waits, and is tried again (LAY5-6). The streamer has the reason in the answer.
    const refused = known.filter((k) => results.some((r) => r.scene === k.uuid && r.problem !== null));
    if (refused.length > 0) {
      await editSeen((s) => ({ ...s, pending: [...s.pending.filter((p) => !refused.some((k) => k.uuid === p.uuid)), ...refused.map(named)].slice(-1000) }));
      retryLater();
    }
    const given = givens(saved);
    const numbers = new Map(everyLayout(saved).map((l) => [l.id, numberOf(l)]));
    await editSeen((s) => {
      const ok = results.filter((r) => r.problem === null);
      const placed = s.placed.filter((p) => !ok.some((r) => r.scene === p.uuid));
      for (const r of ok) {
        // Put there now, or before for a layout with the same source: ShowSteward's doing, not the streamer's.
        const ours = new Set([...(r.added ?? []), ...s.placed.flatMap((p) => (p.uuid === r.scene ? (numbers.get(p.layout) ?? []) : []))]);
        for (const scenes of given.values()) {
          const layout = scenes.get(r.scene) ?? null;
          if (layout !== null && ours.has(numbers.get(layout)!)) placed.push({ uuid: r.scene, layout });
        }
      }
      return {
        ...s,
        placed: placed.slice(-2000),
        leftOut: s.leftOut.filter((u) => !ok.some((r) => r.scene === u && givenOf({ name: "", uuid: u }, saved) !== null)),
      };
    });
    await readNow();
    await adopt(again);
    await wake();
    if (cancelRest === null) restLater(false);
    tellOnAir();
    const names = new Map(scenesNow().map((s) => [s.uuid, s.name]));
    return {
      added: results.filter((r) => r.changed && r.problem === null).map((r) => names.get(r.scene) ?? r.scene),
      later: [],
      problem: joined(results.flatMap((r) => [...(r.problem ? [r.problem] : []), ...(r.kept ? [r.kept] : [])])),
    };
  }

  // ------------------------------------------------------------ the one-time swap (S-O22)

  function rowsOf(saved: OverlaySettings): OverlaySwapRow[] {
    if (!last || !ls) return [];
    const labels = settings.get(overlayViewsArea).labels;
    const rows: OverlaySwapRow[] = [];
    swapViews = last.r.inputs.filter((i) => i.address.kind === "view").length;
    for (const scene of last.r.scenes) {
      const h = last.held.get(scene.uuid);
      const direct = h?.direct ?? [];
      const shared = direct.filter((d) => ls.isShared(d.input));
      const own = direct.filter((d) => d.input.address.kind === "shared" && !ls.isShared(d.input));
      const order = (saved.oldViews?.views ?? []).map((v) => v.name);
      const views = [...new Set(direct.flatMap((d) => (d.input.address.kind === "view" ? [d.input.address.view] : [])))].sort(
        (a, b) => order.indexOf(a) - order.indexOf(b),
      );
      // One that shows the overlay through another scene, or holds a layout's own source already, is left as it is.
      if (direct.length === 0 && (h?.nested.length ?? 0) > 0) continue;
      if (direct.length > 0 && shared.length + own.length + views.length === 0) continue;
      const given = givenOf(scene, saved);
      const layout = direct.length === 0 ? null : (given ?? saved.defaultLayout);
      rows.push({
        name: scene.name,
        uuid: scene.uuid,
        has: shared.length > 0 ? "shared" : views.length > 0 ? "views" : own.length > 0 ? "own" : "none",
        names: (shared.length > 0 ? [] : views.length > 0 ? views.map((v) => viewLabelOf(v, labels)) : [...new Set(own.map((d) => d.input.name))])
          .map((n) => n.slice(0, 256))
          .slice(0, 50),
        layout,
        byDefault: layout !== null && given === null,
        joined: views.length > 1,
        first: false,
      });
    }
    const firsts = new Set<string>();
    return rows.slice(0, 1000).map((row) => {
      if (row.layout === null || row.has === "own" || firsts.has(row.layout)) return row;
      firsts.add(row.layout);
      return { ...row, first: true };
    });
  }

  type SwapDoneResult = Omit<OverlaySwapResult, "state" | "waiting">;

  async function runSwap(): Promise<SwapDoneResult> {
    const nothing: SwapDoneResult = { layouts: [], removedShared: false, removedViews: 0, failed: [], problem: null };
    if (!ls) return nothing;
    await readOldViews();
    await readNow();
    const saved = overlay.saved();
    const rows = rowsOf(saved);
    swapRows = rows;
    const scenes = rows.filter((r) => r.has !== "none").map((r) => ({ uuid: r.uuid, name: r.name, layout: sourceLayout(saved, r.layout) }));
    let done;
    try {
      done = await ls.swap(scenes, allSourceLayouts(saved));
    } catch (err) {
      const problem = err instanceof Error ? err.message : String(err);
      await overlay.edit((s) => ({ ...s, swap: { ...(s.swap ?? { lineHidden: false }), seen: true, waiting: false, failed: [] } }));
      return { ...nothing, problem: problem.slice(0, 2000) };
    }
    const failed = done.failed.map((f) => ({ name: f.scene.slice(0, 256), problem: f.problem.slice(0, 2000) })).slice(0, 200);
    const swapped = new Set(done.placed.map((p) => p.scene));
    await overlay.edit((s) => {
      let next = s;
      for (const row of rows) {
        // A scene that held nothing keeps nothing; the others show what they showed, now said outright.
        if (row.has === "none") next = givenOf(row, s) === null ? next : assign(next, row, null);
        else if (swapped.has(row.uuid)) next = assign(next, row, row.layout);
      }
      return { ...next, perLayout: failed.length === 0, swap: { lineHidden: s.swap?.lineHidden ?? false, seen: true, waiting: false, failed } };
    });
    await editSeen((s) => ({
      ...s,
      placed: [
        ...s.placed.filter((p) => !swapped.has(p.uuid)),
        ...done.placed.flatMap((p) => {
          const id = idOfNumber(overlay.saved(), p.number);
          return id ? [{ uuid: p.scene, layout: id }] : [];
        }),
      ].slice(-2000),
      leftOut: s.leftOut.filter((u) => !swapped.has(u)),
    }));
    await readNow();
    swapRows = perLayout() ? [] : rowsOf(overlay.saved());
    const after = overlay.saved();
    const layouts = after.layouts.flatMap((l) => {
      const n = numberOf(l);
      const placed = done.placed.filter((p) => p.number === n);
      const own = done.own.filter((o) => o.number === n);
      if (placed.length === 0 && own.length === 0) return [];
      const source = (last && ls.ownOf(last.r, { number: n, name: l.name })?.name) ?? layoutSourceName(l.name);
      return [
        {
          layout: l.id,
          source: source.slice(0, 256),
          scenes: placed.map((p) => p.sceneName.slice(0, 256)),
          own: own.map((o) => ({ name: o.name.slice(0, 256), scene: o.scene.slice(0, 256) })),
        },
      ];
    });
    await adopt();
    // The other groups' layouts get their sources too (decision 77): only now is there one for each.
    if (perLayout() && (after.groups?.length ?? 0) > 0) {
      const without = new Set(lacking(overlay.saved()));
      const keep = keptIn(overlay.saved(), () => false);
      await putScenes(scenesNow().flatMap((scene) => (without.has(scene.uuid) ? [{ scene, keep }] : [])));
    }
    tellOnAir();
    deps.keeper?.checkNow().catch(() => undefined);
    return {
      layouts: layouts.slice(0, 50),
      removedShared: done.removedShared,
      removedViews: done.removedViews,
      failed,
      problem: failed.length > 0 ? "Some scenes could not be swapped. The rest are done." : null,
    };
  }

  // ------------------------------------------------------------ changing OBS, the old single source

  async function addWaiting(): Promise<void> {
    const waiting = seen().addTo;
    if (waiting.length === 0) return;
    const scenes = obsScenes();
    const here = waiting.filter((w) => scenes.some((s) => (w.uuid !== null ? s.uuid === w.uuid : s.name === w.name)));
    if (here.length === 0) return;
    // One taken off its layout since is not given the overlay after all.
    const rows = sceneRows(overlay.saved(), scenes);
    const wanted = here.filter((w) => rows.some((r) => (r.given?.layout ?? null) !== null && (w.uuid !== null ? r.uuid === w.uuid : r.name === w.name)));
    const result = wanted.length > 0 ? await ensure(wanted) : { problem: null, tried: true };
    if (!result.tried) return;
    await editSeen((saved) => ({
      ...saved,
      addTo: saved.addTo.filter((s) => !here.some((w) => w.uuid === s.uuid && w.name === s.name)),
    }));
    if (result.problem) log.warn("the overlay could not be added to every scene chosen while OBS was closed", { problem: result.problem });
  }

  interface Ensured {
    added: string[];
    problem: string | null;
    /** False when OBS was not asked at all. */
    tried: boolean;
  }

  /** Adds the old single source to scenes that lack it. */
  async function ensure(scenes: readonly SceneRef[]): Promise<Ensured> {
    if (!deps.sources) return { added: [], problem: null, tried: false };
    const result = await deps.sources.ensure({ scenes: scenes.map(targetOf), addressOnly: true });
    if (result.error !== null) return { added: [], problem: result.error.slice(0, 2000), tried: false };
    const bad = result.source?.outcome === "failed" || result.source?.outcome === "not-created";
    const problems = [
      ...(bad && result.source?.message ? [result.source.message] : []),
      ...result.scenes.filter((s) => s.message !== null && s.outcome !== "skipped").map((s) => s.message!),
    ];
    await deps.keeper?.checkNow();
    return { added: result.scenes.filter((s) => s.outcome === "added").map((s) => s.sceneName), problem: joined(problems), tried: true };
  }

  /** The old single source in every one of these scenes: now, or when OBS next connects. */
  async function bringOverlay(scenes: readonly SceneRef[]): Promise<Added> {
    const has = presence();
    const here = scenesNow();
    const lacking = scenes
      .map((s) => here.find((o) => (s.uuid !== null ? o.uuid === s.uuid : o.name === s.name)))
      .filter((s): s is ObsSceneRef => s !== undefined && has(s.uuid) !== true);
    if (lacking.length === 0) return { added: [], later: [], problem: null };
    if (!open()) {
      await editSeen((saved) => ({
        ...saved,
        addTo: [...saved.addTo.filter((s) => !lacking.some((l) => l.uuid === s.uuid)), ...lacking.map(named)].slice(-1000),
      }));
      return { added: [], later: lacking.filter((s) => has(s.uuid) === false).map((s) => s.name), problem: null };
    }
    const { added, problem } = await ensure(lacking);
    return { added, later: [], problem };
  }

  // ------------------------------------------------------------ ShowSteward's source, as the rest of Core sees it

  const notConnected = (): string => notConnectedWords(obs?.state());
  const defaultSource = (saved = overlay.saved()): SourceLayout => sourceLayout(saved, saved.defaultLayout)!;

  async function planPer(recent: boolean): Promise<ObsSourcesPlan> {
    const saved = overlay.saved();
    const fresh = await oneAtATime(() => readNow(recent)).catch(() => null);
    const url = deps.layoutUrl(defaultSource(saved).number);
    if (!fresh || !ls)
      return {
        ok: false,
        error: open() ? "ShowSteward could not read OBS's scenes and sources. Try again." : notConnected(),
        overlayUrl: url,
        canvas: null,
        source: null,
        scenes: [],
      };
    const { r, held } = fresh;
    const page = deps.pageUrl();
    const counts = counting(saved);
    const layoutInputs = r.inputs.filter((i) => i.address.kind === "layout");
    const moved = layoutInputs.find((i) => {
      if (i.address.kind !== "layout") return false;
      const now = deps.layoutUrl(i.address.number);
      return now !== null && oldAddress(i.url, now);
    });
    const own = ls.ownOf(r, defaultSource(saved)) ?? layoutInputs[0] ?? null;
    const shown = moved ?? own;
    return {
      ok: true,
      error: null,
      overlayUrl: url,
      canvas: r.canvas,
      source: {
        status: moved ? "needs-repair" : own ? "ok" : "missing",
        name: shown?.name ?? layoutSourceName(defaultSource(saved).name),
        uuid: shown?.uuid ?? null,
        seen: shown ? { url: shown.url.slice(0, 2048), width: shown.width, height: shown.height } : null,
        changes: moved ? ["Its address is changed to the overlay's new one."] : [],
        message: null,
      },
      scenes: r.scenes.map((s) => {
        const h = held.get(s.uuid);
        const items = [...(h?.direct ?? []).filter(counts), ...(h?.nested ?? []).filter(counts)];
        return { sceneName: s.name, sceneUuid: s.uuid, contains: items.length > 0, hidden: items.length > 0 && items.every((d) => !d.visible) };
      }),
      moved: moved !== undefined || (page !== null && r.inputs.some((i) => i.address.kind !== "layout" && oldAddress(i.url, page))),
    };
  }

  async function ensurePer(options: EnsureOptions): Promise<EnsureResult> {
    if (!ls || !open()) return { ok: false, error: notConnected(), source: null, scenes: [], changed: false };
    const saved = overlay.saved();
    const name = layoutSourceName(defaultSource(saved).name);
    if (options.scenes.length === 0) {
      const moved = await ls.repairMoved();
      // Asked for by the streamer, and not only because the overlay moved.
      const made = options.addressOnly ? { repaired: 0, problem: null } : await ls.repairMade();
      const repaired = moved + made.repaired;
      await oneAtATime(() => readNow());
      return {
        ok: made.problem === null,
        error: made.problem,
        source: { outcome: repaired > 0 ? "repaired" : "unchanged", name, uuid: null, message: null },
        scenes: [],
        changed: repaired > 0,
      };
    }
    const fresh = await oneAtATime(() => readNow());
    const had = fresh ? ls.ownOf(fresh.r, defaultSource(saved)) !== null : false;
    const scenes = obsScenes();
    const results: SceneResult[] = [];
    const toPut: ObsSceneRef[] = [];
    for (const target of options.scenes) {
      const scene = scenes.find((s) => (target.sceneUuid !== undefined ? s.uuid === target.sceneUuid : s.name === target.sceneName));
      if (!scene) {
        results.push({
          sceneName: target.sceneName ?? "",
          sceneUuid: target.sceneUuid ?? null,
          outcome: "scene-missing",
          sceneItemId: null,
          message: "That scene is not in OBS any more.",
        });
        continue;
      }
      const given = givenOf(scene, saved);
      const holds = holdsOf(saved, scene.uuid, given);
      const through = throughOf(saved, scene.uuid);
      // It holds its own layout's source (or, with none of its own, any layout's): nothing to add.
      if (given === null ? holds.length > 0 || through !== null : holds.includes(given) || through?.layout === given) {
        results.push({ sceneName: scene.name, sceneUuid: scene.uuid, outcome: "already-there", sceneItemId: null, message: null });
        continue;
      }
      toPut.push(scene);
    }
    // A scene with a layout of its own gets that one's source back; any other, the default layout's.
    if (toPut.length > 0) {
      const asked = (uuid: string): boolean => toPut.some((p) => p.uuid === uuid);
      const done = await savedThenInObs(
        async () => {
          await overlay.edit((s) => toPut.reduce((next, scene) => (givenOf(scene, next) === null ? assign(next, scene, next.defaultLayout) : next), s));
          const now = overlay.saved();
          await editSeen((s) => ({
            ...s,
            leftOut: s.leftOut.filter((u) => !asked(u)),
            takenOut: s.takenOut.filter((t) => !asked(t.uuid) || !sameSource(now, t.layout, givenOf({ name: "", uuid: t.uuid }, now))),
          }));
        },
        () => {
          const now = overlay.saved();
          const keep = keptByOthers(now);
          // And any other scene where that left another group's layout with a number of its own.
          const others = changedScenes(saved, now).filter((m) => !asked(m.scene.uuid));
          return putScenes([...toPut.map((scene) => ({ scene, keep })), ...others]);
        },
      );
      for (const scene of toPut)
        results.push({
          sceneName: scene.name,
          sceneUuid: scene.uuid,
          outcome: done.problem === null || done.added.includes(scene.name) ? "added" : "failed",
          sceneItemId: null,
          message: done.added.includes(scene.name) ? null : done.problem,
        });
    }
    const after = last ? ls.ownOf(last.r, defaultSource(saved)) : null;
    const ok = results.every((r) => r.outcome === "added" || r.outcome === "already-there");
    return {
      ok,
      error: null,
      source: { outcome: !had && after ? "created" : "unchanged", name: after?.name ?? name, uuid: after?.uuid ?? null, message: null },
      scenes: results,
      changed: results.some((r) => r.outcome === "added"),
    };
  }

  async function onAirPer(switched: boolean): Promise<OverlayOnAir> {
    if (!open()) return { status: "not-connected", message: notConnected() };
    // A plain scene switch: what the scenes hold is as last read (no event since says otherwise), and OBS said which is on air.
    const { fresh, programUuid } = await oneAtATime(async () => {
      const now = obs?.state().currentScene?.uuid;
      if (switched && readWithin(SWITCH_TRUSTS_MS) && last!.r.scenes.some((s) => s.uuid === now)) return { fresh: last, programUuid: now };
      const read = await readNow();
      return { fresh: read, programUuid: read?.r.programUuid };
    });
    if (!fresh || !ls) return { status: "unknown", message: "ShowSteward could not read OBS's scenes and sources. The details are in ShowSteward's log." };
    const scene = fresh.r.scenes.find((s) => s.uuid === programUuid);
    if (!scene) return { status: "unknown", message: "OBS did not say which scene is on air." };
    const saved = overlay.saved();
    const layout = onAirLayout(saved, scene);
    const l = layout === null ? null : saved.layouts.find((x) => x.id === layout);
    if (!l)
      return { status: "not-in-scene", sceneName: scene.name, sceneUuid: scene.uuid, sourceExists: fresh.r.inputs.some((i) => i.address.kind === "layout") };
    const n = numberOf(l);
    const h = fresh.held.get(scene.uuid);
    const items = [
      ...(h?.direct ?? []).filter((d) => d.input.address.kind === "layout" && d.input.address.number === n),
      ...(h?.nested ?? []).filter((d) => d.input.address.kind === "layout" && d.input.address.number === n),
    ];
    const sourceName = items[0]?.input.name ?? layoutSourceName(l.name);
    if (items.length === 0) return { status: "not-in-scene", sceneName: scene.name, sceneUuid: scene.uuid, sourceExists: true };
    if (items.every((d) => !d.visible)) return { status: "hidden", sceneName: scene.name, sceneUuid: scene.uuid, sourceName };
    return { status: "on-air", sceneName: scene.name, sceneUuid: scene.uuid, sourceName };
  }

  const facade: ObsSources | null =
    obs && deps.sources
      ? {
          plan: (options) => (perLayout() && ls ? planPer(options?.recent === true) : deps.sources!.plan()),
          onAir: (options) => (perLayout() && ls ? onAirPer(options?.switched === true) : deps.sources!.onAir()),
          ensure: (options) => (perLayout() && ls ? ensurePer(options) : deps.sources!.ensure(options)),
          remove: async () => {
            if (!perLayout() || !ls) return deps.sources!.remove();
            try {
              const n = await oneAtATime(() => ls.removeAll());
              await oneAtATime(() => readNow());
              refresh();
              return { ok: true, outcome: n > 0 ? "removed" : "not-found", message: null };
            } catch (err) {
              log.warn("could not remove the layouts' sources from OBS", { error: err });
              return { ok: false, outcome: "failed", message: "ShowSteward could not remove its sources from OBS. The details are in ShowSteward's log." };
            }
          },
        }
      : null;

  // ------------------------------------------------------------ methods

  const change = <T>(run: () => Promise<T>): Promise<T> => windowChange(run, deps.logger);
  const refOf = (target: SceneTarget): SceneRef => {
    const scene = scenesNow().find((s) => (target.sceneUuid !== undefined ? s.uuid === target.sceneUuid : s.name === target.sceneName));
    if (!scene) throw new IpcMethodError("bad_request", "One of those scenes is not in OBS any more. Choose the scenes again.");
    return scene;
  };
  /** What each group gave a scene before and gives it now. */
  const compared = (before: OverlaySettings, after: OverlaySettings) => {
    const [was, now] = [givens(before), givens(after)];
    const layoutIn = (all: typeof now, group: string, uuid: string): string | null => all.get(group)?.get(uuid) ?? null;
    return {
      /** Groups there were before too, so one that is new or back chose nothing. */
      groups: [...now.keys()].filter((id) => was.has(id)),
      now: (group: string, uuid: string) => layoutIn(now, group, uuid),
      differs: (group: string, uuid: string) => layoutIn(was, group, uuid) !== layoutIn(now, group, uuid),
    };
  };
  /** The scenes that show another layout, or are to hold other sources, than before; each with what stays in it. */
  function changedScenes(before: OverlaySettings, after: OverlaySettings): Moved[] {
    const { differs } = compared(before, after);
    const inUse = groupInUse(after);
    const [wanted, wants] = [wantsOf(before), wantsOf(after)];
    const key = (layouts: readonly SourceLayout[]): string => JSON.stringify(layouts.map((l) => l.number).sort((a, b) => a - b));
    return scenesNow().flatMap((scene) =>
      differs(inUse, scene.uuid) || key(wanted(scene.uuid)) !== key(wants(scene.uuid))
        ? [{ scene, keep: keptIn(after, (group) => differs(group, scene.uuid)) }]
        : [],
    );
  }
  /** What is remembered of the scenes and sources, after a change of the layouts: about none that is gone, and nothing against what was chosen now. */
  async function noteChange(before: OverlaySettings, after: OverlaySettings): Promise<void> {
    const { groups, now, differs } = compared(before, after);
    const inUse = groupInUse(after);
    const ids = new Set(everyLayout(after).map((l) => l.id));
    const numbers = new Set(everyLayout(after).map(numberOf));
    const next = (s: ReturnType<typeof seen>): ReturnType<typeof seen> => ({
      ...s,
      placed: s.placed.filter((p) => ids.has(p.layout)),
      leftOut: s.leftOut.filter((uuid) => !(differs(inUse, uuid) && now(inUse, uuid) !== null)),
      takenOut: s.takenOut.flatMap((t) => {
        const group = groupOfLayout(before, t.layout) ?? groupOfLayout(after, t.layout);
        if (group === null) return [];
        if (!ids.has(t.layout)) {
          // Deleted: the scene has its group's default layout now, and is without a source as it was.
          const layout = now(group, t.uuid);
          return layout === null ? [] : [{ ...t, layout }];
        }
        return groups.some((id) => differs(id, t.uuid) && (id === group || sameSource(after, t.layout, now(id, t.uuid)))) ? [] : [t];
      }),
      retired: s.retired.filter((n) => !numbers.has(n)),
      retiredBlank: s.retiredBlank.filter((n) => !numbers.has(n)),
    });
    if (JSON.stringify(next(seen())) !== JSON.stringify(seen())) await editSeen(next);
  }
  /** Numbers no layout has any more. Until their sources are out of OBS, a deleted layout's address shows the default one if it was in use, else nothing. */
  async function noteGone(before: OverlaySettings, after: OverlaySettings): Promise<boolean> {
    const left = new Set(everyLayout(after).map(numberOf));
    const gone = [...new Set(everyLayout(before).map(numberOf))].filter((n) => !left.has(n));
    if (gone.length === 0) return false;
    const deleted = before.layouts.filter((l) => !after.layouts.some((a) => a.id === l.id)).map(numberOf);
    const blank = gone.filter((n) => groupInUse(before) !== groupInUse(after) || !deleted.includes(n));
    const adding = (numbers: readonly number[], more: readonly number[]): number[] => [...numbers.filter((n) => !gone.includes(n)), ...more].slice(-200);
    await editSeen((s) => ({ ...s, retired: adding(s.retired, gone), retiredBlank: adding(s.retiredBlank, blank) }));
    return true;
  }
  const namesOf = (saved: OverlaySettings): Map<number, string> => new Map(allSourceLayouts(saved).map((l) => [l.number, l.name]));

  /**
   * Saves a change, then brings OBS in step with it: the scenes it changed, the sources no layout has any more, and the
   * sources' names. `layout`: whose group the change is made in, when not the one in use. `wanted`: scenes to have the
   * overlay before the swap. `also`: a scene put right whatever changed. `waits`: some of it is done when OBS connects.
   */
  async function rescene(
    edit: (saved: OverlaySettings) => OverlaySettings,
    { layout, wanted = [], also }: { layout?: string; wanted?: readonly SceneRef[]; also?: Moved } = {},
  ): Promise<Added & { waits: boolean }> {
    const before = overlay.saved();
    let after = before;
    return savedThenInObs(async () => {
      // Another group may be in use after it (S-O81 Delete): the pages get their layouts and what is on air together.
      const release = overlay.hold();
      try {
        await overlay.edit(edit, layout);
        if (groupInUse(overlay.saved()) !== groupInUse(before)) await redrawn();
        tellOnAir();
      } finally {
        release();
      }
      after = overlay.saved();
      await noteChange(before, after);
    }, toObs);

    async function toObs(): Promise<Added & { waits: boolean }> {
      if (!perLayout()) {
        // The old single source shows the group in use only: another's scenes wait for the swap.
        const done = await bringOverlay(wanted);
        return { ...done, waits: done.later.length > 0 };
      }
      const moved = changedScenes(before, after);
      const gone = ls !== null && (await noteGone(before, after));
      const put = await putScenes(also ? [...moved.filter((m) => m.scene.uuid !== also.scene.uuid), also] : moved);
      if (!ls || !open()) return { ...put, waits: put.later.length > 0 || gone };
      const retiring = gone ? await retireWaiting() : null;
      const names = namesOf(before);
      const renamed = [...namesOf(after)].some(([number, name]) => names.has(number) && names.get(number) !== name);
      const naming = renamed ? (await ls.followNames(allSourceLayouts())).problem : null;
      if (gone || renamed) {
        await readNow();
        await adopt();
        tellOnAir();
      }
      return { ...put, problem: joined([put.problem, retiring, naming].filter((p) => p !== null)), waits: false };
    }
  }
  const sceneOf = (s: { name: string; uuid: string | null }): SceneRef => ({ name: s.name, uuid: s.uuid });
  /** A layout of any group. */
  const layoutNow = (id: string) => everyLayout(overlay.saved()).find((l) => l.id === id) ?? layoutOf(overlay.saved(), id);
  /** A layout's group, as the contract names it; the one in use when the layout has gone. */
  const groupWith = (layout: string): string | null => {
    const saved = overlay.saved();
    return groupRef(groupOfLayout(saved, layout) ?? groupInUse(saved));
  };
  const isInUse = (group: string | null | undefined): boolean => groupIdOf(overlay.saved(), group) === groupInUse(overlay.saved());
  const needsObs = (): string | null => (open() && ls ? null : notConnected());

  /** The order of each group's layouts with the deleted ones still in it, so Undo puts one back between the same neighbours. */
  const places = new Map<string, Places>();
  const orderOf = (group: string, now: OverlaySettings): readonly string[] => {
    const its = places.get(group) ?? createPlaces();
    places.set(group, its);
    return its.order(now.layouts.map((l) => l.id));
  };

  const handlers: SceneLayouts["handlers"] = {
    "overlayLayouts.get": ({ group }) => change(() => Promise.resolve(state(group))),

    "overlayLayouts.create": ({ group, name, start, scenes }) =>
      change(async () => {
        const id = newLayoutId();
        const chosen = scenes.map(refOf);
        const { waits: _waits, ...result } = await rescene(
          (saved) =>
            inGroup(saved, groupIdOf(saved, group), (now) => {
              const made = createLayout(now, id, name, start);
              return chosen.length > 0 ? addLayoutScenes(made, id, chosen, scenesNow()) : made;
            }),
          { wanted: isInUse(group) ? chosen : [] },
        );
        return { ...result, id, state: state(groupWith(id)) };
      }),

    "overlayLayouts.rename": ({ layout, name }) =>
      change(async () => {
        const { problem } = await rescene((saved) => renameLayout(saved, layout, name), { layout });
        return { state: state(groupWith(layout)), problem };
      }),

    "overlayLayouts.duplicate": ({ layout }) =>
      change(async () => {
        const id = newLayoutId();
        await overlay.edit((saved) => duplicateLayout(saved, layout, id), layout);
        return { id, state: state(groupWith(id)) };
      }),

    "overlayLayouts.setDefault": ({ layout }) =>
      change(async () => {
        await overlay.edit((saved) => setDefaultLayout(saved, layout), layout);
        return { state: state(groupWith(layout)) };
      }),

    "overlayLayouts.remove": ({ layout }) =>
      change(async () => {
        const group = groupWith(layout);
        let removed: ReturnType<typeof removeLayout>["removed"] | undefined;
        // Its scenes get its group's default layout's source, and its own is deleted, now or when OBS next connects (S-O28).
        const { waits, problem } = await rescene(
          (saved) => {
            orderOf(groupIdOf(saved, group), saved);
            const done = removeLayout(saved, layout);
            removed = done.removed;
            return done.state;
          },
          { layout },
        );
        return { removed: { ...removed!, group }, state: state(group), later: waits, problem };
      }),

    "overlayLayouts.restore": ({ removed }) =>
      change(async () => {
        const { group } = removed;
        await rescene((saved) => inGroup(saved, groupIdOf(saved, group), (now) => restoreLayout(now, removed, orderOf(groupIdOf(saved, group), now))), {
          wanted: isInUse(group) ? removed.scenes.map(sceneOf) : [],
        });
        return { state: state(group) };
      }),

    "overlayLayouts.setScenes": ({ layout, scenes }) =>
      change(async () => {
        const group = groupWith(layout);
        const { waits: _waits, ...result } = await rescene((saved) => setLayoutScenes(saved, layout, scenes.map(named), scenesNow()), {
          layout,
          wanted: isInUse(group) ? scenes.map(named) : [],
        });
        return { ...result, state: state(group) };
      }),

    "overlayLayouts.setSceneLayout": ({ scene, layout, group: meant }) =>
      change(async () => {
        if (layout !== null) layoutNow(layout);
        const group = layout === null ? meant : groupWith(layout);
        const ref = sceneOf(scene);
        if (layout === null && ref.uuid !== null && isInUse(group))
          await editSeen((s) => ({ ...s, leftOut: [...s.leftOut.filter((u) => u !== ref.uuid), ref.uuid!].slice(-1000) }));
        const { waits: _waits, ...result } = await rescene((saved) => inGroup(saved, groupIdOf(saved, group), (now) => assign(now, ref, layout)), {
          wanted: layout === null || !isInUse(group) ? [] : [ref],
        });
        return { ...result, state: state(group) };
      }),

    "overlayLayouts.fix": ({ layout, scene, fix }) =>
      change(async () => {
        const n = numberOf(layoutNow(layout));
        const group = groupWith(layout);
        const groupId = groupIdOf(overlay.saved(), group);
        const ref = scene ? sceneOf(scene) : null;
        const uuid = ref?.uuid ?? null;
        let problem: string | null = null;
        const inObs = async (run: () => Promise<string | null>): Promise<void> => {
          problem = needsObs() ?? (await oneAtATime(run));
          await oneAtATime(() => readNow());
        };
        switch (fix) {
          case "show":
            if (uuid) await inObs(() => ls!.show(n, uuid));
            break;
          case "take-out":
            if (uuid) await inObs(() => ls!.takeOut(n, uuid));
            await oneAtATime(() => adopt());
            // What OBS holds counts for the group in use only, so for another the answer is kept here.
            if (uuid && problem === null && !isInUse(group) && givens(overlay.saved()).get(groupId)?.get(uuid) === layout)
              await editSeen((s) => ({
                ...s,
                takenOut: [...s.takenOut.filter((t) => t.uuid !== uuid || t.layout !== layout), { uuid, layout, since: clock() }].slice(-1000),
              }));
            break;
          case "unmute":
            await inObs(() => ls!.unmute(n));
            break;
          case "reload":
            await inObs(() => ls!.reload(n));
            break;
          case "put-back":
            if (ref) {
              const here = scenesNow().find((s) => s.uuid === uuid);
              if (uuid)
                await editSeen((s) => ({ ...s, takenOut: s.takenOut.filter((t) => t.uuid !== uuid || !sameSource(overlay.saved(), t.layout, layout)) }));
              ({ problem } = await rescene((saved) => assign(saved, ref, layout), {
                layout,
                wanted: isInUse(group) ? [ref] : [],
                ...(here ? { also: { scene: here, keep: keptIn(overlay.saved(), (id) => id === groupId) } } : {}),
              }));
            }
            break;
          case "leave-out":
            if (ref) {
              await rescene((saved) => assign(saved, ref, null), { layout });
              if (uuid)
                await editSeen((s) => ({
                  ...s,
                  leftOut: isInUse(group) ? [...s.leftOut.filter((u) => u !== uuid), uuid].slice(-1000) : s.leftOut,
                  takenOut: s.takenOut.filter((t) => t.uuid !== uuid || groupOfLayout(overlay.saved(), t.layout) !== groupId),
                }));
            }
            break;
          case "keep-both":
            if (uuid) await editSeen((s) => ({ ...s, bothKept: [...s.bothKept.filter((u) => u !== uuid), uuid].slice(-1000) }));
            break;
        }
        tellOnAir();
        return { state: state(group), problem };
      }),

    "overlayLayouts.copyWidget": ({ from, widget, to, settings: withSettings, place }) =>
      change(async () => {
        if (!withSettings && !place) throw new OverlayError("invalid", "Choose what to copy: its settings, its place and size, or both.");
        let changed: ReturnType<typeof copyWidget>["changed"] = [];
        await overlay.edit((saved) => {
          const done = copyWidget(
            saved,
            { from, widget, to, settings: withSettings, place },
            () =>
              `w-${deps
                .newId()
                .replace(/[^A-Za-z0-9]/g, "")
                .slice(0, 12)}`,
          );
          changed = done.changed;
          return done.state;
        }, from);
        return { changed };
      }),

    "overlayLayouts.putWidget": ({ layout, id, widget }) =>
      change(async () => {
        await overlay.edit((saved) => {
          // What it is showing now (a running countdown, a goal's amount) is not undone.
          const put = widget && inStepWith(saved, { ...widget, id });
          return withWidgets(saved, layout, (widgets) =>
            put ? (widgets.some((w) => w.id === id) ? widgets.map((w) => (w.id === id ? put : w)) : [...widgets, put]) : widgets.filter((w) => w.id !== id),
          );
        }, layout);
        return { layout: playerLayoutOf(overlay.saved(), layoutNow(layout)) };
      }),

    "overlayLayouts.show": () => {
      overlay.turnWhole("on", null);
      return { state: state() };
    },

    "overlayLayouts.swapSources": () =>
      change(() =>
        oneAtATime(async () => {
          if (perLayout()) return { state: state(), waiting: false, layouts: [], removedShared: false, removedViews: 0, failed: [], problem: null };
          if (!open() || !ls) {
            await overlay.edit((saved) => ({ ...saved, swap: { lineHidden: saved.swap?.lineHidden ?? false, failed: [], seen: true, waiting: true } }));
            return { state: state(), waiting: true, layouts: [], removedShared: false, removedViews: 0, failed: [], problem: null };
          }
          const done = await runSwap();
          return { ...done, state: state(), waiting: false };
        }),
      ),

    "overlayLayouts.laterSwap": () =>
      change(async () => {
        await overlay.edit((saved) => ({
          ...saved,
          swap: { lineHidden: saved.swap?.lineHidden ?? false, failed: saved.swap?.failed ?? [], seen: true, waiting: false },
        }));
        return { state: state() };
      }),

    "overlayLayouts.hideSwapLine": () =>
      change(async () => {
        await overlay.edit((saved) => ({
          ...saved,
          swap: { seen: true, waiting: saved.swap?.waiting ?? false, failed: saved.swap?.failed ?? [], lineHidden: true },
        }));
        return { state: state() };
      }),
  };

  // From when the Core is built, not from start(): a profile put back as ShowSteward starts (S-02) counts too.
  settings.onReplaced((areas) => {
    if (!areas.includes(overlayLayoutArea.name)) return;
    void quietly("note that OBS is behind the overlay", () =>
      editSeen((s) => ({ ...s, behind: true, collections: s.collections.map((c) => ({ ...c, behind: true })) })),
    );
  });

  return {
    start() {
      if (running) return;
      running = true;
      // OBS's events are heard from here on: one before counts for nothing.
      changes++;
      const sayRetired = (): void => overlay.setRetired(seen().retired, seen().retiredBlank);
      sayRetired();
      stops.push(
        overlay.subscribe(() => {
          tellOnAir();
          refresh();
        }),
        settings.subscribe(overlayScenesArea, () => {
          sayRetired();
          refresh();
        }),
        // A set-up file or a restore may bring views from before layouts, or scenes known only by name.
        settings.onReplaced(() => {
          follow();
          later();
        }),
      );
      if (ls) stops.push(ls.followVolumes());
      if (obs)
        stops.push(
          obs.subscribe(() => {
            if (open()) {
              closing = false;
              cancelGrace?.();
              cancelGrace = null;
              follow();
              void quietly("remember OBS's scenes", remember);
            } else {
              readScenes = "";
              last = null;
              holdOnAir();
            }
            refresh();
          }),
          obs.onEvent((type, data) => {
            noteEvent(type, data);
            // Told before the connection closes (obs.ts lets go on ExitStarted), so the drop that follows isn't held.
            if (type === "ExitStarted") closing = true;
          }),
        );
      follow();
      refresh();
    },
    stop() {
      running = false;
      cancelTimer?.();
      cancelTimer = null;
      cancelGrace?.();
      cancelGrace = null;
      cancelRetry?.();
      cancelRetry = null;
      cancelRest?.();
      cancelRest = null;
      for (const stop of stops.splice(0)) stop();
    },
    state,
    scenes: scenesNow,
    crowded,
    redrawn,
    swapped() {
      tellOnAir();
      void quietly("remember OBS's scenes", remember);
    },
    checked() {
      if (!running) return;
      later();
      void quietly("remember OBS's scenes", remember);
      refresh();
    },
    refresh,
    pagesChanged() {
      if (running) refresh();
    },
    perLayout,
    sources: facade,
    editScenes: (edit) =>
      change(async () => {
        const { problem, waits } = await rescene(edit);
        return { problem, later: waits };
      }),
    handlers,
  };
}
