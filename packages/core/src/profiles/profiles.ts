/**
 * S-02 Profiles (protocol profiles.ts): "A profile is a complete set-up: alerts, commands, overlays, layouts and
 * hotkeys. Handy if you run two kinds of stream. Your Twitch sign-in and music library are shared between them."
 *
 * The profile in use is what the settings hold (PROFILE_AREAS); every other profile's set-up is kept in the settings
 * area "profiles". So nothing else in the Core knows about profiles: using another one replaces those areas whole, as
 * an import does, and every part hears it through its own area (the rules reload, hotkeys are registered again, the
 * overlay is sent again, decks and the dashboard follow).
 *
 * Using another profile (`use`), in this order:
 * 1. Refused, with plain words, while a rehearsal runs, while a pack is being added (its commands would land in two
 *    profiles), or when part of the set-up can't be read just now.
 * 2. Asked about ("ask") while live, or while a running order, a giveaway, a heist or a backup runs, naming each thing
 *    the yes stops (lesson 99). The yes comes back with what it allowed; anything that started since is asked about.
 * 3. The settings check the other profile's set-up whole and back up each area it replaces ("pre-switch"); nothing has
 *    changed yet. What runs is looked at again, as the backups take a moment (lesson 18): something new is asked about.
 *    Then what the yes allowed is stopped, and the undo record is written: the set-up in use as it is by then is kept as
 *    its profile's, with `switching` (lesson 7). Only then are the areas replaced, and the record cleared.
 * 4. When ShowSteward starts and finds the record, the switch did not finish: the profile it came from is put back,
 *    and S-02 says so until the next start.
 *
 * No two profiles' layouts have the same address number (keepApart), so a source in OBS shows one profile's layout and
 * no other's. The scenes in OBS are brought to the new set-up's layouts by overlay/scene-layouts.ts (`behind`).
 */
import { randomUUID } from "node:crypto";
import {
  OVERLAY_THEMES,
  PROFILE_AREAS,
  PROFILE_LIMITS,
  profileNameSchema,
  settingsAreaLabel,
  type ProfileEntry,
  type ProfileRecord,
  type ProfilesResult,
  type ProfilesSettings,
  type ProfilesState,
  type ProfileStop,
} from "@showsteward/protocol";
import { assetsIn, type AssetUseOf } from "../assets/index.js";
import { ANIMATION_ACTION_NAME, groupsAndGamesWords, nextNumberOf, overlayLayoutArea, withOwnNumbers, type SavedOverlay } from "../overlay/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { interpret, type Settings, type SettingsDocument } from "../settings/index.js";
import { profilesArea } from "./area.js";

/** What is running now that using another profile would stop. */
export interface ProfilesRunning {
  live(): boolean;
  rehearsing(): boolean;
  /** The running order running or starting, by name; null when none. */
  show(): string | null;
  /** The giveaway open, with the words of what cancelling it gives back (giveawayCancelWords); null when none. */
  giveaway(): { name: string; cancel: string } | null;
  /** A heist is gathering its crew. */
  heist(): boolean;
  /** A scheduled backup is being made. */
  backup(): boolean;
  /** A command pack, animations or settings from another app are being added: they go into the set-up in use, part by part. */
  importing(): boolean;
}

/** How each is stopped once the question's yes allowed it. A refusal is thrown with plain words. */
export interface ProfilesStops {
  show(): void;
  giveaway(): Promise<void>;
  heist(): Promise<void>;
  backup(): Promise<void>;
}

export interface ProfilesDeps {
  settings: Settings;
  clock: Clock;
  logger: Logger;
  running: ProfilesRunning;
  stops: ProfilesStops;
  /**
   * Puts in the settings what a part of the set-up keeps back to save later (how often each rule ran). In the settings
   * before it first waits; resolves once saved.
   */
  flush: () => Promise<void>;
  newId?: () => string;
}

export interface Profiles {
  /** Right after the settings are opened: finishes a switch that did not (puts back the profile it came from). */
  start(): Promise<void>;
  stop(): void;
  state(): ProfilesState;
  subscribe(listener: (state: ProfilesState) => void): () => void;
  create(name: string): Promise<ProfilesResult>;
  rename(id: string, name: string): Promise<ProfilesResult>;
  use(id: string, allow: readonly ProfileStop[]): Promise<ProfilesResult>;
  remove(id: string): Promise<ProfilesResult>;
  /** The set-up of a profile not in use, area by area; null for the one in use, whose set-up is the settings. Throws for one that isn't there. */
  setUpOf(id: string): Readonly<Record<string, SettingsDocument>> | null;
  /** A name no profile has yet: "Friday night", else "Friday night 2" and so on. */
  freeName(base: string): string;
  /** Why no profile can be added now (the most are kept), or null. */
  full(): string | null;
  /**
   * S-25: a set-up file's set-up comes in as a new profile. Its areas are already checked as an import checks them
   * (settings.readProfile); the parts of a set-up it doesn't hold are copied from the profile in use.
   */
  add(name: string, setUp: Readonly<Record<string, SettingsDocument>>): Promise<{ id: string; name: string }>;
  /** The streamer's files the profiles not in use use, so none is deleted from under them (lesson 25). */
  assetUses(): AssetUseOf[];
  /**
   * The animations the profiles not in use play, once per profile: what their alerts (and alert variations), commands,
   * rewards, timed messages and rules play, and every animation in an alert set of yours one of their themes uses
   * (`membersOf` gives a set's). So Animation Studio counts them as used and won't delete them (lesson 25).
   */
  animationUses(membersOf: (set: string) => readonly string[]): { animation: string; id: string; name: string }[];
}

/** A refusal with words for the streamer. */
export class ProfilesRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProfilesRefused";
  }
}

/** What runs now is not what the yes allowed: the question is asked again. */
class AskAgain extends Error {}

const REHEARSING = "End the rehearsal first: what it puts back when it ends belongs to the set-up in use.";
const IMPORTING = "Something is still being added to your set-up, such as a command pack or animations. Wait until it has finished, then try again.";
const STOPPED: Readonly<Record<Exclude<ProfileStop, "live">, string>> = {
  show: "the running order",
  giveaway: "the giveaway",
  heist: "the heist",
  backup: "the backup",
};

const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const STOP_ORDER: readonly ProfileStop[] = ["live", "show", "giveaway", "heist", "backup"];
/** A file of the streamer's own, as the media library names it (as app-pages' set-up files find them). */
const OWN_FILE = /[0-9a-f]{32}\.(?:png|jpg|webp|gif|svg|webm|mp4|mp3|ogg|wav|ttf|otf|woff2)/g;

/**
 * Every animation a stored set-up names, into `out`: an "overlay.animation" step anywhere in it (an alert and its
 * variations, a command, a reward, a timed message, a rule), and the members of an alert set of yours a theme of its
 * own uses (`ownSet`). Read whole, as each area's own version wrote it, so an older version's shape is read too.
 */
function animationsNamed(value: unknown, out: Set<string>, membersOf: (set: string) => readonly string[], depth = 0): void {
  if (depth > 64 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) animationsNamed(item, out, membersOf, depth + 1);
    return;
  }
  const o = value as Record<string, unknown>;
  if (o.action === ANIMATION_ACTION_NAME) {
    const animation = (o.params as { animation?: unknown } | null | undefined)?.animation;
    if (typeof animation === "string") out.add(animation);
  }
  if (typeof o.ownSet === "string") for (const member of membersOf(o.ownSet)) out.add(member);
  for (const item of Object.values(o)) animationsNamed(item, out, membersOf, depth + 1);
}

/** S-02's line for a profile: "14 commands", "9 alerts", "Marquee overlay", "2 layout groups", "3 games", from what its areas hold. */
export function setUpSummary(data: (area: string) => unknown): string[] {
  const out: string[] = [];
  const rules = (data("rules") as { rules?: unknown } | undefined)?.rules;
  if (Array.isArray(rules)) {
    const kinds = rules.map((r) => (r as { kind?: unknown } | null)?.kind);
    const commands = kinds.filter((k) => k === "command").length;
    const alerts = kinds.filter((k) => k === "alert").length;
    if (commands > 0) out.push(plural(commands, "command", "commands"));
    if (alerts > 0) out.push(plural(alerts, "alert", "alerts"));
  }
  const theme = (data("overlay-theme") as { theme?: unknown } | undefined)?.theme;
  if (typeof theme === "string") {
    const builtIn = OVERLAY_THEMES.find((t) => t.id === theme)?.name;
    const own = (data("overlay-own-themes") as { themes?: unknown } | undefined)?.themes;
    const mine = Array.isArray(own) ? (own.find((t) => (t as { id?: unknown } | null)?.id === theme) as { name?: unknown } | undefined)?.name : undefined;
    const name = builtIn ?? (typeof mine === "string" ? mine : null);
    if (name) out.push(`${name} overlay`.slice(0, 60));
  }
  out.push(...groupsAndGamesWords(data(overlayLayoutArea.name)));
  return out;
}

export function createProfiles(deps: ProfilesDeps): Profiles {
  const { settings } = deps;
  const log = deps.logger.child("profiles");
  const newId = deps.newId ?? ((): string => `p-${randomUUID().slice(0, 8)}`);
  const listeners = new Set<(state: ProfilesState) => void>();
  const offs: (() => void)[] = [];
  let switchingNow = false;
  let notice: string | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  /** One change at a time: a second press waits for the first. */
  function serial<T>(work: () => Promise<T>): Promise<T> {
    const run = chain.then(work, work);
    chain = run.catch(() => undefined);
    return run;
  }

  const current = (): ProfilesSettings => settings.get(profilesArea);
  const nameOf = (id: string): string => current().profiles.find((p) => p.id === id)?.name ?? "that profile";
  const known = (): string[] => settings.areaNames().filter((a) => PROFILE_AREAS.includes(a));

  /** The set-up in use, as each area's own version writes it. */
  function setUpNow(): Record<string, SettingsDocument> {
    return Object.fromEntries(settings.documents(known()).map((d) => [d.area, d.document]));
  }

  /** The same, with what is kept back to be saved later in it. */
  function setUpToKeep(): Record<string, SettingsDocument> {
    deps.flush().catch((err: unknown) => log.warn("what was waiting to be saved could not be saved yet", { error: words(err) }));
    return setUpNow();
  }

  /** Changes the profiles. When it can't be saved it is taken back, so a refusal is true: nothing changed. */
  async function save(change: (p: ProfilesSettings) => ProfilesSettings): Promise<void> {
    const before = current();
    try {
      await settings.update(profilesArea, change);
    } catch (err) {
      if (current() !== before) await settings.update(profilesArea, () => before).catch(() => undefined);
      throw err;
    }
  }

  /** A stored set-up's overlay, brought to this version; null when it has none, or one that can't be read (refused when it is used). */
  function overlayIn(setUp: Readonly<Record<string, SettingsDocument>> | undefined): SavedOverlay | null {
    const doc = setUp?.[overlayLayoutArea.name];
    if (!doc) return null;
    const read = interpret(overlayLayoutArea, JSON.stringify(doc));
    return read.kind === "ok" ? read.value : null;
  }
  const withOverlay = (setUp: Readonly<Record<string, SettingsDocument>>, overlay: SavedOverlay): Record<string, SettingsDocument> => ({
    ...setUp,
    [overlayLayoutArea.name]: { schemaVersion: overlayLayoutArea.version, data: overlay },
  });
  const overlayInUse = (): SavedOverlay | null => (known().includes(overlayLayoutArea.name) ? settings.get(overlayLayoutArea) : null);
  /** The overlays of the profiles not in use, less `except`'s. */
  const overlaysKept = (s: ProfilesSettings, except?: string): SavedOverlay[] =>
    Object.entries(s.stored).flatMap(([id, setUp]) => (id === except || id === s.inUse ? [] : (overlayIn(setUp) ?? [])));

  /** The set-ups kept, none with a layout whose address number is the one in use's or another's; the same object when none changes. */
  function apart(s: ProfilesSettings): ProfilesSettings {
    const using = overlayInUse();
    if (!using) return s;
    let stored = s.stored;
    const settled: SavedOverlay[] = [using];
    const waiting = Object.keys(stored).filter((id) => id !== s.inUse);
    // The highest number any of them has had, so a new one is new to them all.
    const highest = Math.max(...[using, ...overlaysKept(s)].map(nextNumberOf));
    for (const id of waiting) {
      const overlay = overlayIn(stored[id]);
      if (!overlay) continue;
      const last = settled.length - 1;
      const own = withOwnNumbers(overlay, [...settled.slice(0, last), { ...settled[last]!, nextNumber: Math.max(highest, ...settled.map(nextNumberOf)) }]);
      if (own !== overlay) stored = { ...stored, [id]: withOverlay(stored[id]!, own) };
      settled.push(own);
    }
    return stored === s.stored ? s : { ...s, stored };
  }

  /** Every profile's layouts have numbers of their own, and the next layout made gets one no profile has had. Never throws. */
  async function keepApart(): Promise<void> {
    try {
      const s = current();
      if (apart(s) !== s) await settings.update(profilesArea, apart);
      const using = overlayInUse();
      if (!using) return;
      const next = Math.min(9999, Math.max(0, ...overlaysKept(current()).map(nextNumberOf)));
      if (next > nextNumberOf(using)) await settings.update(overlayLayoutArea, (o) => ({ ...o, nextNumber: next }));
    } catch (err) {
      log.warn("the profiles' layout numbers could not be saved yet", { error: words(err) });
    }
  }

  /** Why no profile can be made or used until ShowSteward is opened again, or null: the settings hold half of a switch, which is nobody's set-up. */
  function unfinished(): string | null {
    const { switching } = current();
    return switching
      ? `ShowSteward closed while switching to ${nameOf(switching.to)}, and ${nameOf(switching.from)} couldn't be put back. Quit ShowSteward and open it again first: it tries again as it starts.`
      : null;
  }

  /** Why the set-up in use can't be kept or replaced just now, or null. */
  function setUpProblem(): string | null {
    const unread = known().filter((a) => settings.status(a).state === "unreadable");
    if (unread.length > 0)
      return `ShowSteward couldn't read part of your set-up just now (${unread.map(settingsAreaLabel).join(", ")}). It keeps trying: try again in a moment.`;
    const newer = known().filter((a) => settings.status(a).state === "too-new");
    if (newer.length > 0) return `Part of your set-up was saved by a newer ShowSteward (${newer.map(settingsAreaLabel).join(", ")}). Update ShowSteward first.`;
    return null;
  }

  function state(): ProfilesState {
    const s = current();
    const names = new Set(settings.areaNames());
    const live = (area: string): unknown => (names.has(area) ? settings.get(area) : undefined);
    const profiles: ProfileEntry[] = s.profiles.map((p) => {
      const inUse = p.id === s.inUse;
      const stored = s.stored[p.id];
      const summary = inUse ? setUpSummary(live) : stored ? setUpSummary((area) => stored[area]?.data) : [];
      return { id: p.id, name: p.name, inUse, summary, readable: inUse || stored !== undefined };
    });
    return { profiles, inUse: s.inUse, switching: switchingNow, notice };
  }

  function tell(): void {
    const s = state();
    for (const listener of [...listeners]) {
      try {
        listener(s);
      } catch (err) {
        log.warn("a profiles listener failed", { error: words(err) });
      }
    }
  }

  const done = (message: string): ProfilesResult => ({ outcome: "done", state: state(), message });
  const refused = (reason: string): ProfilesResult => ({ outcome: "refused", state: state(), reason });

  /** A name as the streamer typed it, or why it can't be one. */
  function checkName(name: string, except: string | null): { ok: true; name: string } | { ok: false; reason: string } {
    const parsed = profileNameSchema.safeParse(name);
    if (!parsed.success) return { ok: false, reason: parsed.error.issues[0]?.message ?? "That name can't be used." };
    const taken = current().profiles.some((p) => p.id !== except && p.name.toLowerCase() === parsed.data.toLowerCase());
    if (taken) return { ok: false, reason: `There is a profile called ${parsed.data} already. Choose another name.` };
    return { ok: true, name: parsed.data };
  }

  function full(): string | null {
    return current().profiles.length >= PROFILE_LIMITS.profiles
      ? `You can keep up to ${PROFILE_LIMITS.profiles} profiles. Delete one you don't use first.`
      : null;
  }

  /** What runs now that the switch would stop, each with its sentence for the question. */
  function running(): { stop: ProfileStop; says: string }[] {
    const r = deps.running;
    const out: { stop: ProfileStop; says: string }[] = [];
    if (r.live()) out.push({ stop: "live", says: "You're live, so viewers see the change at once." });
    const show = r.show();
    if (show !== null) out.push({ stop: "show", says: `The running order ${show} stops.` });
    const giveaway = r.giveaway();
    if (giveaway) out.push({ stop: "giveaway", says: `The giveaway ${giveaway.name} is cancelled. ${giveaway.cancel}` });
    if (r.heist()) out.push({ stop: "heist", says: "The heist is called off, and everyone's bets go back." });
    if (r.backup()) out.push({ stop: "backup", says: "The backup being made now stops. The next one is made as planned." });
    return out.sort((a, b) => STOP_ORDER.indexOf(a.stop) - STOP_ORDER.indexOf(b.stop));
  }

  /** Stops them, noting each in `stopped` once it has. */
  async function stopThem(stops: readonly ProfileStop[], stopped: ProfileStop[]): Promise<void> {
    // The backup first, so it doesn't carry on with half of anything; then what pays people back; the show last.
    for (const stop of ["backup", "heist", "giveaway", "show"] as const) {
      if (!stops.includes(stop)) continue;
      await deps.stops[stop]();
      stopped.push(stop);
    }
  }

  /** What no yes allows: it has to end first. Null when nothing does. */
  const busy = (): string | null => (deps.running.rehearsing() ? REHEARSING : deps.running.importing() ? IMPORTING : null);

  /** Throws when the switch can't go on as it was allowed: a rehearsal or an import has started, or something not in `allow` runs. */
  function stillAllowed(allow: readonly ProfileStop[]): void {
    const why = busy();
    if (why !== null) throw new ProfilesRefused(why);
    if (running().some((r) => !allow.includes(r.stop))) throw new AskAgain();
  }

  /** Replaces the set-up with `to`'s, writing the undo record first. Throws, with nothing changed, when it can't. */
  async function switchTo(
    from: string,
    to: string,
    setUp: Readonly<Record<string, SettingsDocument>>,
    allow: readonly ProfileStop[],
    stopped: ProfileStop[],
  ): Promise<void> {
    const using = overlayInUse();
    const theirs = overlayIn(setUp);
    let incoming = setUp;
    if (using && theirs) {
      // However a number came to be in both (a backup put back), the one coming in gives way.
      const others = [using, ...overlaysKept(current(), to)];
      const own = withOwnNumbers(theirs, others);
      incoming = withOverlay(setUp, { ...own, nextNumber: Math.min(9999, Math.max(...[own, ...others].map(nextNumberOf))) });
    }
    let outgoing: Record<string, SettingsDocument> | null = null;
    const at = deps.clock.now().getTime();
    const mark = { recorded: false };
    try {
      await settings.replaceAreas(Object.fromEntries(Object.entries(incoming).filter(([area]) => known().includes(area))), {
        reason: "pre-switch",
        before: async () => {
          // The backups took a moment: what runs is looked at again before anything is stopped (lesson 18).
          stillAllowed(allow);
          await stopThem(
            running().map((r) => r.stop),
            stopped,
          );
          // What was to stop has stopped; anything that runs by now started since.
          const live = allow.filter((stop) => stop === "live");
          stillAllowed(live);
          // The undo record, before the first change (lesson 7): the set-up in use as it is now, kept as its profile's.
          const before = current();
          const keep = setUpToKeep();
          await save((p) => ({ ...p, stored: { ...p.stored, [from]: keep }, switching: { from, to, at } }));
          try {
            stillAllowed(live);
          } catch (err) {
            await settings.update(profilesArea, () => before).catch(() => undefined);
            throw err;
          }
          // Whatever changed while the record was saved (a counter from chat) goes with the profile it belongs to too.
          outgoing = setUpToKeep();
          mark.recorded = true;
        },
      });
    } catch (err) {
      if (!mark.recorded) throw err; // Nothing changed.
      // The set-up changed in memory and some of it is not on disk yet: the settings keep trying to save it.
      log.warn("a profile switch could not save everything yet", { error: words(err) });
    }
    await settings
      .update(profilesArea, (p) => {
        const { [to]: _now, ...rest } = p.stored;
        return { ...p, inUse: to, stored: { ...rest, ...(outgoing ? { [from]: outgoing } : {}) }, switching: null };
      })
      .catch((err: unknown) => log.warn("the profile in use could not be saved yet", { error: words(err) }));
    await keepApart();
  }

  const profiles: Profiles = {
    async start() {
      offs.push(
        settings.subscribe(profilesArea, () => tell()),
        // S-02's line for the profile in use follows its commands, alerts and theme.
        ...["rules", "overlay-theme", "overlay-own-themes"].filter((a) => settings.areaNames().includes(a)).map((a) => settings.subscribe(a, () => tell())),
      );
      if (settings.areaNames().includes(overlayLayoutArea.name)) {
        // And its layout groups and games; what else changes in the overlay, as often as a drag, is no part of the line.
        let said = groupsAndGamesWords(settings.get(overlayLayoutArea)).join();
        offs.push(
          settings.subscribe(overlayLayoutArea, (overlay) => {
            const now = groupsAndGamesWords(overlay).join();
            if (now === said) return;
            said = now;
            tell();
          }),
        );
      }
      const s = current();
      if (s.switching) {
        const { from, to } = s.switching;
        const back = s.stored[from];
        const fromName = nameOf(from);
        const toName = nameOf(to);
        if (back) {
          let putBack = false;
          try {
            await settings
              .replaceAreas(Object.fromEntries(Object.entries(back).filter(([area]) => known().includes(area))), {
                reason: "pre-switch",
                before: () => {
                  putBack = true;
                  return Promise.resolve();
                },
              })
              .catch((err: unknown) => {
                // Back, but not all of it on disk yet: the settings keep trying to save it.
                if (!putBack) throw err;
                log.warn("the profile put back could not all be saved yet", { error: words(err) });
              });
            await settings.update(profilesArea, (p) => {
              const { [from]: _back, ...rest } = p.stored;
              return { ...p, inUse: from, stored: rest, switching: null };
            });
            notice = `ShowSteward closed while switching to ${toName}, so ${fromName} is in use, as it was before.`;
            log.warn("a profile switch had not finished; the profile it came from is back", { from, to });
          } catch (err) {
            notice = `ShowSteward closed while switching to ${toName}, and ${fromName} couldn't be put back: ${words(err)}`;
            log.error("a profile switch had not finished, and the profile it came from could not be put back", { from, to, error: words(err) });
          }
        } else {
          await settings.update(profilesArea, (p) => ({ ...p, switching: null })).catch(() => undefined);
        }
      }
      // The one in use is the settings; a stale copy of it, or of a profile no longer listed, goes.
      const now = current();
      const stale = Object.keys(now.stored).filter((id) => id === now.inUse || !now.profiles.some((p) => p.id === id));
      if (stale.length > 0 && !now.switching) {
        await settings
          .update(profilesArea, (p) => ({ ...p, stored: Object.fromEntries(Object.entries(p.stored).filter(([id]) => !stale.includes(id))) }))
          .catch((err: unknown) => log.warn("old profile copies could not be tidied", { error: words(err) }));
      }
      // Profiles kept before their layouts had numbers of their own.
      if (!current().switching) await keepApart();
      tell();
    },

    stop() {
      for (const off of offs.splice(0)) off();
    },

    state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    create: (name) =>
      serial(async () => {
        const checked = checkName(name, null);
        if (!checked.ok) return refused(checked.reason);
        const limit = full();
        if (limit) return refused(limit);
        // Half of what is being added would be in each.
        const problem = (deps.running.importing() ? IMPORTING : null) ?? unfinished() ?? setUpProblem();
        if (problem) return refused(problem);
        const outgoing = setUpToKeep();
        const record: ProfileRecord = { id: newId(), name: checked.name, createdAt: deps.clock.now().getTime() };
        try {
          // The copy is the set-up in use already, so nothing on stream changes: the one it came from keeps its set-up.
          // Its layouts get address numbers of their own; the ones in OBS stay with the set-up in use.
          await save((p) => apart({ ...p, profiles: [...p.profiles, record], inUse: record.id, stored: { ...p.stored, [p.inUse]: outgoing } }));
        } catch (err) {
          return refused(`The profile was not made: ${words(err)}`);
        }
        await keepApart();
        log.info("a profile was made from the set-up in use", { id: record.id });
        return done(`New profile made from your current set-up: ${record.name}`);
      }),

    rename: (id, name) =>
      serial(async () => {
        if (!current().profiles.some((p) => p.id === id)) return refused("That profile is no longer there.");
        const checked = checkName(name, id);
        if (!checked.ok) return refused(checked.reason);
        try {
          await save((p) => ({ ...p, profiles: p.profiles.map((r) => (r.id === id ? { ...r, name: checked.name } : r)) }));
        } catch (err) {
          return refused(`It was not renamed: ${words(err)}`);
        }
        return done(`Renamed to ${checked.name}`);
      }),

    use: (id, allow) =>
      serial(async () => {
        const s = current();
        const target = s.profiles.find((p) => p.id === id);
        if (!target) return refused("That profile is no longer there.");
        if (id === s.inUse) return done(`${target.name} is in use already.`);
        const why = busy();
        if (why !== null) return refused(why);
        const setUp = s.stored[id];
        if (!setUp) return refused(`${target.name}'s set-up can't be found, so it can't be used.`);
        const problem = unfinished() ?? setUpProblem();
        if (problem) return refused(problem);
        const ask = (): ProfilesResult => {
          const now = running();
          return {
            outcome: "ask",
            state: state(),
            title: `Switch to ${target.name} now?`,
            body: [
              `Your alerts, commands, overlays, layouts, game layouts and hotkeys become ${target.name}'s.`,
              ...now.map((r) => r.says),
              "A backup of your set-up now is taken first.",
            ].join(" "),
            confirmLabel: "Switch now",
            stops: now.map((r) => r.stop),
          };
        };
        if (running().some((r) => !allow.includes(r.stop))) return ask();
        const stopped: ProfileStop[] = [];
        switchingNow = true;
        tell();
        try {
          await switchTo(s.inUse, id, setUp, allow, stopped);
          log.info("another profile is in use", { from: s.inUse, to: id, stopped });
          notice = null;
          switchingNow = false; // before the answer, whose state is what the windows draw
          return done(`Now using ${target.name}`);
        } catch (err) {
          switchingNow = false;
          if (err instanceof AskAgain) {
            log.info("something else started before the switch, so it is asked about", { to: id, stopped });
            return ask();
          }
          log.warn("a profile switch was refused; the set-up is as it was", { to: id, stopped, error: words(err) });
          const over = stopped.flatMap((stop) => (stop === "live" ? [] : [STOPPED[stop]]));
          return refused(
            over.length === 0
              ? `${target.name} was not switched to, and nothing changed: ${words(err)}`
              : `${target.name} was not switched to: ${words(err)} Your set-up is as it was, but what you allowed to stop has stopped (${over.join(", ")}).`,
          );
        } finally {
          switchingNow = false;
          tell();
        }
      }),

    remove: (id) =>
      serial(async () => {
        const s = current();
        const target = s.profiles.find((p) => p.id === id);
        if (!target) return done("That profile was deleted already.");
        if (id === s.inUse) return refused(`${target.name} is in use, so it can't be deleted. Switch to another profile first.`);
        try {
          await save((p) => {
            const { [id]: _gone, ...rest } = p.stored;
            return { ...p, profiles: p.profiles.filter((r) => r.id !== id), stored: rest };
          });
        } catch (err) {
          return refused(`It was not deleted: ${words(err)}`);
        }
        log.info("a profile was deleted", { id });
        return done(`Deleted ${target.name}`);
      }),

    setUpOf(id) {
      const s = current();
      if (!s.profiles.some((p) => p.id === id)) throw new ProfilesRefused("That profile is no longer there.");
      if (id === s.inUse) return null;
      const setUp = s.stored[id];
      if (!setUp) throw new ProfilesRefused(`${nameOf(id)}'s set-up can't be found.`);
      return setUp;
    },

    freeName(base) {
      const taken = new Set(current().profiles.map((p) => p.name.toLowerCase()));
      const start = base.trim().slice(0, PROFILE_LIMITS.name).trim() || "Profile";
      if (!taken.has(start.toLowerCase())) return start;
      for (let n = 2; ; n++) {
        const tail = ` ${n}`;
        const name = `${start.slice(0, PROFILE_LIMITS.name - tail.length).trim()}${tail}`;
        if (!taken.has(name.toLowerCase())) return name;
      }
    },

    full,

    add: (name, setUp) =>
      serial(async () => {
        const limit = full();
        if (limit) throw new ProfilesRefused(limit);
        const checked = checkName(name, null);
        if (!checked.ok) throw new ProfilesRefused(checked.reason);
        const problem = unfinished() ?? setUpProblem();
        if (problem) throw new ProfilesRefused(problem);
        const own = Object.fromEntries(Object.entries(setUp).filter(([area]) => PROFILE_AREAS.includes(area)));
        const record: ProfileRecord = { id: newId(), name: checked.name, createdAt: deps.clock.now().getTime() };
        await save((p) => {
          const using = overlayInUse();
          const theirs = overlayIn(own);
          // The numbers in a file mean nothing on this PC: its layouts all get new ones.
          const numbered = using && theirs ? withOverlay(own, withOwnNumbers(theirs, [using, ...overlaysKept(p)], true)) : own;
          return apart({ ...p, profiles: [...p.profiles, record], stored: { ...p.stored, [record.id]: { ...setUpToKeep(), ...numbered } } });
        });
        await keepApart();
        log.info("a set-up file came in as a new profile", { id: record.id, areas: Object.keys(own) });
        return { id: record.id, name: record.name };
      }),

    assetUses() {
      const s = current();
      const uses: AssetUseOf[] = [];
      for (const p of s.profiles) {
        const setUp = s.stored[p.id];
        if (p.id === s.inUse || !setUp) continue;
        const found = new Set<string>();
        for (const doc of Object.values(setUp)) {
          // An `asset` anywhere (rules, sounds, alerts), and a file of the streamer's own named in any other way (a theme's
          // picture or font, a layout's widget), as a set-up file finds them.
          for (const asset of assetsIn(doc.data)) found.add(asset);
          for (const asset of JSON.stringify(doc.data ?? null).match(OWN_FILE) ?? []) found.add(asset);
        }
        for (const asset of found) uses.push({ asset, where: "profile", id: p.id, name: p.name });
      }
      return uses;
    },

    animationUses(membersOf) {
      const s = current();
      const uses: { animation: string; id: string; name: string }[] = [];
      for (const p of s.profiles) {
        const setUp = s.stored[p.id];
        if (p.id === s.inUse || !setUp) continue;
        const found = new Set<string>();
        for (const doc of Object.values(setUp)) animationsNamed(doc.data, found, membersOf);
        for (const animation of found) uses.push({ animation, id: p.id, name: p.name });
      }
      return uses;
    },
  };
  return profiles;
}
