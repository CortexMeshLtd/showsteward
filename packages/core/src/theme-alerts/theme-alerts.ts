/**
 * What each theme's alerts play (decision 92; S-O84), and the streamer's own animations as far as something plays them:
 * picking one for an alert in a theme, and deleting, renaming and moving one.
 *
 * What an alert plays is worked out in one place, `themePlays`: the streamer's pick in the theme on stream, or the theme's
 * own. This module keeps the picks and answers what they are; the overlay asks it through `AnimationLookups.themeAnimation`.
 *
 * **The move.** Before decision 92 an alert's rule named its animation, and the streamer could have alert sets of their own
 * (`animation-sets.json`). At the first start after the update, in the background once the streamer's animations are read:
 * 1. a whole backup, named so that they know why it is there. If it can't be made nothing is moved, everything plays as it
 *    did, and it is tried again at the next start;
 * 2. the picks (move.ts), saved together with a mark that the move is under way;
 * 3. the rules, then the themes, of the set-up in use; then every stored profile's, in one write;
 * 4. the animations of the streamer's sets go in the folder of the theme that picks them, the theme in use first;
 * 5. the sets' file goes, then the mark.
 * Each step can be done again, so it can be cut off at any moment: while the mark or the sets' file is there it goes on at
 * the next start, and picks saved before that are kept as they are. A set-up that arrives later in the old shape (an old
 * set-up file, command pack or profile, or an animation's id typed into an alert's rule) is moved the same way as it comes in.
 *
 * Deleting an animation: every other rule that plays it (a command, a reward, a timed message, a rule of the streamer's own)
 * loses that step and keeps the rest, every pick of it goes, so those alerts play the theme's own again, and then the file goes.
 */
import {
  alertOneKey,
  animationHasCard,
  animationKeptForProfiles,
  BASE_FOLDER,
  builtInAnimation,
  builtInSound,
  OVERLAY_THEMES,
  type ActionNode,
  type AnimationEntry,
  type AnimationFolder,
  type AnimationRemoveChange,
  type AnimationRemoveResult,
  type AlertSetSlot,
  type OwnTheme,
  type ThemeAlert,
  type ThemeAlerts as ThemeAlertsList,
  type ThemePickKey,
  type ThemePicks,
} from "@showsteward/protocol";
import { settleAlert, type AlertInThemes, type AlertPlayStep, type Alerts } from "../alerts/index.js";
import { soundOf, type AnimationLibrary } from "../animations/index.js";
import { rulesArea, type Rule, type RuleStore } from "../engine/index.js";
import {
  findAnimation,
  overlayLayoutArea,
  overlayThemeArea,
  ownThemesArea,
  playingNow,
  themePlays,
  withPicks,
  type AnimationLookups,
} from "../overlay/index.js";
import type { Logger } from "../ports/index.js";
import { profilesArea } from "../profiles/index.js";
import { interpret, type AreaDefinition, type Settings, type SettingsDocument, type SettingsFileSystem } from "../settings/index.js";
import { isFromBefore, moveSetUp, type OldSet, type SetUp } from "./move.js";
import { firstPlay, playsAnimation, withoutAnimation } from "./steps.js";

/** Every message is plain words a streamer can read. */
export class ThemeAlertsError extends Error {
  readonly code: "invalid" | "not-found" | "built-in" | "in-use" | "moving" | "write-failed";
  constructor(code: ThemeAlertsError["code"], message: string) {
    super(message);
    this.name = "ThemeAlertsError";
    this.code = code;
  }
}

export const BEFORE_THE_MOVE = "Before alerts moved into themes";

export interface ThemeAlertsDeps {
  settings: Settings;
  rules: Pick<RuleStore, "list" | "update" | "updateMany" | "subscribe">;
  alerts: Pick<Alerts, "steps">;
  library: Pick<AnimationLibrary, "list" | "get" | "openedAt" | "has" | "isRead" | "inFolder" | "move" | "remove" | "rename" | "profilesUsing" | "subscribe">;
  lookups: AnimationLookups;
  fs: Pick<SettingsFileSystem, "readText" | "rename" | "remove">;
  /** The streamer's alert sets from before (`<data>/animation-sets.json`). */
  setsFile: string;
  /** A whole backup, named by these words. Throws, in words, when it can't be made. */
  backup: (before: string) => Promise<unknown>;
  /** Asked once at each start, before anything is moved. */
  starting?: () => Promise<void>;
  /** The move is about to change these alerts' rules, though nothing they do: a record of how an import left them follows. */
  moving?: (changed: readonly { readonly before: Rule; readonly after: Rule }[]) => Promise<void>;
  logger: Logger;
}

export interface ThemeAlerts {
  /** Once the animations are read: moves a set-up from before decision 92. It works in the background; `settled` waits for it. */
  start(): void;
  settled(): Promise<void>;
  /** S-O84: what every alert and variation plays in a theme. */
  list(theme: string): ThemeAlertsList;
  /** Plays this animation for that alert in that theme only; null goes back to the theme's own. */
  pick(theme: string, key: ThemePickKey, animation: string | null): Promise<ThemeAlertsList>;
  /** What the theme on stream plays (AnimationLookups.themeAnimation). */
  plays(slot: AlertSetSlot, key: ThemePickKey | null): string;
  /** What one step of a rule plays now. */
  stepPlays(rule: string, params: Record<string, unknown>): string | null;
  /** All that each alert plays in a theme, its variations too, by the alert's id: for telling whether that is another. */
  alertsIn(theme: string): ReadonlyMap<string, string>;
  /** The animation each alert itself plays in a theme, by the alert's id. */
  mainIn(theme: string): ReadonlyMap<string, string>;
  /** The alerts other themes than the one on stream picked an animation for: "Raid in Cosy". */
  pickUses(): { animation: string; name: string }[];
  /** Keeps what alerts from before name as picks in the theme in use, before their rules are written over. */
  keepNamed(steps: readonly AlertPlayStep[]): Promise<void>;
  /** S-O85 "Delete". */
  removeAnimation(id: string): Promise<AnimationRemoveResult>;
  renameAnimation(id: string, name: string): Promise<AnimationEntry>;
  moveAnimation(id: string, folder: AnimationFolder): Promise<AnimationEntry>;
  /** The folder a new animation is asked for in, checked. */
  folder(folder: AnimationFolder | undefined): AnimationFolder | undefined;
  /** Told which theme's list is another than when it was last asked for. */
  subscribe(listener: (theme: string) => void): () => void;
  /** What Diagnostics says while the move waits. */
  problems(): string[];
  stop(): Promise<void>;
}

const EMPTY: ActionNode = { type: "sequence", steps: [], stopOnError: false };
const SETS_FORMAT = "showsteward-animation-sets";
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The sets in the file; null when it isn't a sets file. */
function oldSets(text: string): OldSet[] | null {
  try {
    const raw = JSON.parse(text) as { format?: unknown; sets?: unknown } | null;
    if (raw?.format !== SETS_FORMAT || !Array.isArray(raw.sets)) return null;
    return raw.sets.flatMap((set: { id?: unknown; members?: unknown } | null): OldSet[] => {
      if (typeof set?.id !== "string" || typeof set.members !== "object" || set.members === null) return [];
      const members = Object.entries(set.members).filter((m): m is [string, string] => typeof m[1] === "string");
      return [{ id: set.id, members: Object.fromEntries(members) }];
    });
  } catch {
    return null;
  }
}

export function createThemeAlerts(deps: ThemeAlertsDeps): ThemeAlerts {
  const { settings, rules, library } = deps;
  const log = deps.logger.child("theme-alerts");
  const theme = () => settings.get(overlayThemeArea);
  const own = (): readonly OwnTheme[] => settings.get(ownThemesArea).themes;
  const isThere = (id: string): boolean => builtInAnimation(id) !== undefined || library.openedAt(id) !== null;
  const nameOf = (id: string): string | null => findAnimation(id, deps.lookups)?.entry.name.slice(0, 80) ?? null;
  const themeName = (id: string): string | null => OVERLAY_THEMES.find((t) => t.id === id)?.name ?? own().find((t) => t.id === id)?.name ?? null;

  function mustBeTheme(id: string): void {
    if (themeName(id) === null) throw new ThemeAlertsError("not-found", "That theme is not there any more.");
  }

  // ---- What a theme plays ----

  const stepIn = (on: string, step: AlertInThemes): string => step.named ?? themePlays(theme(), own(), { theme: on, slot: step.slot, key: step.key }, isThere);

  function rowOf(on: string, step: AlertInThemes): ThemeAlert {
    const now = theme();
    const pick = now.picks[on]?.[step.key] ?? null;
    const ownOne = themePlays(now, own(), { theme: on, slot: step.slot, key: null }, isThere);
    const plays = themePlays(now, own(), { theme: on, slot: step.slot, key: step.key }, isThere);
    const found = findAnimation(plays, deps.lookups);
    const { sound: chosen, duration } = step.form ?? { sound: { source: "animation" as const }, duration: { mode: "animation" as const } };
    const itsSound = found?.document ? soundOf(found.document) : found?.entry.sound && builtInSound(found.entry.sound)?.name;
    const sound =
      chosen.source === "library"
        ? builtInSound(chosen.id)?.name
        : chosen.source === "file"
          ? deps.lookups.soundFiles?.(chosen.asset)?.name
          : chosen.source === "animation"
            ? itsSound
            : null;
    const html = own().find((t) => t.id === on)?.ones?.alerts;
    return {
      key: step.key,
      alert: step.alert,
      variation: step.variation,
      label: step.label,
      enabled: step.enabled,
      slot: step.slot,
      own: ownOne,
      pick,
      pickGone: pick !== null && !isThere(pick),
      name: (found?.entry.name ?? plays).slice(0, 80),
      durationMs: duration.mode === "fixed" && found?.entry.lengthAdjustable !== false ? duration.ms : (found?.entry.durationMs ?? 1),
      sound: sound?.slice(0, 80) || null,
      ownSound: chosen.source !== "animation",
      hasCard: found !== undefined && animationHasCard(found.entry),
      ownHtml: html?.[alertOneKey(step.alert, step.variation)] !== undefined,
    };
  }

  /** The lists asked for, as they were then, so that a window is told only when one is another. */
  const asked = new Map<string, string>();
  const listeners = new Set<(theme: string) => void>();
  function list(on: string): ThemeAlertsList {
    mustBeTheme(on);
    const answer: ThemeAlertsList = {
      theme: on,
      alerts: deps.alerts
        .steps()
        .slice(0, 1000)
        .map((step) => rowOf(on, step)),
    };
    asked.set(on, JSON.stringify(answer));
    return answer;
  }
  /** Another theme in use changes what every window shows of the alerts, though no theme's own list is another. */
  let used = "";
  function usedNow(): void {
    const now = theme().theme;
    if (now === used) return;
    used = now;
    for (const listener of listeners) listener(now);
  }
  let looking = false;
  /** One look for everything that changed in the same turn. */
  function changed(): void {
    if (looking || asked.size === 0) return;
    looking = true;
    queueMicrotask(() => {
      looking = false;
      for (const [on, before] of [...asked]) {
        if (themeName(on) === null) {
          asked.delete(on);
          continue;
        }
        list(on);
        if (asked.get(on) === before) continue;
        for (const listener of listeners) listener(on);
      }
    });
  }

  async function savePicks(on: string, change: (picks: ThemePicks) => ThemePicks): Promise<void> {
    const before = theme().picks[on] ?? {};
    const picks = change(before);
    if (JSON.stringify(picks) !== JSON.stringify(before)) await settings.update(overlayThemeArea, (t) => withPicks(t, on, picks));
  }

  async function keepNamed(steps: readonly AlertPlayStep[]): Promise<void> {
    const on = theme().theme;
    await savePicks(on, (picks) => {
      const next = { ...picks };
      for (const { key, slot, named } of steps) {
        if (named === null) continue;
        if (named === themePlays(theme(), own(), { slot, key: null }, isThere)) delete next[key];
        else next[key] = named;
      }
      return next;
    });
  }

  // ---- The move ----

  type Moving = "not-yet" | "under-way" | "done" | { failed: string };
  let move: Moving = "not-yet";
  let stopped = false;
  let queue: Promise<void> = Promise.resolve();
  const offs: (() => void)[] = [];

  const AREAS = [rulesArea, overlayThemeArea, ownThemesArea, overlayLayoutArea, profilesArea];
  const canRead = (): boolean => AREAS.every((area) => !["unreadable", "too-new"].includes(settings.status(area).state));
  const live = (): SetUp => ({ rules: rules.list(), theme: theme(), own: settings.get(ownThemesArea), overlay: settings.get(overlayLayoutArea) });

  /** The set-up in use. Every step looks again at what is there, as a window or another profile can come in between. */
  async function moveLive(sets: readonly OldSet[], first: boolean, last: () => Promise<void>): Promise<void> {
    for (let tries = 0; tries < 5 && !stopped && (first || isFromBefore(live())); tries++) {
      const before = live();
      const picked = moveSetUp(before, sets, first);
      await settings.set(overlayThemeArea, { ...(picked.theme ?? before.theme), moving: true });
      const now = live();
      if (!now.theme.moving) continue; // Another profile is in use now.
      const missed = now.rules
        .flatMap((rule) => settleAlert(rule).steps)
        .filter(
          (s) =>
            s.named !== null &&
            s.named !== now.theme.picks[now.theme.theme]?.[s.key] &&
            s.named !== themePlays(now.theme, own(), { slot: s.slot, key: null }, isThere),
        );
      if (missed.length > 0) await keepNamed(missed);
      if (!theme().moving) continue;
      const settledRules = moveSetUp(live(), sets, first).rules;
      if (settledRules.length > 0) {
        const here = new Map(rules.list().map((r) => [r.id, r]));
        await Promise.all([
          rules.updateMany(settledRules),
          deps.moving?.(settledRules.map(({ id, actions }) => ({ before: here.get(id)!, after: { ...here.get(id)!, actions } }))),
        ]);
      }
      if (!theme().moving) continue;
      if (settings.get(ownThemesArea).cameWith !== undefined) await settings.update(ownThemesArea, ({ cameWith: _cameWith, ...rest }) => rest);
      await last();
      await settings.update(overlayThemeArea, ({ moving: _moving, ...rest }) => rest);
      return;
    }
  }

  function readStored(setUp: Readonly<Record<string, SettingsDocument>>): SetUp | null {
    const read = <T>(area: AreaDefinition<T>): T | null => {
      const doc = setUp[area.name];
      if (!doc) return area.defaults;
      const found = interpret(area, JSON.stringify(doc));
      return found.kind === "ok" ? found.value : null;
    };
    const [rulesHere, themeHere, ownHere, overlay] = [read(rulesArea), read(overlayThemeArea), read(ownThemesArea), read(overlayLayoutArea)];
    return rulesHere && themeHere && ownHere && overlay ? { rules: rulesHere.rules, theme: themeHere, own: ownHere, overlay } : null;
  }

  /** One stored profile's set-up; the same object back when nothing in it is from before. */
  function movedProfile(setUp: Readonly<Record<string, SettingsDocument>>, sets: readonly OldSet[]): Readonly<Record<string, SettingsDocument>> {
    const read = readStored(setUp);
    if (!read || !isFromBefore(read)) return setUp;
    const moved = moveSetUp(read, sets);
    const actions = new Map(moved.rules.map((r) => [r.id, r.actions]));
    const { moving: _moving, ...themeNow } = moved.theme ?? read.theme;
    return {
      ...setUp,
      [rulesArea.name]: {
        schemaVersion: rulesArea.version,
        data: { rules: read.rules.map((r) => ({ ...r, actions: actions.get(r.id) ?? r.actions })) },
      },
      [overlayThemeArea.name]: { schemaVersion: overlayThemeArea.version, data: themeNow },
      [ownThemesArea.name]: { schemaVersion: ownThemesArea.version, data: moved.own ?? read.own },
    };
  }

  /** Every profile not in use, in one write. */
  async function moveProfiles(sets: readonly OldSet[]): Promise<void> {
    const { stored } = settings.get(profilesArea);
    const next = Object.fromEntries(Object.entries(stored).map(([id, setUp]) => [id, movedProfile(setUp, sets)]));
    if (Object.keys(stored).some((id) => next[id] !== stored[id])) await settings.update(profilesArea, (p) => ({ ...p, stored: next }));
  }

  /** The animations of the streamer's sets go with the theme that picks them: the one in use first, then the others, then other profiles'. */
  async function fillFolders(sets: readonly OldSet[]): Promise<void> {
    const setUps = [theme(), ...Object.values(settings.get(profilesArea).stored).flatMap((s) => readStored(s)?.theme ?? [])];
    const picking = setUps.flatMap((t) =>
      [t.theme, ...Object.keys(t.picks).filter((id) => id !== t.theme)].map((id) => ({ id, picks: Object.values(t.picks[id] ?? {}) })),
    );
    for (const animation of new Set(sets.flatMap((s) => Object.values(s.members)))) {
      const folder = picking.find((t) => t.picks.includes(animation))?.id;
      if (folder && library.inFolder(BASE_FOLDER).includes(animation)) await library.move(animation, folder);
    }
  }

  /** The sets' file: its sets; "none" when there is no file; null when it can't be read now. */
  async function readSets(): Promise<OldSet[] | "none" | null> {
    let text: string | null;
    try {
      text = await deps.fs.readText(deps.setsFile);
    } catch (err) {
      log.error("the alert sets from before could not be read", { error: messageOf(err) });
      return null;
    }
    if (text === null) return "none";
    const sets = oldSets(text);
    if (sets) return sets;
    log.warn("the alert sets from before are damaged, so their file is kept aside");
    return deps.fs.rename(deps.setsFile, `${deps.setsFile}.unreadable`).then(
      () => "none" as const,
      () => null,
    );
  }

  async function moveOnce(): Promise<void> {
    const wait = (why: string): void => {
      move = { failed: why };
      log.warn("the alerts are not moved into the themes yet", { why });
    };
    if (!canRead() || !library.isRead()) return wait("part of your settings or animations could not be read");
    const found = await readSets();
    if (found === null) return wait("your alert sets could not be read");
    const sets = found === "none" ? [] : found;
    await deps.starting?.();
    const stored = Object.values(settings.get(profilesArea).stored).flatMap((s) => readStored(s) ?? []);
    if (found !== "none" || isFromBefore(live()) || stored.some(isFromBefore)) {
      if (!theme().moving) {
        try {
          await deps.backup(BEFORE_THE_MOVE);
        } catch (err) {
          return wait(`a backup could not be made first (${messageOf(err).replace(/\.$/, "")})`);
        }
      }
      if (stopped) return;
      try {
        await moveLive(sets, true, async () => {
          await moveProfiles(sets);
          await fillFolders(sets);
          if (found !== "none") await deps.fs.remove(deps.setsFile);
        });
      } catch (err) {
        return wait(messageOf(err).replace(/\.$/, ""));
      }
      if (stopped) return;
      log.info("the alerts are moved into the themes", { sets: sets.length, profiles: stored.length });
    }
    move = "done";
  }

  /** What came in since: from before, or an alert's rule changed so that its slots or its variations' numbers are not right. */
  async function settle(): Promise<void> {
    if (stopped || !canRead()) return;
    if (move === "done") {
      if (isFromBefore(live())) await moveLive([], false, () => Promise.resolve());
      await moveProfiles([]);
    }
    const repaired = rules.list().flatMap((rule) => {
      const { actions, steps } = settleAlert(rule);
      return actions !== rule.actions && steps.every((s) => s.named === null) ? [{ id: rule.id, actions }] : [];
    });
    if (repaired.length > 0) await rules.updateMany(repaired);
  }
  let settling = false;
  function settleSoon(): void {
    if (settling || stopped || move === "not-yet") return;
    settling = true;
    queue = queue.then(async () => {
      settling = false;
      await settle().catch((err: unknown) => log.warn("an alert could not be put right", { error: messageOf(err) }));
    });
  }

  // ---- The streamer's own animations ----

  function mayChange(): void {
    if (move === "done") return;
    if (typeof move === "object")
      throw new ThemeAlertsError("moving", "Your alerts haven't been moved into your themes yet. Restart ShowSteward to try again, then do this.");
    throw new ThemeAlertsError("moving", "ShowSteward is still moving your alerts into your themes. Try again in a moment.");
  }

  /** Takes an animation out of everything that plays it. Says what changed. */
  async function forget(id: string): Promise<AnimationRemoveChange[]> {
    const changes: AnimationRemoveChange[] = [];
    for (const rule of rules.list()) {
      if (!playsAnimation(rule.actions, id)) continue;
      const saved = await rules.update(rule.id, { actions: withoutAnimation(rule.actions, id) ?? EMPTY });
      const left = firstPlay(saved.actions);
      changes.push({
        kind: rule.kind,
        name: rule.name.slice(0, 120),
        now: left === null ? null : nameOf(playingNow({ animation: left, durationMs: null }, rule.id, deps.lookups).animation),
      });
    }
    const steps = deps.alerts.steps();
    for (const [on, picks] of Object.entries(theme().picks)) {
      const keys = Object.keys(picks).filter((key) => picks[key] === id);
      if (keys.length === 0) continue;
      await savePicks(on, (now) => Object.fromEntries(Object.entries(now).filter(([, animation]) => animation !== id)));
      const name = themeName(on);
      for (const step of steps) {
        if (!keys.includes(step.key)) continue;
        const now = themePlays(theme(), own(), { theme: on, slot: step.slot, key: step.key }, isThere);
        changes.push({ kind: "alert", name: step.label.slice(0, 120), ...(name === null ? {} : { theme: name.slice(0, 80) }), now: nameOf(now) });
      }
    }
    return changes;
  }

  function folder(asked: AnimationFolder | undefined): AnimationFolder | undefined {
    if (asked !== undefined && asked !== BASE_FOLDER && themeName(asked) === null)
      throw new ThemeAlertsError("not-found", "That folder is not there any more. Choose another.");
    return asked;
  }

  const playsNow = (slot: AlertSetSlot, key: ThemePickKey | null): string => themePlays(theme(), own(), { slot, key }, isThere);

  return {
    start() {
      if (move !== "not-yet") return;
      move = "under-way";
      queue = queue
        .then(moveOnce)
        .catch((err: unknown) => {
          move = { failed: messageOf(err) };
          log.error("the alerts could not be moved into the themes", { error: messageOf(err) });
        })
        .then(settleSoon);
      used = theme().theme;
      offs.push(
        rules.subscribe(() => (settleSoon(), changed())),
        settings.subscribe(profilesArea, settleSoon),
        settings.onReplaced(settleSoon),
        settings.subscribe(overlayThemeArea, () => (settleSoon(), changed(), usedNow())),
        settings.subscribe(ownThemesArea, () => (settleSoon(), changed())),
        library.subscribe(changed),
      );
    },
    async settled() {
      for (let last: Promise<void> | null = null; last !== queue;) await (last = queue);
    },

    list,
    async pick(on, key, animation) {
      mustBeTheme(on);
      const step = deps.alerts.steps().find((s) => s.key === key);
      if (!step) throw new ThemeAlertsError("not-found", "That alert is not there any more.");
      if (animation !== null && !isThere(animation)) throw new ThemeAlertsError("not-found", "That animation is not there any more. Pick another.");
      if (move === "under-way") mayChange();
      if (step.named !== null) {
        const rule = rules.list().find((r) => r.id === step.alert);
        const settledRule = rule && settleAlert(rule);
        if (rule && settledRule) {
          await keepNamed(settledRule.steps);
          await rules.update(rule.id, { actions: settledRule.actions });
        }
      }
      const its = themePlays(theme(), own(), { theme: on, slot: step.slot, key: null }, isThere);
      await savePicks(on, ({ [key]: _had, ...others }) => (animation === null || animation === its ? others : { ...others, [key]: animation }));
      return list(on);
    },

    plays: playsNow,
    stepPlays(rule, params) {
      if (typeof params.animation !== "string") return null;
      const variation = typeof params.variation === "number" ? params.variation : undefined;
      return playingNow({ animation: params.animation, durationMs: null, variation }, rule, { ...deps.lookups, themeAnimation: playsNow }).animation;
    },
    alertsIn(on) {
      const out = new Map<string, string>();
      for (const step of deps.alerts.steps()) out.set(step.alert, `${out.get(step.alert) ?? ""} ${stepIn(on, step)}`);
      return out;
    },
    mainIn: (on) => new Map(deps.alerts.steps().flatMap((step) => (step.variation === null ? [[step.alert, stepIn(on, step)] as const] : []))),
    pickUses() {
      const now = theme();
      const steps = deps.alerts.steps();
      return Object.entries(now.picks).flatMap(([on, picks]) => {
        const name = on === now.theme ? null : themeName(on);
        return name === null ? [] : steps.flatMap((s) => (picks[s.key] === undefined ? [] : [{ animation: picks[s.key]!, name: `${s.label} in ${name}` }]));
      });
    },
    keepNamed,

    async removeAnimation(id) {
      if (builtInAnimation(id)) throw new ThemeAlertsError("built-in", "Built-in animations cannot be deleted.");
      library.get(id); // not-found, in the library's words
      mayChange();
      // A profile not in use plays it: nothing here can move it off (lesson 25). Refused before anything changes.
      const profiles = library.profilesUsing(id);
      if (profiles.length > 0) throw new ThemeAlertsError("in-use", animationKeptForProfiles(profiles));
      let changes: AnimationRemoveChange[];
      try {
        changes = await forget(id);
      } catch (err) {
        log.error("something could not be moved off an animation", { animation: id, error: messageOf(err) });
        throw new ThemeAlertsError("write-failed", `The animation was not deleted, because something that plays it could not be changed: ${messageOf(err)}`);
      }
      await library.remove(id);
      log.info("animation deleted", { id, changed: changes.length });
      return { id, changed: changes.slice(0, 200) };
    },
    async renameAnimation(id, name) {
      if (builtInAnimation(id)) throw new ThemeAlertsError("built-in", "Built-in animations cannot be renamed. Duplicate one to make a copy of your own.");
      return library.rename(id, name);
    },
    async moveAnimation(id, to) {
      if (builtInAnimation(id)) throw new ThemeAlertsError("built-in", "Built-in animations stay in their folder. Duplicate one to make a copy of your own.");
      folder(to);
      if (move === "under-way") mayChange();
      return library.move(id, to);
    },
    folder,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    problems: () =>
      typeof move === "object"
        ? [`your alerts are not moved into your themes yet, because ${move.failed}; they play as they did, and ShowSteward tries again when it next starts`]
        : [],
    async stop() {
      stopped = true;
      for (const off of offs.splice(0)) off();
      await queue;
    },
  };
}
