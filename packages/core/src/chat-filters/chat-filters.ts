/**
 * The chat filters (S-34 to S-36, D-40; decision records 34, 35 and 54).
 *
 * `check` is asked about each message of the channel's own chat before it is put on the event bus. One
 * it catches never gets there, so nothing else in ShowSteward hears of it: no command, alert, rule,
 * Read aloud or overlay. It is shown in the chat panel only (D-40), deleted on Twitch, and whoever
 * keeps going is timed out. ShowSteward never bans by itself.
 *
 * - The streamer and their mods are left alone always, as Twitch lets no app delete their messages;
 *   VIPs and subscribers when S-34 says so; and ShowSteward's own messages.
 * - Counted for each viewer over all the filters, in memory only, until the next stream.
 * - Deleting: DELETE /helix/moderation/chat?message_id; timing out: POST /helix/moderation/bans with a
 *   duration, which also takes away everything they wrote.
 *   https://dev.twitch.tv/docs/api/reference/moderation
 * - Each viewer has one line of work, and what is due is looked at again just before it is done: undone
 *   since, timed out for as long already, or another channel signed in.
 * - Both leave room in Twitch's allowance for what a person presses (helix `background`). In a flood
 *   that outruns them, messages are left in chat, and the chat panel and Activity offer shield mode.
 * - No message and no swear word is ever logged. What was deleted is kept in memory, a day at most.
 */
import {
  CHAT_FILTER_IDS,
  CHAT_FILTER_LIMITS,
  type BlockedWord,
  type BlockedWordsList,
  type ChatCaught,
  type ChatFilterAnswerParams,
  type ChatFilterId,
  type ChatFilterResult,
  type ChatFilterSave,
  type ChatFilterSettings,
  type ChatFiltersState,
  type ChatFilterTryResult,
  type ChatMessageDisplay,
  type ChatModerateParams,
  type ChatModerateResult,
  type EventPayloads,
  type FamilyBefore,
  type FamilyPart,
  type FamilyPartId,
  type FamilySetParams,
  type StoredChatFilters,
  type StreamEvent,
  type SwearLevel,
  type TwitchFeature,
  type ViewerRole,
} from "@showsteward/protocol";
import type { BlockedTerm, BlockedTerms } from "../blocked-terms/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import { moderationProblem } from "../moderation/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { unsavedWords, type AreaDefinition, type Settings } from "../settings/index.js";
import { coverParts, findWords, namesList, swearWords, wordsOf, type WordList } from "../words/index.js";
import { chatFiltersArea, familyFriendlyArea, withSites } from "./area.js";
import { caughtBy, partsOf } from "./checks.js";
import { createFamily, twitchProblem, type Problem } from "./family.js";
import { linkPlaces, siteFrom } from "./links.js";

/** "At most every 30 seconds". */
export const SAY_WHY_EVERY_MS = 30_000;
/** "For a day at most". */
export const KEEP_CAUGHT_MS = 24 * 60 * 60_000;
/** How often what is older than that is looked for, at least: the oldest goes as its day is over. */
const TIDY_EVERY_MS = 60 * 60_000;
/** AutoMod's level can be changed on Twitch too: an opened page asks for it again, this often at most. */
const LOOK_AGAIN_MS = 30_000;
/** Viewers being dealt with at once. */
const AT_ONCE = 4;
/** Messages waiting to be deleted: at what Twitch allows, twenty seconds' worth or more. Past it they are left until the line is empty. */
export const MAX_WAITING = 200;
/** Activity says that a flood was too much once in this long. */
export const FLOOD_NOTE_EVERY_MS = 10 * 60_000;
/** "Say why in chat" every time: lines on their way at once. */
const MAX_SAYING = 5;
/** A message that comes this long after a time-out shows that it is over (a mod ended it). One sooner was on its way already. */
const ON_ITS_WAY_MS = 5_000;
/** Tries for one deletion when Twitch is busy or does not answer. Deleting twice does no harm. */
const TRIES = 3;
/** Changes are told to windows this far apart, so a flood is not a message for each. */
const TELL_EVERY_MS = 200;
/** How long after a filter's time-out Twitch's own word of it is expected. */
const TIMED_OUT_MS = 60_000;
/** A name with a swear word in it, on stream and read aloud (O-23). */
export const COVERED_NAME = "A viewer";

export type FilteredMessage = EventPayloads["chat.message"] & { display?: ChatMessageDisplay };

/** What the chat panel is shown for a caught message. */
export interface CaughtLine {
  caught: ChatCaught;
  text: string;
  user: { id: string; login: string; displayName: string; roles: ViewerRole[] };
  display: ChatMessageDisplay | null;
}

export interface ChatFiltersDeps {
  settings: Settings;
  helix: Pick<HelixClient, "request">;
  blockedTerms: Pick<BlockedTerms, "words" | "list" | "known" | "refresh" | "add" | "remove">;
  /** The channel's Twitch id, or null when not signed in. */
  channelId: () => string | null;
  hasFeature: (feature: TwitchFeature) => boolean;
  /** The sites anyone can link to until the streamer changes them: YouTube, Twitch clips, their own pages. */
  usualSites: () => string[];
  /** !permit, a built-in command. */
  permitCommand: () => ChatFiltersState["permit"];
  /** The chat panel (D-40). */
  panel: {
    add: (line: CaughtLine) => void;
    update: (caught: ChatCaught) => void;
    /** "link allowed by PixelWarden", for a message that is about to arrive. */
    allowed: (messageId: string, by: string) => void;
    /** What lines older than this said is forgotten. */
    forget: (before: number) => void;
    /** AutoMod held this message and a person let it through: that answer stands. */
    allowedByHand: (messageId: string, userId: string, text: string) => boolean;
  };
  moderate: (params: ChatModerateParams, options?: { background?: boolean }) => Promise<ChatModerateResult>;
  /** "Say why in chat", as an automatic message. `typed`: the streamer's own line, not filled in. */
  say: (text: string, typed: string) => Promise<void>;
  /** For Activity: one that was deleted, or that Twitch would not delete. */
  note: (caught: ChatCaught) => void;
  /** For Activity: more came than can be deleted one by one. */
  noteFlood: () => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

/** What goes on stream with "Cover swear words" on (O-23). With it off, everything is as it was written. */
export interface StreamCover {
  on(): boolean;
  text(text: string): string;
  /** Text in pieces (a chat message around its emotes), as a word may lie across them. As many come back. */
  parts(parts: readonly string[]): readonly string[];
  readonly name: (name: string) => string;
  /** A message ShowSteward sends to Twitch chat by itself: covered too, with its links left so they still work. */
  reply(text: string): string;
  /** Called when something else is covered from now on: switched on or off, how strict, the streamer's own words. */
  subscribe(listener: () => void): () => void;
  /** The words, for Read aloud, which leaves them out. Null when it is off. */
  words(): WordList | null;
}

export interface ChatFilters {
  start(): void;
  stop(): void;
  /** True when a filter caught the message: it goes no further. */
  check(message: FilteredMessage, at: number): boolean;
  state(): ChatFiltersState;
  /** A page that shows them was opened: AutoMod's level is asked for again, as Twitch tells nobody when it changes. */
  opened(): void;
  subscribe(listener: (state: ChatFiltersState) => void): () => void;
  save(patch: ChatFilterSave): Promise<ChatFiltersState>;
  setFamily(params: FamilySetParams): Promise<ChatFiltersState>;
  /** S-34 "Try again" beside a line of the family friendly card. */
  retryFamily(part: FamilyPartId): Promise<ChatFiltersState>;
  tryMessage(text: string, only?: ChatFilterId): ChatFilterTryResult;
  /** S-35 "Show the words". */
  swearWords(level: SwearLevel): string[];
  answer(params: ChatFilterAnswerParams): Promise<ChatFilterResult>;
  /** "Show it" in Activity: what a caught message said; null when it is no longer kept. */
  said(messageId: string): string | null;
  /**
   * Twitch's word of messages deleted and people timed out. True when it is only what a filter did,
   * which Activity lists already. A message Twitch would not delete, deleted by hand since, is put right.
   */
  heard(event: StreamEvent): boolean;
  /**
   * That viewer's next link is let through ("next": !permit, and the default), or any number of links for one minute
   * ("minute": MV-13's "For 1 minute"). `by` is what the line says after "link allowed by": "you" for the streamer.
   */
  permit(name: string, by: string, span?: "next" | "minute"): void;
  setAutomod(level: number): Promise<ChatFilterResult>;
  listBlockedWords(): Promise<BlockedWordsList>;
  addBlockedWord(text: string): Promise<ChatFilterResult>;
  removeBlockedWord(id: string): Promise<ChatFilterResult>;
  /** A new stream: everybody starts again. */
  newStream(): void;
  /** Twitch connected, went, or gave a permission. */
  twitchChanged(): void;
  blockedWordsChanged(): void;
  /** !permit was switched on or off, or its name is shared: windows are told. */
  changed(): void;
  readonly cover: StreamCover;
}

/** Something typed that cannot be kept; the message is for the streamer. */
export class ChatFiltersError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChatFiltersError";
  }
}

/** MV-13 "For 1 minute". */
const OPEN_PERMIT_MS = 60_000;

const loginOf = (name: string): string => name.trim().replace(/^@/, "").toLowerCase();

const FOR_TWITCH: Readonly<Record<ChatFilterId, string>> = {
  swearing: "Chat filter: swearing",
  links: "Chat filter: a link",
  capitals: "Chat filter: capitals",
  emotes: "Chat filter: too many emotes",
};

/** A list without repeats, whatever their case. */
const unique = (list: readonly string[]): string[] => list.filter((item, i) => list.findIndex((other) => other.toLowerCase() === item.toLowerCase()) === i);

export function createChatFilters(deps: ChatFiltersDeps): ChatFilters {
  const log = deps.logger.child("chat-filters");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: ChatFiltersState) => void>();
  const cleanups: (() => void)[] = [];
  let started = false;

  /** How many times each viewer has been caught this stream, by Twitch id. */
  const times = new Map<string, number>();
  /** Who may post one link: by name in small letters, or "#" and their Twitch id. */
  const permits = new Map<string, { until: number; by: string }>();
  /** Who may post any number of links for now (MV-13 "For 1 minute"), by name in small letters. Apart from `permits`, so neither uses up or shortens the other. */
  const openPermits = new Map<string, { until: number; by: string }>();
  /** Newest first. */
  const caught: ChatCaught[] = [];
  /** What they said, by message id. In memory only, for as long as `caught` has them. */
  const texts = new Map<string, string>();
  /** When a filter last timed somebody out, by Twitch id. */
  const timedOutAt = new Map<string, number>();
  /** Caught this stream: the first this many of `caught`, as far as they are kept. */
  let total = 0;
  let saidAt = -Infinity;
  let revision = 0;
  let twitchKey: string | null = null;
  let timesFor: string | null = null;
  let lookedAt = -Infinity;
  let cancelTell: (() => void) | null = null;
  let cancelTidy: (() => void) | null = null;

  const stored = (): StoredChatFilters => deps.settings.get(chatFiltersArea);
  const settings = (): ChatFilterSettings => withSites(stored(), deps.usualSites);
  const familyOn = (): boolean => deps.settings.get(familyFriendlyArea).on;

  // ---------- telling windows ----------

  function tell(): void {
    cancelTell = null;
    const state = service.state();
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch (err) {
        log.error("a chat filters listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }
  function changed(): void {
    if (started) cancelTell ??= schedule(tell, TELL_EVERY_MS);
  }

  const family = createFamily({
    settings: deps.settings,
    helix: deps.helix,
    blockedTerms: deps.blockedTerms,
    channelId: deps.channelId,
    hasFeature: deps.hasFeature,
    logger: deps.logger,
    schedule,
    onChange: changed,
  });

  // ---------- a caught message ----------

  /** A caught message to deal with: the channel it was written in, and the time-out it earned (0 for none, or once that was undone). */
  interface Work {
    item: ChatCaught;
    channel: string | null;
    seconds: number;
  }
  /** What waits, by viewer, in the order they came. */
  const waiting = new Map<string, Work[]>();
  /** What is being dealt with, by viewer. */
  const atWork = new Map<string, Work[]>();
  let flooded = false;
  let floodNotedAt = -Infinity;
  const waitingCount = (): number => [...waiting.values()].reduce((sum, works) => sum + works.length, 0);

  function next(): void {
    for (const [userId, works] of waiting) {
      if (atWork.size >= AT_ONCE) return;
      if (atWork.has(userId)) continue;
      waiting.delete(userId);
      atWork.set(userId, works);
      void deal(userId, works)
        .catch((err: unknown) => log.error("a caught message could not be dealt with", { error: err instanceof Error ? err.name : "unknown" }))
        .finally(() => {
          atWork.delete(userId);
          next();
        });
    }
    if (waiting.size === 0) flooded = false;
  }

  const ours = (work: Work): boolean => work.channel === (deps.channelId() ?? work.channel);
  const ANOTHER_CHANNEL: Problem = { reason: "Another channel was signed in before Twitch deleted it.", feature: null };

  function update(item: ChatCaught, change: Partial<ChatCaught>): void {
    Object.assign(item, change);
    deps.panel.update({ ...item });
    changed();
  }

  const pause = (ms: number): Promise<void> => new Promise((resolve) => void schedule(resolve, ms));

  /** Deletes it on Twitch. Null when it is gone, or why not. */
  async function remove(item: ChatCaught, background: boolean, wanted: () => boolean = () => true): Promise<Problem | null> {
    for (let attempt = 1; ; attempt++) {
      const id = deps.channelId();
      if (id === null) return { reason: "Twitch is not connected.", feature: null };
      if (!wanted()) return ANOTHER_CHANNEL;
      try {
        await deps.helix.request("broadcaster", {
          method: "DELETE",
          path: "moderation/chat",
          query: { broadcaster_id: id, moderator_id: id, message_id: item.messageId },
          feature: "moderation",
          ...(background ? { background } : {}),
        });
        return null;
      } catch (err) {
        if (err instanceof TwitchApiError) {
          // Somebody, or AutoMod, was quicker.
          if (err.status === 404) return null;
          if (attempt < TRIES && (err.code === "rate-limited" || err.code === "twitch-unavailable")) {
            await pause(Math.min(30_000, err.retryAfterMs ?? attempt * 1_000));
            continue;
          }
          if (err.code === "twitch-unavailable") return { reason: "Twitch didn't answer.", feature: null };
        }
        return moderationProblem(err, { action: "delete", messageId: item.messageId }, item.name);
      }
    }
  }

  /** Who cannot write now, by Twitch id: since when and until when. A filter's own time-outs, and what Twitch says of a mod's. */
  const out = new Map<string, { since: number; until: number }>();
  const isOut = (userId: string): boolean => (out.get(userId)?.until ?? 0) > now();
  /** A filter's time-out on its way to Twitch, by Twitch id. "Undo time-out" waits for it. */
  const timingOut = new Map<string, Promise<boolean>>();

  function timeOut(item: ChatCaught, seconds: number): Promise<boolean> {
    const { userId, name, filter } = item;
    // Twitch may say so before it answers.
    timedOutAt.set(userId, now());
    const sent = deps.moderate({ action: "timeout", user: { id: userId, name }, seconds, reason: FOR_TWITCH[filter] }, { background: true }).then((result) => {
      if (result.ok) out.set(userId, { since: now(), until: now() + seconds * 1000 });
      else {
        timedOutAt.delete(userId);
        log.warn("a time-out from a chat filter did not work", { filter });
      }
      return result.ok;
    });
    timingOut.set(userId, sent);
    return sent.finally(() => timingOut.delete(userId));
  }

  /** One viewer's messages, oldest first. Once they are timed out, Twitch has taken the rest away with it. */
  async function deal(userId: string, works: readonly Work[]): Promise<void> {
    let tried = false;
    for (const [i, work] of works.entries()) {
      const { item } = work;
      const gone = isOut(userId);
      const problem = !ours(work) ? ANOTHER_CHANNEL : gone ? null : await remove(item, true, () => ours(work));
      if (problem) {
        update(item, { status: "failed", ...problem });
        // Without the permission nothing can be deleted: the chat panel says so once, and Activity is not filled with it.
        if (problem.feature === null && ours(work)) deps.note({ ...item });
        continue;
      }
      // The longest any of them earned: Twitch would put a shorter one in a longer one's place.
      const seconds = Math.max(...works.slice(i).map((w) => w.seconds));
      let timedOut = 0;
      if (seconds > 0 && !tried && ours(work) && (out.get(userId)?.until ?? 0) + ON_ITS_WAY_MS < now() + seconds * 1000) {
        tried = true;
        if (await timeOut(item, seconds)) timedOut = seconds;
      }
      update(item, { status: "deleted", reason: null, feature: null, timeoutSeconds: timedOut });
      if (!ours(work)) continue;
      deps.note({ ...item });
      sayWhy(item);
    }
  }

  let saying = 0;
  function sayWhy(item: ChatCaught): void {
    const s = settings();
    const text = s[item.filter].says.trim();
    if (s.sayWhy === "never" || text === "" || saying >= MAX_SAYING) return;
    if (s.sayWhy === "sometimes" && now() - saidAt < SAY_WHY_EVERY_MS) return;
    // ShowSteward does not repeat a name that is itself a swear word.
    if (findWords(item.name, namesList(s.swearing.level, s.swearing.never)).length > 0) return;
    saidAt = now();
    saying++;
    deps
      .say(
        text.replace(/\{user\}/g, () => `@${item.name}`),
        text,
      )
      .catch((err: unknown) => log.warn("a filter's line in chat was not sent", { error: err instanceof Error ? err.name : "unknown" }))
      .finally(() => saying--);
  }

  /** More than can be deleted one by one: the rest is left, and shield mode is offered. */
  function leave(item: ChatCaught): void {
    update(item, { status: "failed", reason: "Too many came at once to delete one by one.", feature: null, flood: true });
    if (now() - floodNotedAt < FLOOD_NOTE_EVERY_MS) return;
    floodNotedAt = now();
    log.warn("more messages were caught than can be deleted one by one");
    deps.noteFlood();
  }

  /** Who let them post a link, or null when nobody did. Uses a permit for one link up; one for a minute lasts until it runs out. */
  function takePermit(user: { id: string; login: string; displayName: string }): string | null {
    const t = now();
    for (const map of [permits, openPermits]) for (const [key, p] of map) if (p.until <= t) map.delete(key);
    const open = openPermits.get(loginOf(user.login)) ?? openPermits.get(loginOf(user.displayName));
    if (open) return open.by;
    for (const key of [`#${user.id}`, loginOf(user.login), loginOf(user.displayName)]) {
      const permit = permits.get(key);
      if (!permit) continue;
      permits.delete(key);
      return permit.by;
    }
    return null;
  }

  function leftAlone(message: FilteredMessage, s: ChatFilterSettings): boolean {
    const { user } = message;
    const roles = user.roles ?? [];
    return (
      message.fromShowSteward === true ||
      user.id === deps.channelId() ||
      roles.includes("broadcaster") ||
      roles.includes("moderator") ||
      (s.leaveAlone.vips && roles.includes("vip")) ||
      (s.leaveAlone.subscribers && roles.includes("subscriber"))
    );
  }

  function check(message: FilteredMessage, at: number): boolean {
    const s = settings();
    const on = CHAT_FILTER_IDS.filter((id) => s[id].on);
    if (on.length === 0 || leftAlone(message, s)) return false;
    const { user } = message;
    const parts = partsOf(message.text, message.display?.fragments);
    let found = caughtBy(parts, s, on);
    const by = found?.filter === "links" ? takePermit(user) : null;
    if (by !== null) {
      // The link is let through; the other filters still look.
      const others = on.filter((id) => id !== "links");
      found = caughtBy(parts, s, others);
      if (!found) deps.panel.allowed(message.messageId, by);
    }
    if (!found || deps.panel.allowedByHand(message.messageId, user.id, message.text)) return false;
    // Twitch may send one twice.
    if (caught.some((c) => c.messageId === message.messageId)) return true;
    const count = (times.get(user.id) ?? 0) + 1;
    times.set(user.id, count);
    const seconds = s.steps[Math.min(count, 3) - 1] ?? 0;
    const channel = deps.channelId();
    if (now() - (out.get(user.id)?.since ?? 0) > ON_ITS_WAY_MS) out.delete(user.id);
    const item: ChatCaught = {
      messageId: message.messageId,
      at,
      userId: user.id,
      name: user.displayName || user.login,
      filter: found.filter,
      site: found.link && siteFrom(found.link.host),
      status: "deleting",
      reason: null,
      feature: null,
      timeoutSeconds: 0,
      timeoutUndone: false,
      letThrough: false,
    };
    total++;
    caught.unshift(item);
    texts.set(item.messageId, message.text);
    for (const old of caught.splice(CHAT_FILTER_LIMITS.maxCaught)) texts.delete(old.messageId);
    deps.panel.add({
      caught: { ...item },
      text: message.text,
      user: { id: user.id, login: user.login, displayName: user.displayName, roles: [...(user.roles ?? [])] },
      display: message.display ?? null,
    });
    log.debug("a chat filter caught a message", { filter: item.filter, time: count });
    changed();
    flooded ||= waitingCount() >= MAX_WAITING;
    if (flooded) leave(item);
    else {
      waiting.set(user.id, [...(waiting.get(user.id) ?? []), { item, channel, seconds }]);
      next();
    }
    return true;
  }

  // ---------- settings ----------

  /** What the streamer changes while family friendly is on stays as they have it when it is switched off. */
  async function touched(keys: readonly (keyof FamilyBefore)[], keep: Keep): Promise<void> {
    if (keys.length === 0 || !familyOn()) return;
    await keep(familyFriendlyArea, (current) => {
      const before = { ...current.before };
      for (const key of keys) delete before[key];
      return { ...current, before };
    });
  }

  const changedBetween = (before: StoredChatFilters, after: StoredChatFilters): (keyof FamilyBefore)[] => [
    ...CHAT_FILTER_IDS.filter((id) => before[id].on !== after[id].on),
    ...(before.cover !== after.cover ? (["cover"] as const) : []),
    ...(before.swearing.level !== after.swearing.level ? (["level"] as const) : []),
  ];

  type Keep = <T extends object>(area: AreaDefinition<T>, change: (now: T) => T) => Promise<void>;
  /** Every part of the change is made, whether the disk takes it or not. What can't be written is in use all the same, and the streamer is told. */
  async function keeping(change: (keep: Keep) => Promise<unknown>): Promise<ChatFiltersState> {
    let failed: unknown = null;
    await change((area, next) =>
      deps.settings.update(area, next).catch((err: unknown) => {
        if (unsavedWords(err) === null) throw err;
        failed ??= err;
      }),
    );
    if (failed !== null) throw new ChatFiltersError(unsavedWords(failed)!);
    return service.state();
  }

  const save = (patch: ChatFilterSave): Promise<ChatFiltersState> => keeping((keep) => write(patch, keep));
  async function write(patch: ChatFilterSave, keep: Keep): Promise<void> {
    const sites = patch.links?.sites?.map((typed) => {
      const site = siteFrom(typed);
      if (!site) throw new ChatFiltersError(`"${typed.slice(0, 60)}" is not a site. Type it like example.com, or paste a link to it.`);
      return site;
    });
    const never = patch.swearing?.never?.map((word) => word.trim().replace(/\s+/g, " ")).filter((word) => word !== "");
    const { swearing, links, capitals, emotes, leaveAlone, ...rest } = patch;
    const { sites: _typed, ...otherLinks } = links ?? {};
    const before = stored();
    await keep(chatFiltersArea, (current) => ({
      ...current,
      ...rest,
      swearing: { ...current.swearing, ...swearing, ...(never ? { never: unique(never) } : {}) },
      links: { ...current.links, ...otherLinks, ...(sites ? { sites: unique(sites) } : {}) },
      capitals: { ...current.capitals, ...capitals },
      emotes: { ...current.emotes, ...emotes },
      leaveAlone: { ...current.leaveAlone, ...leaveAlone },
    }));
    await touched(changedBetween(before, stored()), keep);
  }

  /** "Put it back on" for what is kept here. It is the switch's doing again, so switching that off goes back to how it was just now. */
  async function putBack(part: "filters" | "cover"): Promise<void> {
    const s = stored();
    const off = part === "cover" ? (s.cover ? [] : (["cover"] as const)) : CHAT_FILTER_IDS.filter((id) => !s[id].on);
    if (off.length === 0 || !familyOn()) return;
    await keeping(async (keep) => {
      await write(part === "cover" ? { cover: true } : Object.fromEntries(off.map((id) => [id, { on: true }])), keep);
      await keep(familyFriendlyArea, (current) =>
        current.on ? { ...current, before: { ...current.before, ...Object.fromEntries(off.map((key) => [key, false])) } } : current,
      );
    });
  }

  let switching: Promise<unknown> = Promise.resolve();
  function setFamily({ on, level }: FamilySetParams): Promise<ChatFiltersState> {
    const run = async (keep: Keep): Promise<void> => {
      const was = deps.settings.get(familyFriendlyArea);
      if (on && !was.on) {
        const s = stored();
        // How it all was, first (lesson 7).
        const before: FamilyBefore = {
          swearing: s.swearing.on,
          links: s.links.on,
          capitals: s.capitals.on,
          emotes: s.emotes.on,
          cover: s.cover,
          level: s.swearing.level,
        };
        await keep(familyFriendlyArea, (current) => ({ ...current, on: true, before }));
        await keep(chatFiltersArea, (c) => ({
          ...c,
          swearing: { ...c.swearing, on: true, level: level ?? c.swearing.level },
          links: { ...c.links, on: true },
          capitals: { ...c.capitals, on: true },
          emotes: { ...c.emotes, on: true },
          cover: true,
        }));
        log.info("family friendly switched on");
      } else if (!on && was.on) {
        const b = was.before ?? {};
        await keep(chatFiltersArea, (c) => ({
          ...c,
          swearing: { ...c.swearing, on: b.swearing ?? c.swearing.on, level: level ?? b.level ?? c.swearing.level },
          links: { ...c.links, on: b.links ?? c.links.on },
          capitals: { ...c.capitals, on: b.capitals ?? c.capitals.on },
          emotes: { ...c.emotes, on: b.emotes ?? c.emotes.on },
          cover: b.cover ?? c.cover,
        }));
        await keep(familyFriendlyArea, (current) => ({ ...current, on: false, before: null }));
        log.info("family friendly switched off");
      } else if (level) await write({ swearing: { level } }, keep);
      // Twitch takes as long as it takes: the card's lines say how each is going.
      void family.settle();
    };
    const result = switching.then(
      () => keeping(run),
      () => keeping(run),
    );
    switching = result.catch(() => undefined);
    return result;
  }

  // ---------- buttons ----------

  const refused = (reason: string, feature: TwitchFeature | null = null): ChatFilterResult => ({ ok: false, reason, feature });
  const did = (done: string): ChatFilterResult => ({ ok: true, done });

  async function answer({ messageId, answer }: ChatFilterAnswerParams): Promise<ChatFilterResult> {
    const item = caught.find((c) => c.messageId === messageId);
    if (!item) return refused("That was too long ago: ShowSteward no longer has it.");
    switch (answer) {
      case "let-through": {
        if (item.filter !== "links") return refused("Only a link can be let through.");
        const seconds = settings().links.permitSeconds;
        permits.set(`#${item.userId}`, { until: now() + seconds * 1000, by: "you" });
        // It was fine after all, so it does not count against them.
        if (!item.letThrough) times.set(item.userId, Math.max(0, (times.get(item.userId) ?? 1) - 1));
        update(item, { letThrough: true });
        return did(`${item.name} can post one link in the next ${seconds === 60 ? "minute" : `${seconds / 60} minutes`}`);
      }
      case "allow-site": {
        if (!item.site) return refused("There is no site in that message.");
        const { sites } = settings().links;
        if (sites.length >= CHAT_FILTER_LIMITS.maxSites) return refused("The list of sites is full. Take one off in Studio, Chat filters, Links.");
        await save({ links: { sites: [...sites, item.site] } });
        return did(`${item.site} is allowed from now on`);
      }
      case "undo-timeout": {
        // Nor for what they wrote before this was pressed.
        for (const work of [...(waiting.get(item.userId) ?? []), ...(atWork.get(item.userId) ?? [])]) work.seconds = 0;
        await timingOut.get(item.userId);
        const result = await deps.moderate({ action: "untimeout", user: { id: item.userId, name: item.name } });
        // It had run out, or a mod ended it.
        if (!result.ok && !result.reason.includes("is not timed out")) return result;
        out.delete(item.userId);
        // Their earlier ones end with it.
        for (const c of caught) if (c.userId === item.userId && c.timeoutSeconds > 0 && !c.timeoutUndone) update(c, { timeoutUndone: true });
        return did(`${item.name} can chat again`);
      }
      case "delete-again": {
        const { flood = false } = item;
        update(item, { status: "deleting", reason: null, feature: null });
        // There may be hundreds from a flood, pressed all at once.
        const problem = await remove(item, flood);
        update(item, problem ? { status: "failed", ...problem } : { status: "deleted", flood: false });
        // Activity said that Twitch did not delete it.
        if (!problem) deps.note({ ...item });
        return problem ? refused(problem.reason, problem.feature) : did("Message deleted");
      }
    }
  }

  /** Messages Twitch would not delete that have gone since. True when Activity lists them, so that line now says so. */
  function gone(which: (item: ChatCaught) => boolean): boolean {
    let listed = false;
    for (const item of caught) {
      if (item.status !== "failed" || !which(item)) continue;
      const noted = item.feature === null && !item.flood;
      update(item, { status: "deleted", reason: null, feature: null, flood: false });
      if (noted) deps.note({ ...item });
      listed ||= noted;
    }
    return listed;
  }

  function heard(event: StreamEvent): boolean {
    const p = (event.payload ?? {}) as {
      messageId?: unknown;
      user?: { id?: unknown } | null;
      permanent?: unknown;
      durationSeconds?: unknown;
      reason?: unknown;
    };
    const userId = typeof p.user?.id === "string" ? p.user.id : "";
    const justTimedOut = now() - (timedOutAt.get(userId) ?? -Infinity) < TIMED_OUT_MS;
    switch (event.type) {
      case "chat.message.deleted": {
        const item = caught.find((c) => c.messageId === p.messageId);
        return item !== undefined && (item.status !== "failed" || gone((c) => c === item));
      }
      case "chat.user.cleared":
        gone((c) => c.userId === userId);
        return justTimedOut;
      case "chat.cleared":
        gone(() => true);
        return false;
      case "twitch.ban": {
        if (justTimedOut && p.permanent !== true && Object.values(FOR_TWITCH).some((reason) => reason === p.reason)) return true;
        // A mod's: a filter's shorter one would end it early.
        const length = p.permanent === true ? Infinity : typeof p.durationSeconds === "number" ? p.durationSeconds * 1000 : 0;
        if (userId !== "" && length > 0) out.set(userId, { since: now(), until: now() + length });
        return false;
      }
      default:
        return false;
    }
  }

  // ---------- Twitch's blocked words (S-36) ----------

  /** Moderators' names, by Twitch id. */
  const names = new Map<string, string>();
  async function lookUpNames(ids: readonly string[]): Promise<void> {
    for (const id of [...new Set(ids)].filter((id) => !names.has(id)).slice(0, 20)) {
      try {
        const { body } = await deps.helix.request<{ data?: { display_name?: unknown }[] } | null>("broadcaster", { path: "users", query: { id } });
        const name = body?.data?.[0]?.display_name;
        if (typeof name === "string") names.set(id, name.slice(0, 64));
      } catch {
        // The list is shown without the name.
        return;
      }
    }
  }

  function wordView(term: BlockedTerm, fromFamily: boolean): BlockedWord {
    const mine = term.moderatorId === null || term.moderatorId === deps.channelId();
    const from = term.expiresAt !== null ? "automod" : fromFamily ? "family" : mine ? "you" : "mod";
    return {
      id: term.id,
      text: term.text,
      swear: findWords(term.text.replace(/\*/g, ""), swearWords("everything")).length > 0,
      from,
      by: from === "mod" ? (names.get(term.moderatorId ?? "") ?? null) : null,
      at: term.createdAt,
      until: term.expiresAt,
    };
  }

  async function changeBlockedWords(run: () => Promise<unknown>, done: string): Promise<ChatFilterResult> {
    try {
      await run();
      return did(done);
    } catch (err) {
      return { ok: false, ...twitchProblem(err, "change your blocked words") };
    }
  }

  // ---------- on stream (O-23) ----------

  let coverLists: { text: WordList; name: WordList } | null = null;
  const coverListeners = new Set<() => void>();
  /** What was covered when last told, "" for nothing. */
  let coverKey = "";
  /** Names already looked at: what is on stream has the same few in it, time after time. */
  const coverNames = new Map<string, string>();
  function coverKeyNow(): string {
    const list = lists();
    return list ? JSON.stringify([list.text, list.name]) : "";
  }
  function forgetCover(): void {
    coverLists = null;
    coverNames.clear();
    if (!started) return;
    const key = coverKeyNow();
    if (key === coverKey) return;
    coverKey = key;
    for (const listener of [...coverListeners]) {
      try {
        listener();
      } catch (err) {
        log.error("a cover listener failed", { error: err instanceof Error ? err.name : "unknown" });
      }
    }
  }
  function lists(): { text: WordList; name: WordList } | null {
    const s = stored();
    if (!s.cover) return null;
    if (!coverLists) {
      // "It covers the level chosen on S-34, your Blocked words, and anything in ShowSteward's own replies."
      const blocked = deps.blockedTerms.words();
      const text = swearWords(s.swearing.level, s.swearing.never);
      const name = namesList(s.swearing.level, s.swearing.never);
      coverLists = { text: { ...text, words: [...text.words, ...blocked] }, name: { ...name, words: [...name.words, ...blocked] } };
    }
    return coverLists;
  }

  function tidy(): void {
    const before = now() - KEEP_CAUGHT_MS + 1;
    deps.panel.forget(before);
    const kept = caught.filter((c) => c.at >= before);
    if (kept.length !== caught.length) caught.splice(0, caught.length, ...kept);
    for (const id of [...texts.keys()]) if (!caught.some((c) => c.messageId === id)) texts.delete(id);
    for (const [id, at] of timedOutAt) if (now() - at > TIMED_OUT_MS) timedOutAt.delete(id);
    for (const [id, { until }] of out) if (until <= now()) out.delete(id);
    const oldest = Math.min(...caught.map((c) => c.at));
    cancelTidy = schedule(tidy, Math.min(TIDY_EVERY_MS, oldest + KEEP_CAUGHT_MS - now()));
  }

  /** Another channel's viewers are not this one's, and nothing from its chat is dealt with or shown here. */
  function forgetChannel(next: string): void {
    timesFor = next;
    for (const map of [times, permits, openPermits, texts, timedOutAt, out, waiting]) map.clear();
    deps.panel.forget(Infinity);
    caught.length = 0;
    total = 0;
    saidAt = -Infinity;
    flooded = false;
    floodNotedAt = -Infinity;
  }

  const service: ChatFilters = {
    start() {
      if (started) return;
      started = true;
      forgetCover();
      let latest = stored();
      let before = latest;
      cleanups.push(
        deps.settings.subscribe(chatFiltersArea, (next) => {
          before = latest;
          latest = next;
          forgetCover();
          changed();
        }),
        // Filters from a set-up file or a backup are the streamer's doing too.
        deps.settings.onReplaced((areas) => {
          if (areas.includes(chatFiltersArea.name))
            touched(changedBetween(before, latest), (area, next) => deps.settings.update(area, next)).catch(() => undefined); // logged there
        }),
        deps.settings.subscribe(familyFriendlyArea, changed),
      );
      tidy();
      service.twitchChanged();
    },

    stop() {
      started = false;
      for (const cleanup of cleanups.splice(0)) cleanup();
      cancelTell?.();
      cancelTell = null;
      cancelTidy?.();
      family.stop();
      waiting.clear();
    },

    check,

    state() {
      const s = settings();
      const on = familyOn();
      const line = (id: "filters" | "cover", asItSays: boolean): FamilyPart => ({
        id,
        status: !on ? "off" : asItSays ? "done" : "changed",
        reason: null,
        feature: null,
      });
      const allOn = CHAT_FILTER_IDS.every((id) => s[id].on);
      const terms = deps.blockedTerms.list();
      const familyWords = terms.filter(family.added()).length;
      const connected = deps.channelId() !== null;
      return {
        settings: s,
        family: { on, parts: [line("filters", allOn), line("cover", s.cover), family.part("automod"), family.part("blocked-words")] },
        connected,
        needs: connected && !deps.hasFeature("moderation") ? "moderation" : null,
        automod: family.automod(),
        blockedWords: { own: deps.blockedTerms.known() ? terms.length - familyWords : null, family: familyWords, revision },
        permit: deps.permitCommand(),
        caught: { total, newest: caught.slice(0, total).map((c) => ({ ...c })) },
      };
    },

    opened() {
      if (deps.channelId() === null || now() - lookedAt < LOOK_AGAIN_MS) return;
      lookedAt = now();
      void family.refreshAutomod();
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    save,
    setFamily,

    async retryFamily(part) {
      if (part === "automod" || part === "blocked-words") void family.retry(part);
      else await putBack(part);
      return service.state();
    },

    tryMessage(text, only) {
      const s = settings();
      const parts = partsOf(text);
      const on = CHAT_FILTER_IDS.filter((id) => s[id].on);
      const found = only ? caughtBy(parts, s, [only]) : (caughtBy(parts, s, on) ?? caughtBy(parts, s));
      return { filter: found?.filter ?? null, because: found?.because ?? null, off: found ? !s[found.filter].on : false };
    },

    swearWords(level) {
      const bare = (word: string): string => word.replace(/\*/g, "");
      return [...new Set(wordsOf(level))].sort((a, b) => bare(a).localeCompare(bare(b), "en"));
    },

    answer,
    said: (messageId) => texts.get(messageId)?.slice(0, 1500) ?? null,
    heard,

    permit(name, by, span = "next") {
      const login = loginOf(name);
      if (!/^[\p{L}\p{N}_]{1,64}$/u.test(login)) return;
      if (span === "minute") openPermits.set(login, { until: now() + OPEN_PERMIT_MS, by: by.slice(0, 64) });
      else permits.set(login, { until: now() + settings().links.permitSeconds * 1000, by: by.slice(0, 64) });
    },

    async setAutomod(level) {
      const problem = await family.setAutomod(level);
      return problem ? { ok: false, ...problem } : did(level === 0 ? "AutoMod is off" : `AutoMod is at level ${level}`);
    },

    async listBlockedWords() {
      const changeNeeds = deps.hasFeature("blocked-terms-manage") ? null : ("blocked-terms-manage" as const);
      const cannot = (reason: string, feature: TwitchFeature | null = null): BlockedWordsList => ({ words: null, reason, feature, changeNeeds });
      if (deps.channelId() === null) return cannot("Connect Twitch to see your blocked words.");
      if (!deps.hasFeature("blocked-terms")) return cannot("Twitch asks you once before ShowSteward can see this list.", "blocked-terms");
      if (!deps.blockedTerms.known()) await deps.blockedTerms.refresh();
      if (!deps.blockedTerms.known()) return cannot("Twitch didn't send your blocked words. Try again in a moment.");
      const terms = deps.blockedTerms.list().slice(0, CHAT_FILTER_LIMITS.maxBlockedWords);
      await lookUpNames(terms.flatMap((t) => (t.moderatorId && t.moderatorId !== deps.channelId() && t.expiresAt === null ? [t.moderatorId] : [])));
      const fromFamily = family.added();
      const words = terms.filter((t) => t.id !== "").map((t) => wordView(t, fromFamily(t)));
      return { words: words.sort((a, b) => (b.at ?? 0) - (a.at ?? 0)), reason: null, feature: null, changeNeeds };
    },

    async addBlockedWord(typed) {
      const text = typed.trim().replace(/\s+/g, " ");
      if (text.replace(/\*/g, "").trim().length < CHAT_FILTER_LIMITS.minBlockedWord)
        return refused("Type at least two letters: Twitch does not block shorter words.");
      if (text.length > CHAT_FILTER_LIMITS.maxBlockedWord) return refused("That is too long: Twitch blocks words and phrases of up to 500 characters.");
      if (/\S\*\S/.test(text)) return refused("Put * at the start or the end of the word, not in the middle.");
      if (deps.blockedTerms.list().some((t) => t.text.toLowerCase() === text.toLowerCase())) return refused("That is on the list already.");
      return changeBlockedWords(() => deps.blockedTerms.add(text), "Blocked");
    },

    removeBlockedWord: (id) => changeBlockedWords(() => deps.blockedTerms.remove(id), "Taken off the list"),

    newStream() {
      times.clear();
      permits.clear();
      openPermits.clear();
      total = 0;
      changed();
    },

    twitchChanged() {
      const id = deps.channelId();
      const features = (["automod-settings", "blocked-terms", "blocked-terms-manage", "moderation"] as const).filter(deps.hasFeature);
      const key = [id ?? "", ...features].join();
      if (key === twitchKey) return;
      twitchKey = key;
      if (id !== null && id !== timesFor) forgetChannel(id);
      forgetCover();
      lookedAt = now();
      void family.refreshAutomod();
      void family.settle();
      changed();
    },

    blockedWordsChanged() {
      revision++;
      forgetCover();
      changed();
    },

    changed,

    cover: {
      on: () => stored().cover,
      text(text) {
        const list = lists();
        return list ? (coverParts([text], list.text, list.name)[0] ?? text) : text;
      },
      parts(parts) {
        const list = lists();
        return list ? coverParts(parts, list.text, list.name) : parts;
      },
      name(name) {
        const list = lists();
        if (!list) return name;
        let shown = coverNames.get(name);
        if (shown === undefined) {
          if (coverNames.size >= 1000) coverNames.clear();
          shown = findWords(name, list.name).length > 0 ? COVERED_NAME : name;
          coverNames.set(name, shown);
        }
        return shown;
      },
      reply(text) {
        const list = lists();
        if (!list) return text;
        const coverPiece = (piece: string): string => coverParts([piece], list.text, list.name)[0] ?? piece;
        let out = "";
        let at = 0;
        for (const [from, to] of linkPlaces(text)) {
          out += coverPiece(text.slice(at, from)) + text.slice(from, to);
          at = to;
        }
        return out + coverPiece(text.slice(at));
      },
      subscribe(listener) {
        coverListeners.add(listener);
        return () => void coverListeners.delete(listener);
      },
      words: () => lists()?.text ?? null,
    },
  };
  return service;
}
