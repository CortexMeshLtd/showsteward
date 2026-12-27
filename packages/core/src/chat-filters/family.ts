/**
 * The Twitch half of the family friendly switch (S-34), and S-34's own AutoMod setting: how strict
 * AutoMod is, and the strongest words on Twitch's blocked list.
 *
 * What is wanted is the switch; what has been done is kept in the "family-friendly" area, for each
 * channel. `settle()` makes the second match the first, one step at a time, and can be called as often
 * as anybody likes: after the switch, when Twitch connects, when a permission is given, on "Try again".
 * How things were is written down before anything is changed, and what the streamer changed since is
 * left as they have it.
 *
 * AutoMod (checked 2026-12-20): GET and PUT /helix/moderation/automod/settings?broadcaster_id&moderator_id,
 * moderator:manage:automod_settings. `overall_level` 0 to 4, or null with eight levels of their own. A PUT
 * takes one or the other, never both, and an own level left out becomes 0, so all eight are always sent.
 * https://dev.twitch.tv/docs/api/reference/moderation#update-automod-settings
 */
import {
  AUTOMOD_KINDS,
  type AutomodLevel,
  type AutomodSettings,
  type FamilyFriendly,
  type FamilyOnTwitch,
  type FamilyPart,
  type TwitchFeature,
} from "@showsteward/protocol";
import type { BlockedTerm, BlockedTerms } from "../blocked-terms/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import type { Logger, Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { STRONGEST_WORDS } from "../words/index.js";
import { familyFriendlyArea } from "./area.js";

/** AutoMod's level with family friendly on, unless it is higher already. */
export const FAMILY_AUTOMOD_LEVEL = 3;
/** Waits before a part Twitch failed is tried again by itself; the last one repeats. */
export const FAMILY_TRY_AGAIN_MS = [30_000, 60_000, 5 * 60_000, 15 * 60_000] as const;

export interface FamilyDeps {
  settings: Settings;
  helix: Pick<HelixClient, "request">;
  blockedTerms: Pick<BlockedTerms, "list" | "known" | "refresh" | "add" | "remove">;
  channelId: () => string | null;
  hasFeature: (feature: TwitchFeature) => boolean;
  logger: Logger;
  schedule: Schedule;
  onChange: () => void;
}

export type TwitchPart = "automod" | "blocked-words";
export interface Problem {
  reason: string;
  feature: TwitchFeature | null;
}

export interface Family {
  /** Makes Twitch match the switch. Never throws: what could not be done is in `part()`. */
  settle(parts?: readonly TwitchPart[]): Promise<void>;
  /** "Try again" or "Put it back on" beside a line: also does again what the streamer has changed since. Never throws. */
  retry(part: TwitchPart): Promise<void>;
  /** S-34's line for a Twitch part. */
  part(part: TwitchPart): FamilyPart;
  automod(): { level: AutomodLevel | null; before: AutomodLevel | null; reason: string | null; feature: TwitchFeature | null };
  /** Tells the words family friendly put on the channel's list from everybody else's. */
  added(): (term: BlockedTerm) => boolean;
  /** Asks Twitch for AutoMod's level. Never throws. */
  refreshAutomod(): Promise<void>;
  /** S-34 "AutoMod": the streamer's own choice. Null when done, or why not. */
  setAutomod(level: number): Promise<Problem | null>;
  /** Nothing is tried again by itself any more. */
  stop(): void;
}

const NOT_CONNECTED = "Twitch is not connected. ShowSteward does this as soon as it is.";

/** Twitch's list of blocked words could not be read, so nothing is added to it or taken off it. */
class WordsNotReadError extends Error {}

/** Plain words for a change Twitch refused. */
export function twitchProblem(err: unknown, what: string): Problem {
  if (!(err instanceof TwitchApiError)) return { reason: `ShowSteward could not ${what}. Try again.`, feature: null };
  switch (err.code) {
    case "missing-permission":
      return { reason: `Twitch has not given ShowSteward permission to ${what} yet.`, feature: err.feature };
    case "not-signed-in":
      return { reason: "Connect Twitch first: there is no channel signed in.", feature: null };
    case "rate-limited":
      return { reason: "Twitch asked ShowSteward to slow down. Try again in a minute.", feature: null };
    case "twitch-unavailable":
      return { reason: "Twitch didn't answer. Try again.", feature: null };
    case "request-failed":
      return { reason: `Twitch would not let ShowSteward ${what}.`, feature: null };
  }
}

const isLevel = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 4;
const kindsFrom = (level: (kind: (typeof AUTOMOD_KINDS)[number]) => number): AutomodSettings["kinds"] =>
  Object.fromEntries(AUTOMOD_KINDS.map((kind) => [kind, level(kind)])) as AutomodSettings["kinds"];

/** Twitch's answer, or null when it cannot be read. */
export function automodFrom(raw: Record<string, unknown> | undefined): AutomodSettings | null {
  if (!raw || (raw.overall_level !== null && !isLevel(raw.overall_level))) return null;
  return {
    overall: raw.overall_level,
    kinds: kindsFrom((kind) => {
      const value = raw[kind];
      return isLevel(value) ? value : 0;
    }),
  };
}

const levelOf = (s: AutomodSettings): AutomodLevel => (s.overall === null ? "mix" : (s.overall as Exclude<AutomodLevel, "mix">));

/** Twitch gives the eight levels with an overall one too, so they count only when there is no overall one. */
const sameAutomod = (a: AutomodSettings, b: AutomodSettings): boolean =>
  a.overall === b.overall && (a.overall !== null || AUTOMOD_KINDS.every((kind) => a.kinds[kind] === b.kinds[kind]));

/** Null when it is level 3 or higher already, or what makes it so. A mix stays a mix, with nothing in it made less strict. */
export function raised(now: AutomodSettings): AutomodSettings | null {
  if (now.overall !== null) return now.overall >= FAMILY_AUTOMOD_LEVEL ? null : { overall: FAMILY_AUTOMOD_LEVEL, kinds: now.kinds };
  const next: AutomodSettings = { overall: null, kinds: kindsFrom((kind) => Math.max(now.kinds[kind], FAMILY_AUTOMOD_LEVEL)) };
  return sameAutomod(now, next) ? null : next;
}

export function createFamily(deps: FamilyDeps): Family {
  const log = deps.logger.child("family-friendly");
  /** AutoMod as Twitch last said. */
  let automod: { channel: string; settings: AutomodSettings } | null = null;
  let automodProblem: Problem | null = null;
  const problems = new Map<TwitchPart, Problem>();
  const working = new Set<TwitchPart>();
  let queue: Promise<unknown> = Promise.resolve();
  let stopped = false;

  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const family = (): FamilyFriendly => deps.settings.get(familyFriendlyArea);
  const done = (channel: string): FamilyOnTwitch => family().twitch[channel] ?? { automod: null, words: null };
  async function write(channel: string, change: Partial<FamilyOnTwitch>): Promise<void> {
    await deps.settings.update(familyFriendlyArea, (current) => {
      const { [channel]: before, ...others } = current.twitch;
      const next: FamilyOnTwitch = { automod: null, words: null, ...before, ...change };
      return { ...current, twitch: next.automod === null && next.words === null ? others : { ...others, [channel]: next } };
    });
  }

  // ---------- AutoMod ----------

  async function readAutomod(id: string): Promise<AutomodSettings> {
    const { body } = await deps.helix.request<{ data?: Record<string, unknown>[] } | null>("broadcaster", {
      path: "moderation/automod/settings",
      query: { broadcaster_id: id, moderator_id: id },
      feature: "automod-settings",
    });
    const read = automodFrom(body?.data?.[0]);
    if (!read) throw new Error("Twitch's AutoMod settings could not be read");
    if (id === deps.channelId()) automod = { channel: id, settings: read };
    return read;
  }

  /** Done once it has been read back, not when it was answered (lesson 57). */
  async function putAutomod(id: string, next: AutomodSettings): Promise<void> {
    await deps.helix.request("broadcaster", {
      method: "PUT",
      path: "moderation/automod/settings",
      query: { broadcaster_id: id, moderator_id: id },
      body: next.overall === null ? { ...next.kinds } : { overall_level: next.overall },
      feature: "automod-settings",
    });
    if (!sameAutomod(await readAutomod(id), next)) throw new Error("Twitch did not keep the new AutoMod level");
  }

  async function settleAutomod(id: string): Promise<void> {
    const record = done(id).automod;
    if (!family().on) {
      if (!record) return;
      // Changed since, by the streamer or on Twitch: theirs stays.
      if (record.set && sameAutomod(await readAutomod(id), record.set)) await putAutomod(id, record.before);
      return write(id, { automod: null });
    }
    if (record?.done) return;
    const now = await readAutomod(id);
    const { before, set } = record ?? { before: now, set: raised(now) };
    if (!record) await write(id, { automod: { before, set, done: false } });
    if (set && sameAutomod(now, before)) await putAutomod(id, set);
    await write(id, { automod: { before, set, done: true } });
  }

  /** Level 3 or higher again. How it was before the switch is kept, so switching it off still goes back to that. */
  async function raiseAutomod(id: string): Promise<void> {
    const now = await readAutomod(id);
    const set = raised(now);
    const record = done(id).automod;
    if (!set || !record || !family().on) return;
    await putAutomod(id, set);
    await write(id, { automod: { before: record.before, set, done: true } });
  }

  // ---------- Blocked words ----------

  type WordsRecord = NonNullable<FamilyOnTwitch["words"]>;
  /** It put this one there itself: by Twitch's id, or by its text when no id was kept. */
  function isOurs(term: BlockedTerm, record: WordsRecord | null): boolean {
    const word = term.text.toLowerCase();
    return record !== null && record.added.includes(word) && (record.ids?.[word] ?? term.id) === term.id;
  }

  async function settleWords(id: string, again = false): Promise<void> {
    const record = done(id).words;
    const { on } = family();
    if (on ? record?.done && !again : !record) return;
    await deps.blockedTerms.refresh();
    if (!deps.blockedTerms.known()) throw new WordsNotReadError();
    const find = (word: string) => deps.blockedTerms.list().find((t) => t.text.toLowerCase() === word);
    /** The switch was pressed again, or another channel signed in: what comes next in the queue does the rest. */
    const stale = (): boolean => family().on !== on || id !== deps.channelId();
    if (!on) {
      for (const word of record?.added ?? []) {
        const term = find(word);
        if (term?.id && isOurs(term, record)) await deps.blockedTerms.remove(term.id);
        if (stale()) return;
      }
      return write(id, { words: null });
    }
    const added = record?.added ?? STRONGEST_WORDS.filter((word) => !find(word));
    if (!record) await write(id, { words: { added, done: false } });
    const ids = { ...record?.ids };
    let all = false;
    try {
      for (const word of added) {
        if (!find(word)) {
          const term = await deps.blockedTerms.add(word);
          if (term.id) ids[word] = term.id;
        }
        if (stale()) return;
      }
      all = true;
    } finally {
      await write(id, { words: { added, ids, done: all || record?.done === true } });
    }
  }

  // ---------- both ----------

  const PARTS: Readonly<
    Record<TwitchPart, { run: (id: string) => Promise<void>; again: (id: string) => Promise<void>; what: string; feature: TwitchFeature }>
  > = {
    automod: { run: settleAutomod, again: raiseAutomod, what: "change how strict AutoMod is", feature: "automod-settings" },
    "blocked-words": { run: settleWords, again: (id) => settleWords(id, true), what: "change your blocked words", feature: "blocked-terms-manage" },
  };

  /** Whether there is anything to do on Twitch. Signed out, whether there would be. */
  function unsettled(part: TwitchPart, id: string | null): boolean {
    const { on, twitch } = family();
    const recordOf = (t: FamilyOnTwitch) => (part === "automod" ? t.automod : t.words);
    if (id === null) return on || Object.values(twitch).some((t) => recordOf(t) !== null);
    const record = recordOf(done(id));
    return on ? !record?.done : record !== null;
  }

  function problemFor(err: unknown, what: string): Problem {
    if (!(err instanceof WordsNotReadError)) return twitchProblem(err, what);
    return deps.hasFeature("blocked-terms")
      ? { reason: "Twitch didn't say which words are blocked already. Try again.", feature: null }
      : { reason: "Twitch has not given ShowSteward permission to see your blocked words yet.", feature: "blocked-terms" };
  }

  /** One of the words it put on the list is no longer there. */
  function wordsTakenOff(id: string | null): boolean {
    const added = id === null ? [] : (done(id).words?.added ?? []);
    if (added.length === 0 || !deps.blockedTerms.known()) return false;
    const there = new Set(deps.blockedTerms.list().map((t) => t.text.toLowerCase()));
    return added.some((word) => !there.has(word));
  }

  /** What stops the next try of a part that Twitch failed. */
  const trying = new Map<TwitchPart, () => void>();
  function stopTrying(part: TwitchPart): void {
    trying.get(part)?.();
    trying.delete(part);
  }
  /** Twitch did not answer, or not as it should: worth trying again without anybody asking. */
  function mayPass(err: unknown): boolean {
    if (err instanceof WordsNotReadError) return deps.hasFeature("blocked-terms");
    return !(err instanceof TwitchApiError) || err.code === "twitch-unavailable" || err.code === "rate-limited";
  }

  /** `failed`: how many times in a row it has failed before this. */
  async function settlePart(part: TwitchPart, run = PARTS[part].run, needed = unsettled(part, deps.channelId()), failed = 0): Promise<void> {
    const id = deps.channelId();
    const { what, feature } = PARTS[part];
    stopTrying(part);
    problems.delete(part);
    if (!needed) return deps.onChange();
    if (id === null || !deps.hasFeature(feature)) {
      problems.set(
        part,
        id === null ? { reason: NOT_CONNECTED, feature: null } : { reason: `Twitch has not given ShowSteward permission to ${what} yet.`, feature },
      );
      return deps.onChange();
    }
    working.add(part);
    deps.onChange();
    try {
      await run(id);
      log.info("Twitch matches the family friendly switch", { part, on: family().on });
    } catch (err) {
      problems.set(part, problemFor(err, what));
      log.warn("a part of family friendly could not be done on Twitch", { part, error: err instanceof TwitchApiError ? err.code : "other" });
      if (mayPass(err) && !stopped) {
        const wait = FAMILY_TRY_AGAIN_MS[Math.min(failed, FAMILY_TRY_AGAIN_MS.length - 1)] ?? 0;
        trying.set(
          part,
          deps.schedule(() => void serial(() => settlePart(part, run, true, failed + 1)), wait),
        );
      }
    } finally {
      working.delete(part);
      deps.onChange();
    }
  }

  return {
    settle: (parts = ["automod", "blocked-words"]) =>
      serial(async () => {
        for (const part of parts) await settlePart(part);
      }),

    retry: (part) => serial(() => (family().on && !unsettled(part, deps.channelId()) ? settlePart(part, PARTS[part].again, true) : settlePart(part))),

    part(part) {
      const id = deps.channelId();
      const line = (status: FamilyPart["status"], problem?: Problem): FamilyPart => ({
        id: part,
        status,
        reason: problem?.reason ?? null,
        feature: problem?.feature ?? null,
      });
      const problem = problems.get(part);
      if (problem) return line("failed", problem);
      if (working.has(part) || unsettled(part, id)) return line("working");
      if (!family().on) return line("off");
      if (part === "automod" ? automod?.channel === id && raised(automod.settings) !== null : wordsTakenOff(id)) return line("changed");
      return line("done");
    },

    automod() {
      const id = deps.channelId();
      const record = id === null ? null : done(id).automod;
      return {
        level: automod !== null && automod.channel === id ? levelOf(automod.settings) : null,
        before: record?.set ? levelOf(record.before) : null,
        reason: automodProblem?.reason ?? null,
        feature: automodProblem?.feature ?? null,
      };
    },

    added() {
      const id = deps.channelId();
      const record = id === null ? null : done(id).words;
      return (term) => isOurs(term, record);
    },

    stop() {
      stopped = true;
      for (const part of [...trying.keys()]) stopTrying(part);
    },

    refreshAutomod: () =>
      serial(async () => {
        const id = deps.channelId();
        automodProblem = null;
        if (id === null) automodProblem = { reason: "Connect Twitch to see how strict AutoMod is.", feature: null };
        else if (!deps.hasFeature("automod-settings"))
          automodProblem = { reason: "Twitch asks you once before ShowSteward can change this.", feature: "automod-settings" };
        else
          await readAutomod(id).catch((err: unknown) => {
            automodProblem = twitchProblem(err, "see how strict AutoMod is");
          });
        deps.onChange();
      }),

    setAutomod: (level) =>
      serial(async () => {
        const id = deps.channelId();
        if (id === null) return { reason: "Connect Twitch first: there is no channel signed in.", feature: null };
        try {
          const now = await readAutomod(id);
          await putAutomod(id, { overall: level, kinds: now.kinds });
          automodProblem = null;
          return null;
        } catch (err) {
          return twitchProblem(err, "change how strict AutoMod is");
        } finally {
          deps.onChange();
        }
      }),
  };
}
