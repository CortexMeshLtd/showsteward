/**
 * The desk (decision record 64): what each mod action and question does. Every action is checked here, at the moment of
 * acting, against the actor the link gives (never what the page says about itself): its tick (MOD_ACTION_TICK), the
 * panic button's own "Let them" for Custom, what can be prepared while ShowSteward is closed, and what is never for mods.
 * It is done through the same Core functions the streamer's own windows use, and writes its Activity line (D-50) with the
 * mod's name, and Undo where something can be put back.
 *
 * Undo (lessons 98 and 222): each one remembers what the thing was before and what the mod left, and puts back the same
 * thing only while it is still as the mod left it. Otherwise it says what changed since and leaves it to the streamer.
 * Undo records live in memory: after a restart, Activity drops their buttons (`withoutUndo`).
 */
import { randomUUID } from "node:crypto";
import {
  MODVIEW_LIMITS,
  MOD_ACTION_TICK,
  MOD_TICK_INFO,
  deckButtons,
  isHeldType,
  modActionSchema,
  modAskSchema,
  type ActivityIcon,
  type DeckSettings,
  type GamesSettings,
  type ModAction,
  type ModAsk,
  type ModChatLine,
  type ModCopy,
  type ModHeldInside,
  type ModRaidSuggestion,
  type ModRefusal,
  type ModView,
  type ModViewData,
  type ModWho,
  type QuoteView,
  type Reward,
  type RegularWho,
  type Wheel,
} from "@showsteward/protocol";
import type { Activity, ModLine } from "../activity/index.js";
import type { ChatFilters } from "../chat-filters/index.js";
import type { Games, Points } from "../points/index.js";
import type { Mixer } from "../mixer/index.js";
import { NOTHING_PLAYED, playsNow } from "../music/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Quotes } from "../quotes/index.js";
import type { Regulars, RemovedModNote } from "../regulars/index.js";
import type { CallCore, RemoteRunner } from "../remote-actions/index.js";
import type { Wheels } from "../wheels/index.js";
import { GIVEN_LINE } from "./desk-activity.js";
import { createGiveawayDesk, type GiveawayDeskDeps } from "./desk-giveaways.js";
import { createMixerDesk } from "./desk-mixer.js";
import { deckPressNever, partNeverForMods, type RuleLookup, type ShowNow } from "./desk-never.js";
import {
  gamesChangeWords,
  gamesVersion,
  modGamesOf,
  modGamesProblem,
  modRewardOf,
  modWheelOf,
  modWheelProblem,
  rewardChangeWords,
  rewardVersion,
  wheelChangeWords,
  wheelNowWords,
  wheelVersion,
  withModGames,
  withModReward,
  withModWheel,
} from "./desk-parts.js";
import { createDeskViews, type ChatFeed, type DeskViews } from "./desk-views.js";
import { clip, lengthWords, plural, versionOf } from "./desk-words.js";
import type { HeldCheck, ModActor, ModAnswer, ModDesk } from "./types.js";

/** Something a view shows changed: `views` are the ones to send again. */
export interface DeskWatch {
  views: readonly ModView[];
  subscribe(listener: () => void): () => void;
}

export interface ModDeskDeps {
  /** The Core's own methods, through the same checks as the windows (remote-actions' CallCore). */
  call: CallCore;
  activity: Pick<Activity, "noteMod" | "settleModUndo" | "settleModOpen" | "noteModByYou" | "list" | "subscribe">;
  wheels: Pick<Wheels, "state" | "save" | "setOn" | "spin" | "create" | "remove" | "subscribe">;
  games: Pick<Games, "state" | "save" | "subscribe" | "raffle">;
  /** Giveaways (decision 68): run, drawn and changed through the module's own methods, with the mod as the actor. */
  giveaways: GiveawayDeskDeps["giveaways"];
  points: Pick<Points, "state" | "change" | "list" | "viewer" | "subscribe" | "bookOwner">;
  quotes: Pick<Quotes, "state" | "list" | "add" | "edit" | "remove" | "restore" | "subscribe">;
  regulars: Pick<Regulars, "state" | "person" | "list" | "setModNote" | "removeModNote" | "restoreModNote" | "giveRole" | "subscribe">;
  chatFilters: Pick<ChatFilters, "permit" | "answer" | "said" | "state" | "subscribe">;
  /** The rules, for what a deck button for a command or rule would run (judged at each press). */
  rules: RuleLookup;
  /** The running order as it is now, for what moving it would start (decision 71). */
  show: () => ShowNow | null;
  deck: () => DeckSettings;
  /** The deck's runner, for deck buttons, clips and markers. */
  runner: Pick<RemoteRunner, "run">;
  /** The chat panel's lines and their changes. */
  chat: ChatFeed;
  /** The mixer (MV-20): its volumes and mutes as viewers hear them, and nothing else of it. */
  mixer: Pick<Mixer, "state" | "update" | "subscribe">;
  /** The signed-in channel, for "the streamer". */
  streamer: () => { login: string; name: string } | null;
  live: () => boolean;
  /** What views watch (rewards, polls, the queue, ...): a change sends the views again. */
  watch?: readonly DeskWatch[];
  clock: Clock;
  logger: Logger;
  /** Tests pass their own timers. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

/** The desk as the Core holds it: the ModDesk, and its start and stop. */
export interface ModDeskRunning extends ModDesk {
  start(): void;
  stop(): void;
  /**
   * D-51: a clash left for later ("Not now"): a line in Activity with Choose until it is answered. Returns the line's id,
   * for `noteClash`'s `lineId`.
   */
  noteClashLater(mod: ModWho, what: string, clashId: string): string;
}

/** The changes a refusal names, as the page shows them (MV-10). */
const REFUSED_WORDS: Readonly<Record<ModRefusal, string>> = {
  "not-allowed": "The streamer hasn't given you that.",
  "changed-first": "Someone else changed it first. Look at it again and make your change.",
  "not-found": "That isn't there any more.",
  "not-now": "That can't be done now.",
  invalid: "That can't be done as it was sent.",
  failed: "That didn't work.",
  unknown: "Something went wrong.",
};

class Refusal extends Error {
  constructor(
    readonly refusal: ModRefusal,
    message?: string,
  ) {
    super(message ?? REFUSED_WORDS[refusal]);
  }
}
const refuse = (refusal: ModRefusal, words?: string): never => {
  throw new Refusal(refusal, words);
};

/** One change that can be put back. */
interface UndoRecord {
  /** "Punishments": for "Punishments has changed again since". */
  what: string;
  /** "open the wheel to change it by hand". */
  byHand: string;
  at: number;
  /**
   * For something each channel has its own of, here or on Twitch: the channel it was changed on (channelNow), the only one
   * it is put back on. Left out for what every channel shares: wheels, games, saved giveaways and the panic button.
   */
  channel?: string | null;
  /** null while it is still as the mod left it; otherwise what changed, in words ("Rookwood changed it at 20:55."). */
  check(): string | null | Promise<string | null>;
  /** Puts it back; null when it did, or why not. */
  putBack(): string | null | Promise<string | null>;
  /** The streamer's own line once it is put back. */
  done: (string | [string])[];
  icon: ActivityIcon;
}

const MOST_UNDOS = 500;
/** An Undo pressed, or a change that waited for Twitch, with another channel signed in than the one it was for. */
const OTHER_CHANNEL_UNDO = "That was changed on another channel. Sign in to that channel on Twitch to undo it.";
const OTHER_CHANNEL_NOW = "Another Twitch channel signed in just then, so nothing was changed.";
const VIEW_COALESCE_MS = 250;
const RAID_SWEEP_MS = 30_000;
const DEVICE_WORDS = { phone: "on a phone", computer: "on a computer", showsteward: "in ShowSteward" } as const;
const CAUGHT_WHY: Readonly<Record<string, string>> = { swearing: "Swearing", links: "A link", capitals: "Capitals", emotes: "Too many emotes" };

export function createModDesk(deps: ModDeskDeps): ModDeskRunning {
  const log = deps.logger.child("mod-desk");
  const now = (): number => deps.clock.now().getTime();
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });

  const undos = new Map<string, UndoRecord>();
  /** Who last changed something through the desk, by key ("wheel:wh-…"), for an Undo refused (D-50). */
  const changedBy = new Map<string, { name: string; at: number }>();
  /** Held changes made at the start: their line's words and Undo, gathered by noteHeld (D-51). */
  const heldLines = new WeakMap<object, { words: (string | [string])[]; undoId: string | null }>();
  /** The last held change made for each mod, for a clash the streamer answered with theirs (D-51): its line and Undo. */
  const lastHeld = new Map<string, { words: (string | [string])[]; undoId: string | null; icon: ActivityIcon; at: number }>();
  /** Caught messages a mod asked to see ("Show"), by mod. */
  const shown = new Map<string, Set<string>>();
  /** Mods' notes the streamer deleted (D-09-mods), for their Undo: by viewer and mod, the newest few, until a restart. */
  const deletedNotes = new Map<string, { who: RegularWho; removed: RemovedModNote }>();
  const noteKey = (viewerId: string, byUserId: string): string => `${viewerId}:${byUserId}`;
  /** Bans and time-outs made on the mod view, for "Banned today by PixelWarden" (MV-11). */
  const bans = new Map<string, { at: number; by: string }>();
  /** "What you did today" (MV-03), by mod. */
  const today = new Map<string, { at: number; words: string }[]>();

  // ------------------------------------------------------------ views, changed

  const viewListeners = new Set<(changed: ReadonlySet<ModView>) => void>();
  let pendingViews = new Set<ModView>();
  let viewTimer: (() => void) | null = null;
  function changed(...views: ModView[]): void {
    for (const v of views) pendingViews.add(v);
    if (viewTimer) return;
    viewTimer = setTimer(() => {
      viewTimer = null;
      const sent = pendingViews;
      pendingViews = new Set();
      for (const listener of viewListeners) {
        try {
          listener(sent);
        } catch (err) {
          log.warn("a mod view listener failed", { error: err instanceof Error ? err.message : String(err) });
        }
      }
    }, VIEW_COALESCE_MS);
  }

  // ------------------------------------------------------------ rewards, read from Twitch and kept for the copy

  let rewardsKept: Reward[] = [];
  async function rewardsNow(): Promise<Reward[]> {
    const page = await deps.call("rewards.list", {});
    if (page.status === "ready") rewardsKept = page.rewards;
    return page.rewards;
  }

  // ------------------------------------------------------------ lines

  const modOf = (actor: ModActor) => ({ login: actor.who.login, name: actor.who.name });
  /**
   * Writes a mod's line, or keeps it for noteHeld when the change was prepared while ShowSteward was closed. `words`
   * follow the mod's name: "changed the wheel ", ["Punishments"].
   */
  function line(
    actor: ModActor,
    action: object,
    words: (string | [string])[],
    icon: ActivityIcon,
    extra: Omit<ModLine, "by" | "how" | "words" | "icon"> & { how?: string } = {},
  ): void {
    did(actor, words.map((w) => (typeof w === "string" ? w : w[0])).join(""));
    if (actor.held) {
      heldLines.set(action, { words, undoId: extra.undoId ?? null });
      lastHeld.set(actor.who.userId, { words, undoId: extra.undoId ?? null, icon, at: now() });
      return;
    }
    const { how, ...rest } = extra;
    deps.activity.noteMod({ by: modOf(actor), how: how ?? "mod view", words: [[actor.who.name], " ", ...words], icon, ...rest });
    changed("home", "activity");
  }

  /** "What you did today" (MV-03). */
  function did(actor: ModActor, words: string): void {
    const mine = today.get(actor.who.userId) ?? [];
    today.set(actor.who.userId, [{ at: now(), words: clip(words, 600) }, ...mine].slice(0, 50));
    changed("home");
  }

  function keepUndo(record: Omit<UndoRecord, "at">): string {
    const id = randomUUID();
    undos.set(id, { ...record, at: now() });
    while (undos.size > MOST_UNDOS) {
      const oldest = undos.keys().next().value!;
      undos.delete(oldest);
      deps.activity.settleModUndo(oldest, false);
    }
    return id;
  }

  /** What changed since, for an Undo refused: who, when the desk knows. */
  const sinceWords = (key: string, at: number): string => {
    const last = changedBy.get(key);
    return last && last.at > at
      ? `${last.name} changed it at ${new Date(last.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.`
      : "It was changed after that.";
  };
  const mark = (key: string, actor: ModActor): void => void changedBy.set(key, { name: actor.who.name, at: now() });

  // ------------------------------------------------------------ giveaways (decision 68, MV-19)

  const giveawayDesk = createGiveawayDesk({
    giveaways: deps.giveaways,
    games: deps.games,
    points: deps.points,
    now,
    refuse,
    line: (actor, action, words, icon, extra) => line(actor, action, words, icon, extra),
    did,
    keepUndo,
    mark,
    sinceWords,
  });

  // ------------------------------------------------------------ the mixer (decision 88, MV-20)

  const mixerDesk = createMixerDesk({
    mixer: deps.mixer,
    streamer: () => deps.streamer()?.name ?? "the streamer",
    now,
    refuse,
    line: (actor, action, words, icon, extra) => line(actor, action, words, icon, extra),
    keepUndo,
    dropUndo: (undoId) => void (undos.delete(undoId) && deps.activity.settleModUndo(undoId, false)),
    mark,
    sinceWords,
    noteByYou: (words, icon) => deps.activity.noteModByYou({ words, icon }),
    changed: () => changed("live"),
  });

  // ------------------------------------------------------------ viewers

  /** The channel a change reaches now: its balances, roles, notes and quotes, and what is on Twitch. */
  const channelNow = (): string | null => deps.points.bookOwner();

  /**
   * A viewer named by the page, with their Twitch id: from Viewers when ShowSteward knows them, from Twitch otherwise.
   * Refuses when another channel signed in while Twitch was asked: the change was meant for the one before.
   */
  async function viewerOf(viewer: { id?: string | undefined; login: string }): Promise<RegularWho> {
    const kept = deps.regulars.list({ find: viewer.login, show: "all", role: null, order: "last" }).people.find((p) => p.login.toLowerCase() === viewer.login);
    if (kept && (!viewer.id || kept.id === viewer.id)) return { id: kept.id, login: kept.login, name: kept.name };
    const target = viewer.id ? { id: viewer.id } : { login: viewer.login };
    const channel = channelNow();
    const found = await deps.call("chat.getUser", { user: target });
    if (channelNow() !== channel) return refuse("not-now", OTHER_CHANNEL_NOW);
    if (!found.ok) return refuse("not-found", `${viewer.login} couldn't be found on Twitch.`);
    if (found.user.login.toLowerCase() !== viewer.login) return refuse("invalid", "That viewer's name and id don't match.");
    return { id: found.user.id, login: found.user.login.toLowerCase(), name: found.user.displayName || found.user.login };
  }

  /**
   * Their name as they write it, for a line about something done already (decision 108): what they said last has it, else
   * Viewers, else Twitch. The page's own word for it isn't taken. Twitch not answering leaves their login.
   */
  async function nameOf(viewer: { id?: string | undefined; login: string }): Promise<string> {
    const said = deps.chat.entries().findLast((e) => e.user?.login.toLowerCase() === viewer.login)?.user;
    if (said) return said.displayName;
    const kept = deps.regulars.list({ find: viewer.login, show: "all", role: null, order: "last" }).people.find((p) => p.login.toLowerCase() === viewer.login);
    if (kept) return kept.name;
    const found = await deps.call("chat.getUser", { user: { login: viewer.login } }).catch(() => null);
    return found?.ok && found.user.login.toLowerCase() === viewer.login ? found.user.displayName || viewer.login : viewer.login;
  }

  const userTarget = (viewer: { id?: string | undefined; login: string }) => (viewer.id ? { id: viewer.id } : { login: viewer.login });

  // ------------------------------------------------------------ the actions

  type Done = string;

  async function run(actor: ModActor, action: ModAction, original: object): Promise<Done> {
    const name = actor.who.name;
    // Read before anything is waited for: the channel this change is meant for, and the only one its Undo works on.
    const channel = channelNow();
    const onTwitch = { how: `mod view, on Twitch as ${name}` };
    switch (action.type) {
      // ---- Chat (MV-04, MV-15): done by the page on Twitch as the mod; the Core writes the line.
      case "did.delete":
        line(actor, original, ["deleted a message from ", [await nameOf(action.viewer)]], "ban", {
          ...onTwitch,
          echo: { kind: "delete", messageId: action.messageId },
        });
        return "Message deleted.";
      case "did.timeout": {
        bans.set(action.viewer.login, { at: now(), by: name });
        const them = await nameOf(action.viewer);
        const undoId = keepUndo({
          what: `${them}'s time-out`,
          byHand: "change it from their viewer card",
          channel,
          check: () => null,
          putBack: async () => {
            const done = await deps.call("chat.moderate", { action: "untimeout", user: userTarget(action.viewer) });
            return done.ok ? null : done.reason;
          },
          done: ["You ended ", [them], `'s time-out from ${name}`],
          icon: "clock",
        });
        const reason = action.reason.trim();
        line(actor, original, ["timed out ", [them], ` for ${lengthWords(action.seconds)}`, ...(reason ? [`: "${clip(reason, 200)}"`] : [])], "clock", {
          ...onTwitch,
          undoId,
          echo: { kind: "ban", userId: action.viewer.id ?? "", login: action.viewer.login },
          ...(action.viewer.id ? { person: { id: action.viewer.id, login: action.viewer.login, name: them } } : {}),
        });
        return `${them} timed out.`;
      }
      case "did.ban": {
        bans.set(action.viewer.login, { at: now(), by: name });
        const them = await nameOf(action.viewer);
        const undoId = keepUndo({
          what: `${them}'s ban`,
          byHand: "change it from their viewer card",
          channel,
          check: () => null,
          putBack: async () => {
            const done = await deps.call("chat.moderate", { action: "unban", user: userTarget(action.viewer) });
            return done.ok ? null : done.reason;
          },
          done: ["You unbanned ", [them], `, banned by ${name}`],
          icon: "ban",
        });
        const reason = action.reason.trim();
        line(actor, original, ["banned ", [them], ...(reason ? [`: "${clip(reason, 200)}"`] : [])], "ban", {
          ...onTwitch,
          undoId,
          echo: { kind: "ban", userId: action.viewer.id ?? "", login: action.viewer.login },
        });
        return `${them} banned.`;
      }
      case "did.unban": {
        bans.delete(action.viewer.login);
        const them = await nameOf(action.viewer);
        line(actor, original, ["unbanned ", [them]], "ban", onTwitch);
        return `${them} can chat again.`;
      }
      case "did.warn": {
        const them = await nameOf(action.viewer);
        line(actor, original, ["warned ", [them], `: "${clip(action.reason, 200)}"`], "alert", onTwitch);
        return `${them} warned.`;
      }
      case "did.shoutout": {
        const them = await nameOf(action.channel);
        line(actor, original, ["shouted out ", [them]], "megaphone", onTwitch);
        return `Shouted out ${them}.`;
      }
      case "did.shield":
        line(actor, original, [`turned shield mode ${action.on ? "on" : "off"}`], "shield", {
          ...onTwitch,
          ...(action.on ? { open: "shield-off" as const } : {}),
        });
        changed("chat");
        return action.on ? "Shield mode is on." : "Shield mode is off.";

      // ---- Filters and blocked words (MV-13)
      case "filters.permit": {
        const { links } = deps.chatFilters.state().settings;
        // As for !permit: with the Links filter off there is nothing to let through.
        if (!links.on) return refuse("failed", "The Links filter is off, so ShowSteward isn't stopping anybody's links.");
        const span = action.for ?? "next";
        deps.chatFilters.permit(action.viewer.login, name, span);
        const them = await nameOf(action.viewer);
        if (span === "minute") {
          line(actor, original, ["let ", [them], " post links for 1 minute"], "send");
          return `${them} can post links for 1 minute.`;
        }
        line(actor, original, ["let ", [them], " post one link"], "send");
        return `${them} can post one link in the next ${links.permitSeconds === 60 ? "minute" : lengthWords(links.permitSeconds)}.`;
      }
      case "filters.show": {
        const said = deps.chatFilters.said(action.caughtId);
        if (said === null) return refuse("not-found", "That message is no longer kept.");
        const mine = shown.get(actor.who.userId) ?? new Set<string>();
        mine.add(action.caughtId);
        shown.set(actor.who.userId, mine);
        changed("filters");
        return clip(said, 600);
      }
      case "filters.letPost": {
        const caught = caughtNow().find((c) => c.messageId === action.caughtId);
        if (!caught) return refuse("not-found", "That message is no longer kept.");
        const done = await deps.chatFilters.answer({ messageId: action.caughtId, answer: "let-through" });
        if (!done.ok) return refuse("failed", done.reason);
        line(actor, original, ["let ", [caught.name], "'s caught message through"], "send");
        changed("filters");
        return done.done;
      }
      case "blockedWords.add": {
        const added = await deps.call("blockedWords.add", { text: action.word });
        if (!added.ok) return refuse("failed", added.reason);
        const word = action.word.trim();
        const list = await deps.call("blockedWords.list", {});
        const kept = list.words?.find((w) => w.text.toLowerCase() === word.toLowerCase()) ?? null;
        const undoId = kept
          ? keepUndo({
              what: `The blocked word "${word}"`,
              byHand: "change it in Chat filters",
              channel,
              check: async () => ((await deps.call("blockedWords.list", {})).words?.some((w) => w.id === kept.id) ? null : "It was taken out since."),
              putBack: async () => {
                const done = await deps.call("blockedWords.remove", { id: kept.id });
                return done.ok ? null : done.reason;
              },
              done: ["You took out the blocked word ", [word], `, added by ${name}`],
              icon: "shield",
            })
          : undefined;
        line(actor, original, ["added the blocked word ", [`"${clip(word, 100)}"`]], "shield", undoId ? { undoId } : {});
        changed("filters");
        return added.done;
      }
      case "blockedWords.remove": {
        const list = await deps.call("blockedWords.list", {});
        const word = list.words?.find((w) => w.id === action.id);
        if (!word) return refuse("not-found", "That blocked word has gone already.");
        const done = await deps.call("blockedWords.remove", { id: action.id });
        if (!done.ok) return refuse("failed", done.reason);
        const undoId = keepUndo({
          what: `The blocked word "${word.text}"`,
          byHand: "change it in Chat filters",
          channel,
          check: async () =>
            (await deps.call("blockedWords.list", {})).words?.some((w) => w.text.toLowerCase() === word.text.toLowerCase())
              ? "It was added again since."
              : null,
          putBack: async () => {
            const again = await deps.call("blockedWords.add", { text: word.text });
            return again.ok ? null : again.reason;
          },
          done: ["You put back the blocked word ", [word.text], `, taken out by ${name}`],
          icon: "shield",
        });
        line(actor, original, ["took out the blocked word ", [`"${clip(word.text, 100)}"`]], "shield", { undoId });
        changed("filters");
        return done.done;
      }

      // ---- Viewers (MV-11)
      case "viewers.giveRole": {
        const who = await viewerOf(action.viewer);
        const role = deps.regulars.state().roles.find((r) => r.id === action.roleId);
        if (!role) return refuse("not-found", "That role has been deleted.");
        const had = (deps.regulars.person(who.id).person?.roles ?? []).includes(role.id);
        if (had === action.give) return action.give ? `${who.name} has ${role.name} already.` : `${who.name} doesn't have ${role.name}.`;
        const done = await deps.regulars.giveRole(who, role.id, action.give);
        if (!done.ok) return refuse("failed", done.reason);
        const undoId = keepUndo({
          what: `${who.name}'s role ${role.name}`,
          byHand: "change it on their viewer card",
          channel,
          check: () => ((deps.regulars.person(who.id).person?.roles ?? []).includes(role.id) === action.give ? null : "It was changed after that."),
          putBack: async () => {
            const back = await deps.regulars.giveRole(who, role.id, !action.give);
            return back.ok ? null : back.reason;
          },
          done: action.give
            ? ["You took ", [role.name], " from ", [who.name], ` again, given by ${name}`]
            : ["You gave ", [who.name], " ", [role.name], ` again, taken by ${name}`],
          icon: "user",
        });
        line(actor, original, action.give ? ["gave ", [who.name], " the role ", [role.name]] : ["took the role ", [role.name], " from ", [who.name]], "user", {
          undoId,
          person: who,
        });
        changed("viewers");
        return action.give ? `${who.name} has ${role.name} now.` : `${who.name} no longer has ${role.name}.`;
      }
      case "viewers.note": {
        const who = await viewerOf(action.viewer);
        const note = action.note && action.note.trim() !== "" ? action.note.trim() : null;
        const done = await deps.regulars.setModNote(who, { userId: actor.who.userId, login: actor.who.login, name }, note);
        if (!done.ok) return refuse("failed", done.reason);
        line(actor, original, note ? ["added a note on ", [who.name]] : ["deleted their note on ", [who.name]], "edit", {
          open: "note",
          target: who.id,
          person: who,
        });
        changed("viewers");
        return note ? `Your note on ${who.name} is kept.` : `Your note on ${who.name} is deleted.`;
      }

      // ---- The quote book (MV-12)
      case "quotes.add": {
        const done = await deps.quotes.add({ text: action.text, by: action.who, game: action.game, at: now() }, name);
        if (!done.ok) return refuse("failed", done.reason);
        const number = done.id;
        const undoId =
          number === null
            ? undefined
            : keepUndo({
                what: `Quote #${number}`,
                byHand: "change it in the quote book",
                channel,
                check: () => {
                  const q = quoteNow(number);
                  return q && q.text === action.text.trim() ? null : "It was changed after that.";
                },
                putBack: async () => {
                  const gone = await deps.quotes.remove(number, { quiet: true });
                  return gone.ok ? null : gone.reason;
                },
                done: ["You deleted quote ", [`#${number}`], `, added by ${name}`],
                icon: "quote",
              });
        line(actor, original, [`added quote `, [`#${number ?? "?"}`], `: "${clip(action.text, 120)}"`], "quote", undoId ? { undoId } : {});
        changed("quotes");
        return number === null ? "Quote added." : `Quote #${number} added.`;
      }
      case "quotes.edit": {
        if (action.base !== deps.quotes.state().version) return refuse("changed-first");
        const before = quoteNow(action.number);
        if (!before) return refuse("not-found", `There's no quote #${action.number} now.`);
        const done = await deps.quotes.edit({ id: action.number, text: action.text, by: action.who, game: action.game });
        if (!done.ok) return refuse("failed", done.reason);
        const after = quoteNow(action.number);
        const key = `quote:${action.number}`;
        mark(key, actor);
        const at = now();
        const undoId = keepUndo({
          what: `Quote #${action.number}`,
          byHand: "change it in the quote book",
          channel,
          check: () => {
            const q = quoteNow(action.number);
            return q && after && q.text === after.text && q.by === after.by && q.game === after.game ? null : sinceWords(key, at);
          },
          putBack: async () => {
            const back = await deps.quotes.edit({ id: before.id, text: before.text, by: before.by, game: before.game });
            return back.ok ? null : back.reason;
          },
          done: ["You put quote ", [`#${action.number}`], ` back as it was before ${name}'s change`],
          icon: "quote",
        });
        line(actor, original, ["changed quote ", [`#${action.number}`]], "quote", { undoId });
        changed("quotes");
        return `Quote #${action.number} changed.`;
      }
      case "quotes.remove": {
        const before = quoteNow(action.number);
        if (!before) return refuse("not-found", `There's no quote #${action.number} now.`);
        const done = await deps.quotes.remove(action.number, { quiet: true });
        if (!done.ok) return refuse("failed", done.reason);
        const undoId = keepUndo({
          what: `Quote #${action.number}`,
          byHand: "add it again in the quote book",
          channel,
          check: () => (quoteNow(action.number) ? "Its number has been used again since." : null),
          putBack: async () => {
            const back = await deps.quotes.restore(before);
            return back.ok ? null : back.reason;
          },
          done: ["You put back quote ", [`#${action.number}`], `, deleted by ${name}`],
          icon: "quote",
        });
        line(actor, original, ["deleted quote ", [`#${action.number}`]], "quote", { undoId });
        changed("quotes");
        return `Quote #${action.number} deleted.`;
      }

      // ---- Wheels, games and points (MV-05, MV-06)
      case "wheels.spin": {
        const entry = deps.wheels.state().wheels.find((w) => w.wheel.id === action.wheelId);
        if (!entry) return refuse("not-found", "That wheel has been deleted.");
        if (!entry.wheel.on) return refuse("not-now", `${entry.wheel.name} is switched off.`);
        // Its line comes when it lands (Activity reads the landing's `mod`).
        const spun = deps.wheels.spin(action.wheelId, "dashboard", modOf(actor));
        if (!spun.ok) return refuse("not-now", spun.message);
        changed("wheels");
        return spun.message;
      }
      case "wheels.save":
        return saveWheel(actor, action, original);
      case "wheels.setOn": {
        const entry = deps.wheels.state().wheels.find((w) => w.wheel.id === action.wheelId);
        if (!entry) return refuse("not-found", "That wheel has been deleted.");
        if (entry.wheel.on === action.on) return `${entry.wheel.name} is ${action.on ? "on" : "off"} already.`;
        const done = deps.wheels.setOn(action.wheelId, action.on);
        if (!done.ok) return refuse("failed", done.reason);
        const key = `wheel:${action.wheelId}`;
        mark(key, actor);
        const at = now();
        const undoId = keepUndo({
          what: entry.wheel.name,
          byHand: "open the wheel to change it by hand",
          check: () => (deps.wheels.state().wheels.find((w) => w.wheel.id === action.wheelId)?.wheel.on === action.on ? null : sinceWords(key, at)),
          putBack: () => {
            const back = deps.wheels.setOn(action.wheelId, !action.on);
            return back.ok ? null : back.reason;
          },
          done: ["You switched ", [entry.wheel.name], ` ${action.on ? "off" : "on"} again, as it was before ${name}'s change`],
          icon: "repeat",
        });
        line(actor, original, [`switched the wheel `, [entry.wheel.name], action.on ? " on" : " off"], "repeat", {
          undoId,
          open: "wheel",
          target: action.wheelId,
        });
        changed("wheels");
        return `${entry.wheel.name} is ${action.on ? "on" : "off"}.`;
      }
      case "games.save": {
        const settings = deps.games.state().settings;
        // A held change was judged by checkHeld (or the streamer chose it over theirs): its copy's version is not asked again.
        if (!actor.held && action.base !== gamesVersion(settings)) return refuse("changed-first");
        const problem = modGamesProblem(action.games);
        if (problem) return refuse("invalid", problem);
        const next = withModGames(settings, action.games);
        const done = await deps.games.save(next);
        if (!done.ok) return refuse("failed", done.reason);
        const before = modGamesOf(settings);
        const leftVersion = gamesVersion(done.state.settings);
        mark("games", actor);
        const at = now();
        const words = gamesChangeWords(before, action.games);
        const undoId = keepUndo({
          what: "The games",
          byHand: "open Games to change them by hand",
          check: () => (gamesVersion(deps.games.state().settings) === leftVersion ? null : sinceWords("games", at)),
          putBack: async () => {
            const back = await deps.games.save(withModGames(deps.games.state().settings, before));
            return back.ok ? null : back.reason;
          },
          done: [`You put the games back as they were before ${name}'s change`],
          icon: "dice",
        });
        line(actor, original, [`changed ${words}`], "dice", { undoId });
        changed("games");
        return "Games saved.";
      }
      case "points.change": {
        const who = await viewerOf(action.viewer);
        const state = deps.points.state();
        const currency = state.currencies[0]!;
        const amount = Math.abs(action.amount);
        const how = action.amount > 0 ? ("add" as const) : ("remove" as const);
        const done = await deps.points.change({ currency: currency.id, who, how, amount }, { quiet: true });
        if (!done.ok) return refuse("failed", done.reason);
        const undoId = keepUndo({
          what: `${who.name}'s ${currency.name}`,
          byHand: "change them on their viewer card",
          channel,
          // Points are a sum: taking the same amount back puts back the same thing, whatever they earned since.
          check: () => null,
          putBack: async () => {
            const back = await deps.points.change({ currency: currency.id, who, how: how === "add" ? "remove" : "add", amount }, { quiet: true });
            return back.ok ? null : back.reason;
          },
          done:
            how === "add"
              ? ["You took back the ", [`${amount.toLocaleString("en-GB")} ${currency.name}`], ` ${name} gave `, [who.name]]
              : ["You gave ", [who.name], " back the ", [`${amount.toLocaleString("en-GB")} ${currency.name}`], ` ${name} took`],
          icon: "coin",
        });
        const reason = action.reason.trim();
        const sum = `${amount.toLocaleString("en-GB")} ${currency.name}`;
        line(
          actor,
          original,
          [
            ...(how === "add" ? ["gave ", [who.name] as [string], ` ${sum}`] : [`took ${sum} from `, [who.name] as [string]]),
            ...(reason ? [`: "${clip(reason, 120)}"`] : []),
          ],
          "coin",
          {
            undoId,
            person: who,
          },
        );
        changed("points");
        return how === "add" ? `Gave ${who.name} ${sum}.` : `Took ${sum} from ${who.name}.`;
      }

      // ---- Channel rewards (MV-07): only rewards ShowSteward made.
      case "rewards.resolve": {
        const reward = (await rewardsNow()).find((r) => r.id === action.rewardId);
        if (channelNow() !== channel) return refuse("not-now", OTHER_CHANNEL_NOW);
        if (!reward) return refuse("not-found", "That reward has been deleted.");
        if (!reward.madeHere) return refuse("not-allowed", "Only rewards ShowSteward made can be marked done or refunded here.");
        const waiting = (await deps.call("rewards.requests", {})).requests.find((r) => r.id === action.redemptionId && r.rewardId === action.rewardId);
        if (!waiting) return refuse("not-found", "That redemption isn't waiting any more.");
        const done = await deps.call("rewards.resolve", {
          rewardId: action.rewardId,
          ids: [action.redemptionId],
          status: action.done ? "fulfilled" : "canceled",
        });
        if (done.done === 0) return refuse("not-found", "That redemption isn't waiting any more.");
        line(
          actor,
          original,
          action.done ? ["marked ", [waiting.user.name], "'s ", [reward.title], " done"] : ["refunded ", [reward.title], " for ", [waiting.user.name]],
          "gift",
        );
        changed("rewards", "home");
        return action.done ? "Marked done." : "Refunded.";
      }
      case "rewards.save":
        return saveReward(actor, action, original);
      case "rewards.setPaused": {
        const reward = (await rewardsNow()).find((r) => r.id === action.rewardId);
        if (channelNow() !== channel) return refuse("not-now", OTHER_CHANNEL_NOW);
        if (!reward) return refuse("not-found", "That reward has been deleted.");
        if (!reward.madeHere) return refuse("not-allowed", "Only rewards ShowSteward made can be changed here.");
        if (reward.paused === action.paused) return `${reward.title} is ${action.paused ? "paused" : "running"} already.`;
        await deps.call("rewards.save", { id: reward.id, reward: { ...withModReward(reward, modRewardOf(reward)), paused: action.paused } });
        const key = `reward:${reward.id}`;
        mark(key, actor);
        const at = now();
        const undoId = keepUndo({
          what: reward.title,
          byHand: "open Channel rewards to change it by hand",
          channel,
          check: async () => ((await rewardsNow()).find((r) => r.id === reward.id)?.paused === action.paused ? null : sinceWords(key, at)),
          putBack: async () => {
            const current = (await rewardsNow()).find((r) => r.id === reward.id);
            if (!current) return "It has been deleted since.";
            await deps.call("rewards.save", { id: current.id, reward: { ...withModReward(current, modRewardOf(current)), paused: !action.paused } });
            return null;
          },
          done: [`You ${action.paused ? "unpaused" : "paused"} `, [reward.title], ` again, as it was before ${name}'s change`],
          icon: "gift",
        });
        line(actor, original, [action.paused ? "paused the reward " : "unpaused the reward ", [reward.title]], "gift", { undoId });
        changed("rewards");
        return `${reward.title} is ${action.paused ? "paused" : "running"}.`;
      }

      // ---- Giveaways and the Coins raffle (MV-19)
      case "giveaways.run":
      case "giveaways.close":
      case "giveaways.reopen":
      case "giveaways.draw":
      case "giveaways.accept":
      case "giveaways.redraw":
      case "giveaways.cancel":
      case "giveaways.remind":
      case "giveaways.addTime":
      case "giveaways.pick":
      case "giveaways.raffle":
      case "giveaways.save": {
        const words = await giveawayDesk.act(actor, action, original);
        changed("giveaways");
        return words;
      }

      // ---- The stream (MV-14)
      case "stream.info": {
        const info = await deps.call("streamInfo.get", {});
        if (channelNow() !== channel) return refuse("not-now", OTHER_CHANNEL_NOW);
        if (action.base !== streamVersion(info)) return refuse("changed-first");
        const titleChanged = action.title !== info.title;
        const categoryChanged = action.categoryId !== null && action.categoryId !== (info.category?.id ?? null);
        if (!titleChanged && !categoryChanged) return "Nothing changed.";
        await deps.call("streamInfo.save", { title: action.title, ...(categoryChanged ? { categoryId: action.categoryId! } : {}) });
        const after = await deps.call("streamInfo.get", {});
        const leftVersion = streamVersion(after);
        mark("stream", actor);
        const at = now();
        const undoId = keepUndo({
          what: "The title and category",
          byHand: "change them in Stream info",
          channel,
          check: async () => (streamVersion(await deps.call("streamInfo.get", {})) === leftVersion ? null : sinceWords("stream", at)),
          putBack: async () => {
            await deps.call("streamInfo.save", { title: info.title, ...(info.category ? { categoryId: info.category.id } : {}) });
            return null;
          },
          done: [`You put the title and category back as they were before ${name}'s change`],
          icon: "edit",
        });
        if (titleChanged) line(actor, original, [`changed the title: "${clip(action.title, 140)}"`], "edit", { undoId, echo: { kind: "title" } });
        if (categoryChanged)
          line(actor, original, ["changed the category to ", [after.category?.name ?? "none"]], "edit", {
            ...(titleChanged ? {} : { undoId }),
            echo: { kind: "category" },
          });
        changed("stream");
        return "Stream info saved.";
      }
      case "polls.start": {
        const done = await deps.call("polls.start", { question: action.title, choices: action.choices, seconds: action.seconds, pointsPerVote: null });
        if (!done.ok) return refuse(done.problem === "running" ? "not-now" : "failed", done.reason);
        line(actor, original, ["started the poll ", [action.title]], "list");
        changed("stream");
        return done.done;
      }
      case "polls.end": {
        const poll = (await deps.call("polls.get", {})).poll;
        const done = await deps.call("polls.end", { removeFromChat: false });
        if (!done.ok) return refuse("not-now", done.reason);
        line(actor, original, ["ended the poll ", [poll?.question ?? "running"]], "list");
        changed("stream");
        return done.done;
      }
      case "predictions.start": {
        const done = await deps.call("predictions.start", { question: action.title, outcomes: action.outcomes, seconds: action.seconds });
        if (!done.ok) return refuse(done.problem === "running" ? "not-now" : "failed", done.reason);
        line(actor, original, ["started the prediction ", [action.title]], "list");
        changed("stream");
        return done.done;
      }
      case "predictions.lock":
      case "predictions.cancel":
      case "predictions.payOut": {
        const prediction = (await deps.call("polls.get", {})).prediction;
        if (!prediction) return refuse("not-now", "No prediction is running.");
        const done =
          action.type === "predictions.lock"
            ? await deps.call("predictions.lock", {})
            : action.type === "predictions.cancel"
              ? await deps.call("predictions.cancel", {})
              : await deps.call("predictions.payOut", { outcomeId: action.outcomeId });
        if (!done.ok) return refuse("not-now", done.reason);
        const outcome = action.type === "predictions.payOut" ? (prediction.outcomes.find((o) => o.id === action.outcomeId)?.title ?? "") : "";
        const words: (string | [string])[] =
          action.type === "predictions.lock"
            ? ["locked the prediction ", [prediction.question]]
            : action.type === "predictions.cancel"
              ? ["cancelled the prediction ", [prediction.question], " and gave the points back"]
              : ["paid out ", [prediction.question], ": ", [outcome]];
        line(actor, original, words, "list");
        changed("stream");
        return done.done;
      }
      case "stream.clip":
      case "stream.marker": {
        const done = await deps.runner.run(
          action.type === "stream.clip"
            ? { action: "twitch.clip", input: {} }
            : { action: "twitch.marker", input: action.description.trim() ? { note: action.description.trim() } : {} },
          "deck",
          `${name} (mod view)`,
          `mod:${actor.who.userId}`,
        );
        if (!done.ok) return refuse("failed", done.reason);
        const description = action.type === "stream.marker" ? action.description.trim() : "";
        line(
          actor,
          original,
          action.type === "stream.clip" ? ["made a clip"] : ["added a stream marker", ...(description ? [`: "${clip(description, 140)}"`] : [])],
          "video",
        );
        return done.done;
      }
      case "raids.suggest":
        return suggestRaid(actor, action, original);

      // ---- Live controls (MV-08, MV-15, MV-16)
      case "alerts.pause": {
        await deps.call(action.paused ? "queues.pause" : "queues.resume", { lane: "alerts" });
        line(actor, original, [action.paused ? "paused alerts" : "let alerts play again"], action.paused ? "stop" : "play");
        changed("live");
        return action.paused ? "Alerts paused." : "Alerts playing again.";
      }
      case "alerts.skip": {
        const { skipped } = await deps.call("queues.skip", { lane: "alerts" });
        if (skipped === 0) return "No alert was playing.";
        line(actor, original, ["skipped the alert playing"], "stop");
        changed("live");
        return "Alert skipped.";
      }
      case "activity.replay": {
        const entry = deps.activity.list().find((e) => e.id === action.entryId);
        if (!entry?.eventId) return refuse("not-found", "That can't be replayed.");
        const lane = (await deps.call("queues.getState", {})).lanes.find((l) => l.id === "alerts");
        const played = lane?.recent.find((r) => r.eventId === entry.eventId && !r.test);
        if (!played) return refuse("not-found", "That alert isn't in the queue's list any more, so it can't be replayed.");
        const done = await deps.call("queues.replay", { jobId: played.jobId });
        if (!done.ok) return refuse("not-now", done.reason);
        line(actor, original, ["replayed ", [played.label]], "repeat");
        changed("live");
        return `Replaying ${played.label}.`;
      }
      case "counters.change": {
        const counter = await deps.call("counters.change", {
          id: action.counterId,
          op: action.by > 0 ? "add" : "subtract",
          amount: Math.abs(action.by),
          via: "deck",
        });
        line(actor, original, ["changed ", [counter.name], ` to ${counter.value.toLocaleString("en-GB")}`], "list", { merge: `counter-${action.counterId}` });
        changed("live");
        return `${counter.name}: ${counter.value.toLocaleString("en-GB")}`;
      }
      case "readAloud.skip": {
        const { skipped } = await deps.call("readAloud.skip", {});
        if (skipped === 0) return "Nothing was being read.";
        line(actor, original, ["skipped the reading"], "stop");
        changed("live");
        return "Reading skipped.";
      }
      case "readAloud.pause": {
        // The same area as Skip (live.readAloud): what is heard stops, and nothing is read until it is resumed.
        const { paused } = await deps.call("readAloud.pause", { paused: action.paused });
        line(actor, original, [paused ? "paused Read aloud" : "let Read aloud read again"], paused ? "stop" : "play");
        changed("live");
        return paused ? "Read aloud paused." : "Read aloud reading again.";
      }
      case "music.control": {
        await deps.call("music.control", { action: action.do });
        if (action.do !== "pause") {
          const { status, playingFrom } = await deps.call("music.get", {});
          if (!playsNow(status, playingFrom)) return `${NOTHING_PLAYED}.`;
        }
        line(actor, original, [action.do === "play" ? "played the music" : action.do === "pause" ? "paused the music" : "skipped to the next track"], "play", {
          merge: "music",
        });
        changed("live");
        return action.do === "play" ? "Music playing." : action.do === "pause" ? "Music paused." : "Next track.";
      }
      case "music.volume": {
        await deps.call("music.setVolume", { output: "stream", fraction: action.percent / 100 });
        line(actor, original, [`set the music on stream to ${action.percent}%`], "play", { merge: "music-volume" });
        changed("live");
        return `Music on stream at ${action.percent}%.`;
      }
      case "mixer.volume":
      case "mixer.mute":
      case "mixer.askUnmute": {
        const done = await mixerDesk.run(actor, action, original);
        changed("live");
        return done;
      }
      case "shows.move": {
        // The part next to the one the mod was in: once the show has moved from there, this press does nothing.
        const show = deps.show();
        const at = show?.parts.findIndex((p) => p.id === action.from) ?? -1;
        const never = at < 0 ? null : partNeverForMods(show!.parts[at + (action.to === "next" ? 1 : -1)] ?? null, deps.rules);
        if (never) return refuse("not-allowed", never);
        const done = await deps.call(action.to === "next" ? "shows.next" : "shows.back", { from: "deck", in: action.from });
        if (!done.ok) return refuse("not-now", done.reason);
        const shows = await deps.call("shows.get", {});
        const running = shows.running;
        const part = running ? shows.shows.find((s) => s.show.id === running.show)?.show.parts.find((p) => p.id === running.part)?.name : undefined;
        line(
          actor,
          original,
          [action.to === "next" ? "moved the running order on" : "moved the running order back", ...(part ? [" to ", [part] as [string]] : [])],
          "list",
        );
        changed("live");
        return part ? `Now: ${part}.` : "Moved.";
      }
      case "deck.press":
        return pressDeck(actor, action.key, action.confirmed === true, original);
      case "panic.press": {
        const before = await deps.call("panic.get", {});
        if (before.phase !== "off" && before.phase !== "undone") return "The panic button is on already.";
        await deps.call("panic.press", { from: "deck" });
        const undoId = keepUndo({
          what: "The panic button",
          byHand: "use the panic bar",
          check: async () => {
            const phase = (await deps.call("panic.get", {})).phase;
            return phase === "on" || phase === "running" ? null : "It was undone already.";
          },
          putBack: async () => {
            await deps.call("panic.undo", { from: "deck" });
            return null;
          },
          done: [`You undid the panic button ${name} pressed`],
          icon: "siren",
        });
        line(actor, original, ["pressed the panic button"], "siren", { undoId, tone: "err" });
        changed("live");
        return "Panic is on.";
      }
      case "panic.undo": {
        const before = await deps.call("panic.get", {});
        if (before.phase !== "on" && before.phase !== "running") return refuse("not-now", "Panic isn't on, so there is nothing to undo.");
        await deps.call("panic.undo", { from: "deck" });
        line(actor, original, ["undid the panic button"], "siren");
        changed("live");
        return "Panic undone.";
      }
    }
  }

  const streamVersion = (info: { title: string; category: { id: string } | null }): number =>
    versionOf({ title: info.title, category: info.category?.id ?? null });

  function quoteNow(number: number): QuoteView | null {
    return (
      deps.quotes.list({ find: `#${number}`, order: "number", limit: 50 }).quotes.find((q) => q.id === number) ??
      deps.quotes.list({ find: "", order: "number", limit: 100_000 }).quotes.find((q) => q.id === number) ??
      null
    );
  }

  function saveWheel(actor: ModActor, action: Extract<ModAction, { type: "wheels.save" }>, original: object): Done {
    const name = actor.who.name;
    const given = action.wheel;
    const problem = modWheelProblem(given);
    if (problem) return refuse("invalid", problem);
    if (!given.id) {
      if (action.base !== null) return refuse("invalid");
      const made = deps.wheels.create(given.name);
      if (!made.ok || !made.id) return refuse("failed", made.ok ? undefined : made.reason);
      const entry = deps.wheels.state().wheels.find((w) => w.wheel.id === made.id)!;
      const saved = deps.wheels.save(entry.rev, withModWheel({ ...entry.wheel, choices: [] }, given));
      if (!saved.ok) {
        deps.wheels.remove(made.id);
        return refuse("failed", saved.reason);
      }
      const id = made.id;
      const key = `wheel:${id}`;
      mark(key, actor);
      const at = now();
      const left = wheelVersion(deps.wheels.state().wheels.find((w) => w.wheel.id === id)!.wheel);
      const undoId = keepUndo({
        what: given.name,
        byHand: "open the wheel to change it by hand",
        check: () => {
          const now_ = deps.wheels.state().wheels.find((w) => w.wheel.id === id);
          return now_ && wheelVersion(now_.wheel) === left ? null : now_ ? sinceWords(key, at) : "It was deleted since.";
        },
        putBack: () => {
          const gone = deps.wheels.remove(id);
          return gone.ok ? null : gone.reason;
        },
        done: ["You deleted the wheel ", [given.name], `, made by ${name}`],
        icon: "repeat",
      });
      line(actor, original, ["made the wheel ", [given.name]], "repeat", { undoId, open: "wheel", target: id });
      changed("wheels");
      return `${given.name} made.`;
    }
    const entry = deps.wheels.state().wheels.find((w) => w.wheel.id === given.id);
    if (!entry) return refuse("not-found", "That wheel has been deleted.");
    if (!actor.held && (action.base === null || action.base !== wheelVersion(entry.wheel))) return refuse("changed-first");
    const before: Wheel = entry.wheel;
    const next = withModWheel(before, given);
    const saved = deps.wheels.save(entry.rev, next);
    if (!saved.ok) return refuse(saved.changedElsewhere ? "changed-first" : "failed", saved.reason);
    const id = before.id;
    const key = `wheel:${id}`;
    mark(key, actor);
    const at = now();
    const after = deps.wheels.state().wheels.find((w) => w.wheel.id === id)!.wheel;
    const left = wheelVersion(after);
    const undoId = keepUndo({
      what: before.name,
      byHand: "open the wheel to change it by hand",
      check: () => {
        const now_ = deps.wheels.state().wheels.find((w) => w.wheel.id === id);
        return now_ && wheelVersion(now_.wheel) === left ? null : now_ ? sinceWords(key, at) : "It was deleted since.";
      },
      putBack: () => {
        const now_ = deps.wheels.state().wheels.find((w) => w.wheel.id === id);
        if (!now_) return "It was deleted since.";
        // What mods can change goes back; what is the streamer's alone stays as it is now.
        const back = deps.wheels.save(now_.rev, { ...now_.wheel, name: before.name, on: before.on, choices: before.choices });
        return back.ok ? null : back.reason;
      },
      done: ["You put ", [before.name], ` back as it was before ${name}'s change`],
      icon: "repeat",
    });
    line(actor, original, ["changed the wheel ", [before.name], `: ${wheelChangeWords(before, after)}`], "repeat", { undoId, open: "wheel", target: id });
    changed("wheels");
    return `${after.name} saved.`;
  }

  async function saveReward(actor: ModActor, action: Extract<ModAction, { type: "rewards.save" }>, original: object): Promise<Done> {
    const name = actor.who.name;
    const given = action.reward;
    const channel = channelNow();
    const rewards = await rewardsNow();
    if (channelNow() !== channel) return refuse("not-now", OTHER_CHANNEL_NOW);
    if (!given.id) {
      if (action.base !== null) return refuse("invalid");
      const made = await deps.call("rewards.save", { reward: withModReward(null, given) });
      rewardsKept = [...rewardsKept, made];
      const key = `reward:${made.id}`;
      mark(key, actor);
      const at = now();
      const left = rewardVersion(made);
      const undoId = keepUndo({
        what: made.title,
        byHand: "open Channel rewards to change it by hand",
        channel,
        check: async () => {
          const current = (await rewardsNow()).find((r) => r.id === made.id);
          return current && rewardVersion(current) === left ? null : current ? sinceWords(key, at) : "It was deleted since.";
        },
        putBack: async () => {
          await deps.call("rewards.remove", { id: made.id });
          return null;
        },
        done: ["You deleted the reward ", [made.title], `, made by ${name}`],
        icon: "gift",
      });
      line(actor, original, ["made the reward ", [made.title], `, costing ${made.cost.toLocaleString("en-GB")}`], "gift", { undoId });
      changed("rewards");
      return `${made.title} made.`;
    }
    const before = rewards.find((r) => r.id === given.id);
    if (!before) return refuse("not-found", "That reward has been deleted.");
    if (!before.madeHere) return refuse("not-allowed", "Only rewards ShowSteward made can be changed here.");
    if (!actor.held && (action.base === null || action.base !== rewardVersion(before))) return refuse("changed-first");
    const after = await deps.call("rewards.save", { id: before.id, reward: withModReward(before, given) });
    rewardsKept = rewardsKept.map((r) => (r.id === after.id ? after : r));
    const key = `reward:${before.id}`;
    mark(key, actor);
    const at = now();
    const left = rewardVersion(after);
    const was = modRewardOf(before);
    const undoId = keepUndo({
      what: before.title,
      byHand: "open Channel rewards to change it by hand",
      channel,
      check: async () => {
        const current = (await rewardsNow()).find((r) => r.id === before.id);
        return current && rewardVersion(current) === left ? null : current ? sinceWords(key, at) : "It was deleted since.";
      },
      putBack: async () => {
        const current = (await rewardsNow()).find((r) => r.id === before.id);
        if (!current) return "It was deleted since.";
        await deps.call("rewards.save", { id: current.id, reward: withModReward(current, was) });
        return null;
      },
      done: ["You put ", [before.title], ` back as it was before ${name}'s change`],
      icon: "gift",
    });
    line(actor, original, ["changed the reward ", [before.title], `: ${rewardChangeWords(before, given)}`], "gift", { undoId });
    changed("rewards");
    return `${after.title} saved.`;
  }

  async function pressDeck(actor: ModActor, key: string, confirmed: boolean, original: object): Promise<Done> {
    const found = deckButtons(deps.deck()).find((b) => deckKey(b.form, b.page.id, b.slot, b.button) === key);
    // A button changed or moved since the page was sent is not pressed (lesson 32).
    if (!found) return refuse("changed-first", "That button has changed. Look at the deck again.");
    const button = found.button;
    const never = deckPressNever(button, deps.rules, deps.show());
    if (never) return refuse("not-allowed", never);
    if (button.action.startsWith("panic.")) {
      if (!actor.ticks.has("live.panic")) return refuse("not-allowed", "The streamer hasn't given you the panic button.");
      if (actor.level === "custom" && !actor.panicAllowed) return refuse("not-allowed", "The streamer hasn't let you press the panic button.");
    }
    // As on the streamer's own deck. The page asks by itself; this is for a button that began to ask since it was sent.
    if (button.askFirst && !confirmed) return refuse("not-now", `"${button.label}" asks before it runs. Press it again.`);
    const done = await deps.runner.run(
      { action: button.action, input: button.input, confirmed: true },
      "deck",
      `${actor.who.name} (mod view)`,
      `mod:${actor.who.userId}`,
    );
    if (!done.ok) return refuse("failed", done.reason);
    line(actor, original, ["pressed the deck button ", [button.label]], "bolt");
    changed("live", "deck");
    return done.done;
  }

  // ------------------------------------------------------------ raids (D-52)

  interface Suggestion extends ModRaidSuggestion {
    answer: "waiting" | "raided" | "not-now";
    lineId: string | null;
  }
  let suggestions: Suggestion[] = [];
  const raidListeners = new Set<() => void>();
  const raidsChanged = (): void => {
    for (const listener of raidListeners) {
      try {
        listener();
      } catch (err) {
        log.warn("a raid suggestion listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    changed("stream");
  };

  async function suggestRaid(actor: ModActor, action: Extract<ModAction, { type: "raids.suggest" }>, original: object): Promise<Done> {
    if (!deps.live()) return refuse("not-now", "You can suggest a raid while the stream is live.");
    const found = await deps.call("raids.search", { query: action.channel.login });
    if (!found.ok) return refuse("failed", found.reason);
    const channel = found.channels.find((c) => c.login.toLowerCase() === action.channel.login && (!action.channel.id || c.id === action.channel.id));
    if (!channel) return refuse("not-found", "That channel isn't live now.");
    const already = suggestions.find((s) => s.answer === "waiting" && s.channel.login === action.channel.login);
    if (already) return `${channel.name} is suggested already.`;
    const id = randomUUID();
    const suggestion: Suggestion = {
      id,
      by: actor.who,
      channel: {
        userId: channel.id,
        login: channel.login.toLowerCase(),
        name: channel.name,
        game: channel.game.slice(0, 100),
        viewers: channel.viewers,
        raidedYou: null,
      },
      at: now(),
      answer: "waiting",
      lineId: null,
    };
    suggestions = [suggestion, ...suggestions].slice(0, 50);
    if (!actor.held)
      suggestion.lineId = deps.activity.noteMod({
        by: modOf(actor),
        how: "mod view",
        words: [[actor.who.name], " suggests raiding ", [channel.name]],
        icon: "send",
        open: "raid",
        target: id,
      });
    void original;
    raidsChanged();
    return `Suggested ${channel.name}.`;
  }

  function sweepRaids(): void {
    const t = now();
    const live = deps.live();
    const before = suggestions.length;
    const going = suggestions.filter((s) => !live || t - s.at > MODVIEW_LIMITS.raidSuggestionMs);
    for (const s of going) if (s.lineId && s.answer === "waiting") deps.activity.settleModOpen(s.lineId);
    suggestions = suggestions.filter((s) => !going.includes(s));
    if (suggestions.length !== before) raidsChanged();
  }

  // ------------------------------------------------------------ caught messages, for filters

  function caughtNow() {
    return deps.chat
      .entries()
      .flatMap((e) => (e.caught ? [{ ...e.caught, text: e.text }] : []))
      .slice(-100);
  }

  // ------------------------------------------------------------ the views and questions

  const views: DeskViews = createDeskViews({
    call: deps.call,
    activity: deps.activity,
    wheels: deps.wheels,
    games: deps.games,
    points: deps.points,
    quotes: deps.quotes,
    regulars: deps.regulars,
    chatFilters: deps.chatFilters,
    chat: deps.chat,
    giveaways: giveawayDesk,
    mixer: () => mixerDesk.view(),
    deck: deps.deck,
    deckKey: (form, pageId, slot, button) => deckKey(form, pageId, slot, button),
    rules: deps.rules,
    rewards: rewardsNow,
    streamVersion,
    caught: () =>
      caughtNow().map((c) => ({
        id: c.messageId,
        at: c.at,
        login: c.name.toLowerCase(),
        userId: c.userId,
        text: c.text,
        why: CAUGHT_WHY[c.filter] ?? "A filter",
      })),
    shown: (userId) => shown.get(userId) ?? new Set(),
    bans: (login) => bans.get(login) ?? null,
    today: (userId) => today.get(userId) ?? [],
    suggestions: (userId) => suggestions.filter((s) => s.by.userId === userId),
    live: deps.live,
    streamer: deps.streamer,
    clock: deps.clock,
    logger: log,
  });

  // ------------------------------------------------------------ the desk

  const cleanups: (() => void)[] = [];
  let sweepStop: (() => void) | null = null;
  const sweepLoop = (): void => {
    sweepStop = setTimer(() => {
      sweepRaids();
      mixerDesk.sweep();
      sweepLoop();
    }, RAID_SWEEP_MS);
  };

  return {
    async act(actor, raw) {
      const original = raw as object;
      const parsed = modActionSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, refusal: "invalid", words: REFUSED_WORDS.invalid };
      const action = parsed.data;
      const tick = MOD_ACTION_TICK[action.type];
      if (!actor.ticks.has(tick)) return { ok: false, refusal: "not-allowed", words: `The streamer hasn't given you "${MOD_TICK_INFO[tick].label}".` };
      if ((action.type === "panic.press" || action.type === "panic.undo") && actor.level === "custom" && !actor.panicAllowed)
        return { ok: false, refusal: "not-allowed", words: "The streamer hasn't let you press the panic button." };
      if (actor.held && !isHeldType(action.type)) return { ok: false, refusal: "not-allowed", words: "That can't be prepared while ShowSteward is closed." };
      try {
        const words = await run(actor, action, original);
        return { ok: true, words };
      } catch (err) {
        if (err instanceof Refusal) return { ok: false, refusal: err.refusal, words: err.message };
        log.warn("a mod's action failed", { action: action.type, error: err instanceof Error ? err.message : String(err) });
        return { ok: false, refusal: "failed", words: err instanceof Error && err.message ? clip(err.message, 600) : REFUSED_WORDS.failed };
      }
    },

    async ask(actor, raw): Promise<ModAnswer> {
      const parsed = modAskSchema.safeParse(raw);
      if (!parsed.success) return { ok: false, refusal: "invalid", words: REFUSED_WORDS.invalid };
      const ask: ModAsk = parsed.data;
      try {
        return await views.ask(actor, ask);
      } catch (err) {
        if (err instanceof Refusal) return { ok: false, refusal: err.refusal, words: err.message };
        log.warn("a mod's question failed", { ask: ask.type, error: err instanceof Error ? err.message : String(err) });
        return { ok: false, refusal: "failed", words: REFUSED_WORDS.failed };
      }
    },

    async view(actor, view): Promise<ModViewData | null> {
      try {
        return await views.view(actor, view);
      } catch (err) {
        log.warn("a mod view could not be made", { view, error: err instanceof Error ? err.message : String(err) });
        return null;
      }
    },

    subscribe(listener) {
      viewListeners.add(listener);
      return () => void viewListeners.delete(listener);
    },

    subscribeChat: (listener) => views.subscribeChat(listener),
    chat: (): ModChatLine[] => views.chat(),

    copyParts(actor): Pick<ModCopy, "wheels" | "games" | "rewards" | "points" | "giveaways"> {
      const points = deps.points.state();
      const games = deps.games.state().settings;
      const currencyName = (id: string): string => points.currencies.find((c) => c.id === id)?.name ?? points.currencies[0]!.name;
      return {
        wheels: actor.ticks.has("wheels.change") ? deps.wheels.state().wheels.map((e) => ({ ...modWheelOf(e.wheel), version: wheelVersion(e.wheel) })) : null,
        games: actor.ticks.has("games.change")
          ? { games: modGamesOf(games), version: gamesVersion(games), currency: currencyName(games.slots.currency) }
          : null,
        rewards: actor.ticks.has("rewards.change")
          ? rewardsKept
              .filter((r) => r.madeHere)
              .slice(0, 50)
              .map((r) => ({ ...modRewardOf(r), version: rewardVersion(r) }))
          : null,
        points: actor.ticks.has("points.change") ? { currency: points.currencies[0]!.name } : null,
        giveaways: actor.ticks.has("giveaways.change") ? giveawayDesk.copy() : null,
      };
    },

    copyVersion() {
      const games: GamesSettings = deps.games.state().settings;
      return versionOf({
        wheels: deps.wheels.state().wheels.map((e) => wheelVersion(e.wheel)),
        games: gamesVersion(games),
        rewards: rewardsKept.filter((r) => r.madeHere).map((r) => rewardVersion(r)),
        points: deps.points.state().currencies[0]?.name ?? "",
        giveaways: giveawayDesk.copyVersion(),
      });
    },

    async checkHeld(actor, inside: ModHeldInside): Promise<HeldCheck> {
      const parsed = modActionSchema.safeParse(inside.action);
      if (!parsed.success) return { kind: "drop", words: "it couldn't be read" };
      const action = parsed.data;
      if (!isHeldType(action.type)) return { kind: "drop", words: "it isn't something that can be prepared while ShowSteward is closed" };
      if (!actor.ticks.has(MOD_ACTION_TICK[action.type])) return { kind: "drop", words: "they no longer have that" };
      const theirs = (what: string) => ({ at: inside.copyAt, words: `${what} as it was when ${actor.who.name}'s copy was made` });
      switch (action.type) {
        case "points.change":
          // Points are a sum: they never clash.
          return { kind: "apply" };
        case "wheels.setOn":
          // A switch has nothing in it to lose: it never clashes, and a wheel deleted since is dropped.
          return deps.wheels.state().wheels.some((w) => w.wheel.id === action.wheelId)
            ? { kind: "apply" }
            : { kind: "drop", words: "it was for a wheel since deleted" };
        case "wheels.save": {
          if (!action.wheel.id) return { kind: "apply" };
          const entry = deps.wheels.state().wheels.find((w) => w.wheel.id === action.wheel.id);
          if (!entry) return { kind: "drop", words: "it was for a wheel since deleted" };
          if (action.base === wheelVersion(entry.wheel)) return { kind: "apply" };
          return {
            kind: "clash",
            what: `the wheel ${entry.wheel.name}`,
            yours: { at: now(), words: wheelNowWords(entry.wheel) },
            theirs: { at: inside.at, words: `${actor.who.name}: ${wheelChangeWords(entry.wheel, withModWheel(entry.wheel, action.wheel))}` },
          };
        }
        case "games.save": {
          const settings = deps.games.state().settings;
          if (action.base === gamesVersion(settings)) return { kind: "apply" };
          return {
            kind: "clash",
            what: "the games' settings",
            yours: { at: now(), words: "The games as they are now" },
            theirs: { at: inside.at, words: `${actor.who.name}: ${gamesChangeWords(modGamesOf(settings), action.games)}` },
          };
        }
        case "rewards.save": {
          if (!action.reward.id) return { kind: "apply" };
          const reward = (await rewardsNow()).find((r) => r.id === action.reward.id);
          if (!reward) return { kind: "drop", words: "it was for a reward since deleted" };
          if (!reward.madeHere) return { kind: "drop", words: "only rewards ShowSteward made can be changed" };
          if (action.base === rewardVersion(reward)) return { kind: "apply" };
          return {
            kind: "clash",
            what: `the reward ${reward.title}`,
            yours: { at: now(), words: `${reward.title} as it is now` },
            theirs: { at: inside.at, words: `${actor.who.name}: ${rewardChangeWords(reward, action.reward)}` },
          };
        }
        case "giveaways.save":
          return giveawayDesk.checkHeld(actor, action, inside);
        case "rewards.setPaused": {
          const reward = (await rewardsNow()).find((r) => r.id === action.rewardId);
          if (!reward) return { kind: "drop", words: "it was for a reward since deleted" };
          return reward.madeHere ? { kind: "apply" } : { kind: "drop", words: "only rewards ShowSteward made can be changed" };
        }
      }
      void theirs;
      return { kind: "drop", words: "it isn't something that can be prepared while ShowSteward is closed" };
    },

    noteHeld(mod, made, dropped) {
      lastHeld.delete(mod.userId);
      const by = { login: mod.login, name: mod.name };
      const ok = made.filter((m) => m.outcome.ok);
      if (ok.length > 0) {
        const items = ok.map((m) => {
          const kept = heldLines.get(m.inside.action);
          return {
            words: kept ? [[mod.name] as [string], " ", ...kept.words] : [m.outcome.words],
            heldAt: m.inside.at,
            undoId: kept?.undoId ?? null,
          };
        });
        deps.activity.noteMod({
          by,
          how: "mod view",
          words: [
            `${plural(ok.length, "change", "changes")} `,
            [mod.name],
            " prepared while ShowSteward was closed ",
            ok.length === 1 ? "was made" : "were made",
          ],
          icon: "history",
          items,
        });
      }
      const notMade = [...made.filter((m) => !m.outcome.ok).map((m) => ({ words: m.outcome.words })), ...dropped.map((d) => ({ words: d.words }))];
      const byWhy = new Map<string, number>();
      for (const d of notMade) byWhy.set(d.words, (byWhy.get(d.words) ?? 0) + 1);
      for (const [why, count] of byWhy)
        deps.activity.noteMod({
          by,
          how: "mod view",
          words: [
            `${plural(count, "change", "changes")} from `,
            [mod.name],
            ` ${count === 1 ? "wasn't" : "weren't"} made: ${clip(why.replace(/\.$/, ""), 300)}`,
          ],
          icon: "history",
          tone: "warn",
        });
      changed("home", "activity", "wheels", "games", "rewards", "points", "giveaways");
    },

    async undo(undoId) {
      const record = undos.get(undoId);
      if (!record) return { ok: false, message: "That can't be undone any more." };
      // Kept, so it still works once its own channel is signed in again.
      if (record.channel !== undefined && record.channel !== channelNow()) return { ok: false, message: OTHER_CHANNEL_UNDO };
      try {
        const since = await record.check();
        if (since !== null) return { ok: false, message: `${record.what} has changed again since. ${since} Undo would lose that too, so ${record.byHand}.` };
        const problem = await record.putBack();
        if (problem) return { ok: false, message: problem };
      } catch (err) {
        return { ok: false, message: err instanceof Error && err.message ? clip(err.message, 300) : "That couldn't be undone." };
      }
      undos.delete(undoId);
      deps.activity.settleModUndo(undoId, true);
      deps.activity.noteModByYou({ words: record.done, icon: "history" });
      changed("home", "activity", "wheels", "games", "giveaways", "rewards", "points", "quotes", "filters", "stream", "live", "viewers");
      return { ok: true, message: null };
    },

    async removeNote(viewerId, byUserId) {
      // Read first: a note can be all there was on somebody, and they go with it.
      const before = deps.regulars.person(viewerId).person;
      const done = await deps.regulars.removeModNote(viewerId, byUserId);
      if (!done.ok) return { ok: false, message: done.reason };
      const person = deps.regulars.person(viewerId).person ?? before;
      if (done.removed) {
        deps.activity.noteModByYou({
          words: ["You deleted ", [done.removed.note.byName], "'s note on ", [person?.name ?? viewerId]],
          icon: "edit",
          ...(person ? { person: { id: person.id, login: person.login, name: person.name } } : {}),
        });
        if (person) {
          const key = noteKey(viewerId, byUserId);
          deletedNotes.delete(key);
          deletedNotes.set(key, { who: { id: person.id, login: person.login, name: person.name }, removed: done.removed });
          while (deletedNotes.size > MOST_UNDOS) deletedNotes.delete(deletedNotes.keys().next().value!);
        }
      }
      changed("viewers");
      return { ok: true, message: null };
    },

    async restoreNote(viewerId, byUserId) {
      const key = noteKey(viewerId, byUserId);
      const kept = deletedNotes.get(key);
      if (!kept) return { ok: false, message: "That note can't be put back now. Undo works only until ShowSteward closes." };
      const done = await deps.regulars.restoreModNote(kept.who, kept.removed);
      if (!done.ok) return { ok: false, message: done.reason };
      deletedNotes.delete(key);
      deps.activity.noteModByYou({
        words: ["You put back ", [kept.removed.note.byName], "'s note on ", [kept.who.name]],
        icon: "history",
        person: kept.who,
      });
      changed("viewers");
      return { ok: true, message: null };
    },

    raidSuggestions(): ModRaidSuggestion[] {
      return suggestions.filter((s) => s.answer === "waiting").map(({ id, by, channel, at }) => ({ id, by, channel, at }));
    },

    answerRaid(suggestionId, answer) {
      const suggestion = suggestions.find((s) => s.id === suggestionId);
      if (!suggestion) return { ok: false, message: "That suggestion has gone." };
      if (suggestion.answer !== "waiting") return { ok: true, message: null };
      suggestion.answer = answer;
      if (suggestion.lineId) deps.activity.settleModOpen(suggestion.lineId);
      raidsChanged();
      return { ok: true, message: null };
    },

    subscribeRaids(listener) {
      raidListeners.add(listener);
      return () => void raidListeners.delete(listener);
    },

    unmuteAsks: () => mixerDesk.asks(),
    answerUnmute: (askId, answer) => mixerDesk.answer(askId, answer),
    subscribeUnmutes: (listener) => mixerDesk.onAsks(listener),

    noteGiven(channel) {
      // An id of its own: mods aren't shown which other channels the streamer mods for (desk-activity.ts).
      deps.activity.noteMod({
        id: `${GIVEN_LINE}${randomUUID()}`,
        by: { login: channel.login, name: channel.name },
        how: "",
        words: [[channel.name], " gave you the mod view"],
        icon: "user",
      });
    },

    notePresence(mod, device, came) {
      deps.activity.noteMod({
        by: { login: mod.login, name: mod.name },
        how: "",
        words: [[mod.name], came ? ` opened the mod view ${DEVICE_WORDS[device]}` : ` closed the mod view ${DEVICE_WORDS[device]}`],
        icon: "user",
      });
    },

    noteClash(mod, what, answer, lineId?: string) {
      if (lineId) deps.activity.settleModOpen(lineId);
      const words: (string | [string])[] =
        answer === "keep"
          ? ["You kept ", [what], " as it was; ", [mod.name], "'s change wasn't made"]
          : answer === "theirs"
            ? ["You used ", [mod.name], "'s change to ", [what]]
            : [[mod.name], "'s change to ", [what], " wasn't made: it waited too long for an answer"];
      deps.activity.noteModByYou({ words, icon: "history" });
      // Theirs was made just now (link: act, then noteClash): the mod's own line, with its Undo, follows.
      const made = answer === "theirs" ? lastHeld.get(mod.userId) : undefined;
      lastHeld.delete(mod.userId);
      if (made && now() - made.at <= 60_000)
        deps.activity.noteMod({
          by: { login: mod.login, name: mod.name },
          how: "mod view",
          words: [[mod.name], " ", ...made.words],
          icon: made.icon,
          ...(made.undoId ? { undoId: made.undoId } : {}),
        });
    },

    noteClashLater(mod, what, clashId) {
      return deps.activity.noteMod({
        by: { login: mod.login, name: mod.name },
        how: "mod view",
        words: ["1 change from ", [mod.name], " meets one of yours: ", [what]],
        icon: "history",
        tone: "warn",
        open: "clash",
        target: clashId,
      });
    },

    start() {
      for (const w of deps.watch ?? []) cleanups.push(w.subscribe(() => changed(...w.views)));
      cleanups.push(deps.wheels.subscribe(() => changed("wheels")));
      // The raffle is shown with the giveaways.
      cleanups.push(deps.games.subscribe(() => changed("games", "giveaways")));
      // Home's chip follows where the giveaway is; the rest of Home doesn't change with each entry.
      let phase = giveawayDesk.phase();
      cleanups.push(
        deps.giveaways.subscribe(() => {
          const next = giveawayDesk.phase();
          if (next !== phase) changed("giveaways", "home");
          else changed("giveaways");
          phase = next;
        }),
      );
      cleanups.push(
        deps.mixer.subscribe(() => {
          mixerDesk.sweep();
          changed("live");
        }),
      );
      cleanups.push(deps.points.subscribe(() => changed("points")));
      cleanups.push(deps.quotes.subscribe(() => changed("quotes")));
      cleanups.push(deps.regulars.subscribe(() => changed("viewers")));
      cleanups.push(deps.chatFilters.subscribe(() => changed("filters")));
      cleanups.push(deps.activity.subscribe(() => changed("activity")));
      cleanups.push(views.start());
      sweepLoop();
      void rewardsNow().catch(() => undefined);
    },

    stop() {
      for (const c of cleanups.splice(0)) c();
      sweepStop?.();
      sweepStop = null;
      viewTimer?.();
      viewTimer = null;
    },
  };
}

/** A deck button's key for the mod view: where it is and what it is, so a button changed since is never pressed (lesson 32). */
export function deckKey(form: string, pageId: string, slot: number, button: object): string {
  return `${form}:${pageId}:${slot}:${versionOf(button).toString(16).padStart(8, "0")}`;
}
