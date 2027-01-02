/**
 * Raid welcome (D-46, S-43, O-27; decision record 58). A raid's alert plays by itself, as before; this offers the
 * rest on the raid's line in Activity for a while, and does it only when somebody presses Welcome them (or the
 * hotkey, deck button or rule action "Welcome the last raid"). One welcome at a time, apart from a shoutout that
 * waits its turn: the next welcome may start, and that shoutout goes when Twitch allows, oldest first. Each of
 * the four steps goes on by itself and says how it went:
 *
 * - Shoutout: waits its turn when Twitch says so, and is checked again just before it goes (still wanted, not
 *   banned, same channel, still live, no panic). The same channel twice in an hour is said, not tried.
 * - Hello: the streamer's words with {raider}, {category} and {viewers}, sent as an automatic message.
 * - Clip: waits for an alert that is playing, holds the alerts lane under its own name (Twitch lets nothing
 *   cover a clip), dips the music, shows "ShowSteward Clip" and listens for its sound in OBS: no sound in
 *   8 seconds, and it goes and says so. Its time counts from the first sound. Panic, a ban and Stop it take it
 *   off at once. A hide OBS didn't take is tried again, and the source is looked at on every start and every
 *   OBS connect. Behind RAID_CLIPS_ONLINE.
 * - Let everyone chat: what it switches off is written down first (raid-welcome-now), then followers-only and
 *   subs-only go off; at the end each goes back exactly as it was, only if it is still off, and not while panic
 *   is on. That survives a restart, for a day.
 *
 * Nothing starts while the panic button is on: panic's chat modes are panic's until its Undo. A raider banned
 * for good after the press gets nothing more: a waiting shoutout is dropped, the clip goes and chat modes go back.
 *
 * While rehearsal is on (or for a raid the pretend audience made), nothing goes to Twitch: each step says what it
 * would have done. Its pretend raids go when it ends. A real raid keeps its button, and can be welcomed afterwards.
 */
import { randomUUID } from "node:crypto";
import {
  PRETEND_RAIDER_ID,
  RAID_CLIP_PAGE,
  RAID_CLIPS_ONLINE,
  RAID_STEPS,
  RAID_WELCOME_LIMITS,
  raidHello,
  raidWelcomeSettingsSchema,
  type ChatModerateParams,
  type ChatModerateResult,
  type ChatModes,
  type ChatSettingsState,
  type RaidChat,
  type RaidClip,
  type RaidClipSourceStatus,
  type RaidOffer,
  type RaidPrepareResult,
  type RaidQuestion,
  type RaidResult,
  type Raider,
  type RaidStep,
  type RaidStepView,
  type RaidTicks,
  type RaidWelcomeRun,
  type RaidWelcomeSettings,
  type RaidWelcomeState,
} from "@showsteward/protocol";
import type { ChatSendRequest, ChatSendResult } from "../chat/index.js";
import type { EventBus } from "../engine/index.js";
import type { EventSub, TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, UNSURE_MESSAGE, type HelixClient } from "../helix/index.js";
import { scheduleAt, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Rehearsal } from "../rehearsal/index.js";
import type { Settings } from "../settings/index.js";
import { shoutoutProblem } from "../twitch-actions/index.js";
import { raidWelcomeArea, raidWelcomeNowArea } from "./area.js";
import type { ClipSource } from "./clip-source.js";
import { clipStillThere, raiderCategory, raiderClip, SAME_CHANNEL_GAP_MS, SHOUTOUT_CREATE_SUBSCRIPTION, SHOUTOUT_GAP_MS } from "./twitch.js";

/** How long a clip waits for an alert that is playing to end. */
export const CLIP_WAITS_FOR_ALERT_MS = 30_000;
/** A clip is taken off this long after its length, in case its sound began a moment after its picture. */
const CLIP_SLACK_MS = 1_000;
/** A clip OBS didn't hide is tried again this often, until it is. */
const HIDE_AGAIN_MS = 5_000;
/** "Let everyone chat": tries to put the modes back, a minute apart, before Activity is told. */
const PUT_BACK_TRIES = 10;
const PUT_BACK_AGAIN_MS = 60_000;
/** What was opened is put back for a day after; after that the streamer may have changed it on purpose. */
const PUT_BACK_FOR_MS = 24 * 60 * 60_000;
/** A finished welcome's panel goes by itself after this. */
const FINISHED_SHOWN_MS = 2 * 60_000;
/** Shoutouts Twitch made wait that are waited out before giving up. */
const SHOUTOUT_WAITS = 3;
const MUSIC_REASON = "raid-clip";
const TWITCH_ID = /^\d{1,20}$/;

/** Said for a press, the hotkey or Try again while panic is on: panic owns chat modes until its Undo. */
export const PANIC_REFUSAL = "The panic button is on. Welcome them after Undo.";
const BANNED = "They were banned.";
const SWITCHED = "You switched Twitch account since.";

export interface RaidWelcomeDeps {
  /** Told once a real raid's welcome has done something (not a rehearsal's): the raid's name and when it came. */
  onWelcomed?: (raid: { name: string; at: number }) => void;
  settings: Pick<Settings, "get" | "set" | "update" | "subscribe">;
  bus: Pick<EventBus, "subscribe">;
  helix: Pick<HelixClient, "request">;
  eventSub: Pick<EventSub, "declare" | "onNotification">;
  /** The signed-in channel, or null. */
  channel: () => { id: string; login: string; name: string } | null;
  /** Told when another may be signed in. */
  watchChannel?: (listener: () => void) => () => void;
  /** The stream is live; false when not known. */
  live: () => boolean;
  chat: { send(request: ChatSendRequest): Promise<ChatSendResult> };
  chatModes: { settings(): ChatSettingsState; moderate(params: ChatModerateParams, options?: { background?: boolean }): Promise<ChatModerateResult> };
  /**
   * The alerts lane: Twitch lets nothing cover a clip. `hold` pauses it under the clip's own name and `letGo` ends
   * only that, so a pause the streamer made meanwhile stays.
   */
  alerts: { hold(): void; letGo(): void; playing(): boolean };
  music: { duck(reason: string, options: { always: boolean }): void; restore(reason: string): void };
  panic: { on(): boolean; subscribe(listener: () => void): () => void };
  rehearsal: Pick<Rehearsal, "active" | "subscribe">;
  /** "Cover swear words" (O-23): what goes on stream with the clip, its title and the raider's name, goes through it. */
  cover: { text(text: string): string; name(name: string): string };
  /** Null without OBS. */
  clipSource: ClipSource | null;
  /** Told when OBS connects or goes, to look for the clip's source again. */
  onObs?: (listener: () => void) => () => void;
  /** The overlay theme's main colour (#rrggbb), or null for the page's own. */
  accent: () => string | null;
  /** "21:01", as the streamer's clock shows it. */
  time: (at: number) => string;
  /** A line in Activity. */
  note: (text: string, ok: boolean) => void;
  /** Default RAID_CLIPS_ONLINE. */
  clips?: boolean;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  newId?: () => string;
}

export interface RaidWelcome {
  start(): void;
  /** Takes a clip off and stops every timer. What is to be put back stays written down for the next start. */
  stop(): Promise<void>;
  state(): RaidWelcomeState;
  subscribe(listener: (state: RaidWelcomeState) => void): () => void;
  prepare(eventId: string): Promise<RaidPrepareResult>;
  welcome(eventId: string, ticks: RaidTicks): Promise<RaidResult>;
  /** The hotkey, deck button and rule action: the newest raid, with the Studio's ticks; never an older one. */
  welcomeLast(): Promise<RaidResult>;
  stopClip(): RaidResult;
  retry(kind: RaidStep): Promise<RaidResult>;
  /** "Cancel" on a shoutout waiting its turn. */
  cancelShoutout(eventId: string): RaidResult;
  dismiss(): RaidWelcomeState;
  saveSettings(settings: RaidWelcomeSettings): Promise<RaidWelcomeState>;
  checkSource(): Promise<RaidWelcomeState>;
  addSource(): Promise<RaidResult>;
  tryClip(): Promise<RaidResult>;
}

/** What a prepared raid knew, so Welcome them does what the question showed. */
interface Prepared {
  category: string | null;
  clip: RaidClip | null;
}

interface Run {
  view: RaidWelcomeRun;
  offer: RaidOffer | null;
  prepared: Prepared;
  /** Made by rehearsal, or while it was on: nothing goes to Twitch. */
  pretend: boolean;
  /** The signed-in channel it was started on. */
  channel: string;
  /** Each step's pending timer. */
  timers: Map<RaidStep, () => void>;
  /** Ends a step that never hears back (STEP_ANSWER_MS). */
  watches: Map<RaidStep, () => void>;
  clip: ClipPlay | null;
  /** The recap has been told it was welcomed. */
  noted: boolean;
}

interface ClipPlay {
  clip: RaidClip;
  raider: Raider;
  /** The alerts lane is held for it. */
  held: boolean;
  shown: boolean;
  /** Stops listening for its sound. */
  unlisten: (() => void) | null;
}

/** A shoutout on its way: it outlives its welcome's panel when the next welcome starts while it waits. */
interface Shout {
  eventId: string;
  raider: Raider;
  channel: string;
  run: Run;
  /** Twitch's 429s waited out. */
  waits: number;
  /** When it goes (or went, while it is being sent); null before it has a turn. */
  until: number | null;
  cancel: (() => void) | null;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "Followers-only", "Subs-only", "Followers-only and subs-only". */
function modesWords(followers: boolean, subs: boolean): string {
  if (followers && subs) return "Followers-only and subs-only";
  return followers ? "Followers-only" : "Subs-only";
}

/**
 * A step still working after this long, with nothing heard, is over: nothing else would ever end it, and it
 * would hold the next welcome (RAID4-4). Far longer than Twitch or OBS take to answer or to be given up on.
 */
export const STEP_ANSWER_MS = 90_000;
/** What its line says then. It may have been done all the same, so nothing says it wasn't. */
const NO_ANSWER: Record<RaidStep, Pick<RaidStepView, "title" | "detail">> = {
  shoutout: { title: "The shoutout may not have gone", detail: "Twitch didn't answer. Check before trying again." },
  hello: { title: "The message may not be in chat", detail: "Twitch didn't answer. Check chat before trying again." },
  clip: { title: "The clip was taken off", detail: "OBS didn't answer. Check that OBS is open." },
  chatOpen: { title: "Chat modes may not have changed", detail: "Twitch didn't answer. Check Chat modes before trying again." },
};

/** Each step's line when it didn't happen. */
const NOT_DONE: Record<RaidStep, string> = {
  shoutout: "Not shouted out",
  hello: "Didn't say hello",
  clip: "The clip didn't play",
  chatOpen: "Chat modes weren't changed",
};

export function createRaidWelcome(deps: RaidWelcomeDeps): RaidWelcome {
  const log = deps.logger.child("raid-welcome");
  const clipsOn = deps.clips ?? RAID_CLIPS_ONLINE;
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  const settings = (): RaidWelcomeSettings => deps.settings.get(raidWelcomeArea);
  const listeners = new Set<(state: RaidWelcomeState) => void>();
  const cleanups: (() => void)[] = [];
  const prepared = new Map<string, Prepared>();
  /** Presses being started, so a second one does nothing. */
  const welcoming = new Set<string>();
  /** Offers from rehearsal's pretend audience: kept in memory only. */
  const pretendOffers: RaidOffer[] = [];
  /** Raiders banned for good since ShowSteward started: nothing more goes to them. */
  const banned = new Set<string>();
  /** Shoutouts waiting their turn or being sent, oldest first. */
  const shouts: Shout[] = [];
  let run: Run | null = null;
  let source: { status: RaidClipSourceStatus; problem: string | null } = { status: deps.clipSource ? "unknown" : "no-obs", problem: null };
  /** Twitch's next allowed shoutout, and the next to each channel, for `cooldownsOf`. */
  let shoutoutFrom = 0;
  const channelFrom = new Map<string, number>();
  let cooldownsOf: string | null = null;
  let started = false;
  let cancelExpiry: (() => void) | null = null;
  let cancelPutBack: (() => void) | null = null;
  let cancelFinished: (() => void) | null = null;
  let cancelSweep: (() => void) | null = null;
  let puttingBack = false;

  // ------------------------------------------------------------ state

  const savedOffers = (): RaidOffer[] => deps.settings.get(raidWelcomeNowArea).offers;
  /** Offered now: a rehearsal's, and real ones of the channel signed in (RAID4-14). */
  const offers = (): RaidOffer[] => {
    const at = now();
    const me = deps.channel()?.id ?? null;
    return [...pretendOffers, ...savedOffers().filter((offer) => offer.channel !== "" && offer.channel === me)]
      .filter((offer) => offer.until > at)
      .sort((a, b) => b.at - a.at)
      .slice(0, RAID_WELCOME_LIMITS.offers);
  };
  const isCurrent = (r: Run): boolean => run === r;

  function state(): RaidWelcomeState {
    return {
      settings: settings(),
      clips: { offered: clipsOn, source: source.status, problem: source.problem },
      offers: offers(),
      run: run ? structuredClone(run.view) : null,
      shoutouts: shouts
        .filter((s) => !isCurrent(s.run) && s.cancel !== null && s.until !== null)
        .slice(0, RAID_WELCOME_LIMITS.offers)
        .map((s) => ({ eventId: s.eventId, raider: { ...s.raider }, waitUntil: s.until! })),
    };
  }

  let last = "";
  function publish(): void {
    const next = state();
    const json = JSON.stringify(next);
    if (json === last) return;
    last = json;
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch (err) {
        log.error("a raid welcome listener failed", { error: err });
      }
    }
    watchExpiry(next.offers);
  }

  /** The next offer to go takes its button with it. */
  function watchExpiry(list: readonly RaidOffer[]): void {
    cancelExpiry?.();
    cancelExpiry = null;
    if (!started || list.length === 0) return;
    const next = Math.min(...list.map((offer) => offer.until));
    cancelExpiry = scheduleAt(deps.schedule, now, next, publish);
  }

  async function keepOffers(change: (offers: RaidOffer[]) => RaidOffer[]): Promise<void> {
    await deps.settings.update(raidWelcomeNowArea, (kept) => ({
      ...kept,
      offers: change(kept.offers.filter((offer) => offer.until > now())).slice(0, RAID_WELCOME_LIMITS.offers),
    }));
  }

  /** Twitch's waits belong to one channel: another signed in starts with none (RAID4-14). */
  function cooldownsFor(channel: string): void {
    if (cooldownsOf === channel) return;
    cooldownsOf = channel;
    shoutoutFrom = 0;
    channelFrom.clear();
  }

  // ------------------------------------------------------------ raids arriving

  function onRaid(eventId: string, payload: { user?: { id?: unknown; login?: unknown; displayName?: unknown }; viewers?: unknown }, pretend: boolean): void {
    const user = payload.user;
    if (!user || typeof user.id !== "string") return;
    // Rehearsal's pretend people have ids no Twitch user has: their raids are offered too, so it can be practised (REH4-5).
    if (!TWITCH_ID.test(user.id) && !(pretend && PRETEND_RAIDER_ID.test(user.id))) return;
    if (banned.has(user.id)) return;
    const viewers = typeof payload.viewers === "number" ? payload.viewers : 0;
    const { minViewers, offerMinutes } = settings();
    if (viewers < minViewers) return;
    const me = deps.channel();
    if (!pretend && !me) return;
    const at = now();
    const offer: RaidOffer = {
      eventId,
      raider: { id: user.id, login: text(user.login), name: text(user.displayName) || text(user.login) },
      channel: pretend || !me ? "" : me.id,
      viewers,
      at,
      until: at + offerMinutes * 60_000,
      welcomed: false,
    };
    if (pretend) {
      pretendOffers.unshift(offer);
      pretendOffers.splice(RAID_WELCOME_LIMITS.offers);
      publish();
      return;
    }
    void keepOffers((kept) => [offer, ...kept.filter((o) => o.eventId !== eventId)])
      .catch((err: unknown) => log.warn("could not keep the raid's button", { error: err }))
      .finally(publish);
  }

  /** Nothing is offered for a raider who was banned, and nothing more goes to one welcomed already (RAID4-2). */
  function onBan(userId: string): void {
    banned.add(userId);
    const pretend = pretendOffers.findIndex((offer) => offer.raider.id === userId);
    if (pretend >= 0) pretendOffers.splice(pretend, 1);
    for (const s of [...shouts]) if (s.raider.id === userId) endShout(s, { status: "stopped", title: NOT_DONE.shoutout, detail: BANNED });
    const r = run;
    if (r && r.view.raider.id === userId) stopForBan(r);
    if (!savedOffers().some((offer) => offer.raider.id === userId)) return publish();
    void keepOffers((kept) => kept.filter((offer) => offer.raider.id !== userId))
      .catch((err: unknown) => log.warn("could not take the banned raider's button away", { error: err }))
      .finally(publish);
  }

  function stopForBan(r: Run): void {
    takeClipOff(r, BANNED, false);
    for (const step of r.view.steps) {
      if (step.kind === "chatOpen" && step.status === "done" && !r.pretend) void closeChatEarly();
      else if (step.retry || step.status === "waiting") setStep(r, step.kind, { status: "stopped", title: NOT_DONE[step.kind], detail: BANNED });
    }
  }

  function onShoutout(n: TwitchNotification): void {
    if (n.type !== SHOUTOUT_CREATE_SUBSCRIPTION.type) return;
    const me = deps.channel();
    if (!me || n.event.broadcaster_user_id !== me.id) return;
    cooldownsFor(me.id);
    const until = (value: unknown): number | null => (typeof value === "string" && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null);
    const next = until(n.event.cooldown_ends_at);
    if (next !== null) shoutoutFrom = Math.max(shoutoutFrom, next);
    const to = n.event.to_broadcaster_user_id;
    const nextTo = until(n.event.target_cooldown_ends_at);
    if (typeof to === "string" && nextTo !== null) channelFrom.set(to, Math.max(channelFrom.get(to) ?? 0, nextTo));
  }

  // ------------------------------------------------------------ steps

  /** The recap's "You welcomed them", once something was done for a real raid (RAID4-15). */
  function noteWelcomed(r: Run): void {
    if (r.noted || r.pretend || !r.offer) return;
    r.noted = true;
    deps.onWelcomed?.({ name: r.offer.raider.name, at: r.offer.at });
  }

  function setStep(r: Run, kind: RaidStep, patch: Partial<RaidStepView>): void {
    if (!isCurrent(r)) return;
    const step = r.view.steps.find((s) => s.kind === kind);
    if (!step) return;
    Object.assign(step, { waitUntil: null, playing: null, retry: false, detail: null, stoppable: false }, patch);
    if (step.status === "done") noteWelcomed(r);
    watch(r, step);
    r.view.finished = r.view.steps.every((s) => s.status !== "working" && s.status !== "waiting");
    cancelFinished?.();
    cancelFinished = null;
    // A finished panel goes by itself, unless a fault waits for Try again.
    if (r.view.finished && !r.view.steps.some((s) => s.retry))
      cancelFinished = deps.schedule(() => {
        if (run === r && r.view.finished) {
          run = null;
          publish();
        }
      }, FINISHED_SHOWN_MS);
    publish();
  }

  /** A step at work has so long to be heard from again; a clip has its own length as well. */
  function watch(r: Run, step: RaidStepView): void {
    const { kind, status, playing } = step;
    r.watches.get(kind)?.();
    r.watches.delete(kind);
    if (status !== "working") return;
    const plays = playing ? Math.max(0, playing.startedAt + playing.seconds * 1000 - now()) : 0;
    r.watches.set(
      kind,
      deps.schedule(() => {
        r.watches.delete(kind);
        if (isCurrent(r)) noAnswer(r, kind);
      }, plays + STEP_ANSWER_MS),
    );
  }

  function noAnswer(r: Run, kind: RaidStep): void {
    log.warn("a raid welcome step was never answered", { step: kind });
    if (kind === "shoutout") for (const s of shouts.filter((o) => o.run === r && o.cancel === null)) shouts.splice(shouts.indexOf(s), 1);
    if (kind === "clip" && r.clip) {
      const play = r.clip;
      r.clip = null;
      void endClip(play);
    }
    // They may have gone off all the same: what was written down still goes back at its time.
    const record = kind === "chatOpen" ? chatRecord() : null;
    if (record) putBackAt(record.until);
    setStep(r, kind, { status: "failed", ...NO_ANSWER[kind], retry: true });
  }

  function later(r: Run, kind: RaidStep, ms: number, work: () => void): void {
    r.timers.get(kind)?.();
    r.timers.set(
      kind,
      deps.schedule(() => {
        r.timers.delete(kind);
        if (isCurrent(r)) work();
      }, ms),
    );
  }

  /** Each step runs by itself; whatever it throws ends it as failed, with Try again (RAID4-4). */
  function step(r: Run, kind: RaidStep): void {
    const work = (): Promise<void> => {
      switch (kind) {
        case "shoutout":
          return shoutout(r);
        case "hello":
          return hello(r);
        case "clip":
          return playClip(r);
        case "chatOpen":
          return openChat(r);
      }
    };
    // From its start: it may stop before it has said anything.
    const line = r.view.steps.find((s) => s.kind === kind);
    if (line) watch(r, line);
    void work().catch((err: unknown) => {
      log.warn("a raid welcome step failed", { step: kind, error: err });
      setStep(r, kind, { status: "failed", title: NOT_DONE[kind], detail: "Something went wrong in ShowSteward. Try again.", retry: true });
    });
  }

  /** Why a step of a real run must not go now: panic, a ban, another channel. Null when it may. */
  function stopReason(r: Run): string | null {
    if (deps.panic.on()) return "The panic button is on.";
    if (banned.has(r.view.raider.id)) return BANNED;
    if (r.channel !== "" && deps.channel()?.id !== r.channel) return SWITCHED;
    return null;
  }

  // ---- the shoutout

  function shoutout(r: Run): Promise<void> {
    if (r.pretend) {
      setStep(r, "shoutout", { status: "done", title: "Shouted out", detail: "Rehearsal: nothing went to Twitch." });
      return Promise.resolve();
    }
    return goShout({ eventId: r.view.eventId, raider: r.view.raider, channel: r.channel, run: r, waits: 0, until: null, cancel: null });
  }

  /** Says how a shoutout is going: on its welcome's line, or in Activity once another welcome has the panel. */
  function tellShout(s: Shout, patch: Partial<RaidStepView> & Pick<RaidStepView, "status">, quiet = false): void {
    if (isCurrent(s.run)) return setStep(s.run, "shoutout", patch);
    if (patch.status === "done") noteWelcomed(s.run);
    if (patch.status !== "waiting" && patch.status !== "working" && !quiet) {
      const ok = patch.status === "done";
      deps.note(ok ? `Shouted out ${s.raider.name}.` : `${s.raider.name} wasn't shouted out. ${patch.detail ?? ""}`.trim(), ok);
    }
    publish();
  }

  /** Takes a shoutout out of the line and says how it ended. */
  function endShout(s: Shout, patch: Partial<RaidStepView> & Pick<RaidStepView, "status">, quiet = false): void {
    s.cancel?.();
    s.cancel = null;
    const at = shouts.indexOf(s);
    if (at >= 0) shouts.splice(at, 1);
    tellShout(s, patch, quiet);
  }

  async function goShout(s: Shout): Promise<void> {
    const { raider } = s;
    const out = (patch: Partial<RaidStepView> & Pick<RaidStepView, "status">): void => endShout(s, patch);
    // Checked again just before it goes, as a wait may have been long (lesson 91).
    if (deps.panic.on()) return out({ status: "stopped", title: NOT_DONE.shoutout, detail: "The panic button is on.", retry: true });
    if (banned.has(raider.id)) return out({ status: "stopped", title: NOT_DONE.shoutout, detail: BANNED });
    const me = deps.channel();
    if (!me) return out({ status: "failed", title: NOT_DONE.shoutout, detail: "Connect Twitch first.", retry: true });
    if (me.id !== s.channel) return out({ status: "stopped", title: NOT_DONE.shoutout, detail: SWITCHED });
    cooldownsFor(me.id);
    if (!deps.live()) return out({ status: "failed", title: NOT_DONE.shoutout, detail: "Twitch only allows shoutouts while you are live.", retry: true });
    const at = now();
    const sameFrom = channelFrom.get(raider.id) ?? 0;
    if (sameFrom > at)
      return out({
        status: "skipped",
        title: NOT_DONE.shoutout,
        detail: `Twitch allows the same channel one shoutout an hour. ${raider.name} can have another at ${deps.time(sameFrom)}.`,
      });
    // Oldest first: one ahead goes first, and this one 2 minutes after it.
    const place = shouts.indexOf(s);
    const ahead = (place >= 0 ? shouts.slice(0, place) : shouts).map((o) => (o.until ?? at) + SHOUTOUT_GAP_MS);
    const turn = Math.max(shoutoutFrom, ...ahead);
    if (place < 0) shouts.push(s);
    if (turn > at) {
      s.until = turn;
      s.cancel?.();
      s.cancel = deps.schedule(() => {
        s.cancel = null;
        void goShout(s).catch((err: unknown) => log.warn("a waiting shoutout failed", { error: err }));
      }, turn - at);
      return tellShout(s, { status: "waiting", title: "The shoutout goes out in", detail: "Twitch allows one every 2 minutes", waitUntil: turn });
    }
    s.until = at;
    tellShout(s, { status: "working", title: "Shouting out" });
    try {
      await deps.helix.request("broadcaster", {
        method: "POST",
        path: "chat/shoutouts",
        query: { from_broadcaster_id: me.id, to_broadcaster_id: raider.id, moderator_id: me.id },
        feature: "shoutouts",
      });
      shoutoutFrom = Math.max(shoutoutFrom, now() + SHOUTOUT_GAP_MS);
      channelFrom.set(raider.id, Math.max(channelFrom.get(raider.id) ?? 0, now() + SAME_CHANNEL_GAP_MS));
      out({ status: "done", title: "Shouted out" });
    } catch (err) {
      if (err instanceof TwitchApiError && err.status === 429) {
        if ((err.detail ?? "").toLowerCase().includes("same")) {
          channelFrom.set(raider.id, Math.max(channelFrom.get(raider.id) ?? 0, now() + SAME_CHANNEL_GAP_MS));
          return out({ status: "skipped", title: NOT_DONE.shoutout, detail: shoutoutProblem(err, raider.name) });
        }
        if (s.waits++ < SHOUTOUT_WAITS) {
          shoutoutFrom = Math.max(shoutoutFrom, now() + SHOUTOUT_GAP_MS);
          s.until = null;
          return goShout(s);
        }
      }
      if (err instanceof TwitchApiError && err.code === "twitch-unavailable" && err.unsure)
        return out({ status: "failed", title: "The shoutout may not have gone", detail: "Twitch didn't answer. Check before trying again.", retry: true });
      const detail =
        err instanceof TwitchApiError && err.code === "missing-permission"
          ? "ShowSteward doesn't have Twitch's permission to send shoutouts yet. Allow it on the Twitch page in the Studio."
          : shoutoutProblem(err, raider.name);
      log.warn("the raid shoutout failed", { error: err });
      out({ status: "failed", title: NOT_DONE.shoutout, detail, retry: true });
    }
  }

  // ---- the hello

  async function hello(r: Run): Promise<void> {
    const typed = settings().helloText;
    const said = raidHello(typed, { raider: r.view.raider.name, category: r.prepared.category, viewers: r.offer?.viewers ?? 0 });
    if (r.pretend) return setStep(r, "hello", { status: "done", title: "Said hello in chat", detail: "Rehearsal: nothing went to Twitch." });
    const stop = stopReason(r);
    if (stop) return setStep(r, "hello", { status: "stopped", title: NOT_DONE.hello, detail: stop, retry: stop !== BANNED && stop !== SWITCHED });
    if (said.trim() === "") return setStep(r, "hello", { status: "skipped", title: NOT_DONE.hello, detail: "The hello has no words. Add them in the Studio." });
    setStep(r, "hello", { status: "working", title: "Saying hello in chat" });
    const sent = await deps.chat.send({ text: said, kind: "automatic", typed });
    if (sent.ok) return setStep(r, "hello", { status: "done", title: "Said hello in chat" });
    if (sent.code === "unavailable")
      return setStep(r, "hello", {
        status: "failed",
        title: "The message may not be in chat",
        detail: "Twitch didn't answer. Check chat before trying again.",
        retry: true,
      });
    setStep(r, "hello", { status: "failed", title: "The message wasn't sent", detail: sent.reason, retry: true });
  }

  // ---- the clip

  /** Where the clip's page is told what to play: after the #, which stays in OBS. What viewers see is covered (RAID4-10). */
  function clipAddress(clip: RaidClip, raider: Raider): string {
    const name = deps.cover.name(raider.name);
    // A covered name has its channel left off too: the address would say it.
    const login = name === raider.name && deps.cover.name(raider.login) === raider.login ? raider.login : "";
    const told = new URLSearchParams({ c: clip.id, n: name, l: login, t: deps.cover.text(clip.title), s: String(Math.ceil(clip.seconds)) });
    const accent = deps.accent();
    if (accent && /^#[0-9a-f]{6}$/i.test(accent)) told.set("a", accent.slice(1));
    return `${RAID_CLIP_PAGE}#${told.toString()}`;
  }

  /** Takes the clip off and gives back what it held. Never throws; false when OBS didn't hide it (it is tried again). */
  async function endClip(play: ClipPlay): Promise<boolean> {
    play.unlisten?.();
    play.unlisten = null;
    deps.music.restore(MUSIC_REASON);
    if (play.held) deps.alerts.letGo();
    play.held = false;
    if (!play.shown || !deps.clipSource) return true;
    play.shown = false;
    const hidden = await deps.clipSource.hide();
    if (!hidden) sweepSoon();
    return hidden;
  }

  /** Hides a clip left showing (after a hide OBS didn't take, a restart or a reconnect), and tries again until it is (RAID4-9). */
  async function sweepClip(then?: () => void): Promise<void> {
    if (!started || !clipsOn || !deps.clipSource) return;
    // A clip of ours is on: its own end takes it off.
    if (run?.clip?.shown) return;
    if (await deps.clipSource.sweep()) then?.();
    else sweepSoon(then);
  }
  function sweepSoon(then?: () => void): void {
    cancelSweep?.();
    cancelSweep = started
      ? deps.schedule(() => {
          cancelSweep = null;
          void sweepClip(then);
        }, HIDE_AGAIN_MS)
      : null;
  }

  async function playClip(r: Run): Promise<void> {
    const { clip } = r.prepared;
    const { raider } = r.view;
    if (!clip) return setStep(r, "clip", { status: "skipped", title: "No clip to play", detail: `${raider.name} has none` });
    if (r.pretend) return setStep(r, "clip", { status: "skipped", title: "No clip to play", detail: "A rehearsal plays no clip." });
    const sourceNow = deps.clipSource;
    if (!clipsOn || !sourceNow) return setStep(r, "clip", { status: "skipped", title: "No clip to play", detail: "Clips need their source in OBS." });
    const stop = stopReason(r);
    if (stop) return setStep(r, "clip", { status: "stopped", title: NOT_DONE.clip, detail: stop, retry: stop !== BANNED && stop !== SWITCHED });
    const play: ClipPlay = { clip, raider, held: false, shown: false, unlisten: null };
    r.clip = play;
    const mine = (): boolean => isCurrent(r) && r.clip === play;
    const name = clip.title || "their clip";

    // Twitch lets nothing cover a clip: an alert playing finishes first, and the rest wait.
    if (deps.alerts.playing()) {
      setStep(r, "clip", { status: "waiting", title: `Playing ${name} after the alert`, waitUntil: null, stoppable: true });
      const until = now() + CLIP_WAITS_FOR_ALERT_MS;
      while (deps.alerts.playing() && now() < until) {
        await new Promise<void>((resolve) => later(r, "clip", 500, resolve));
        if (!mine()) return;
      }
    }
    setStep(r, "clip", { status: "working", title: `Starting ${name}`, stoppable: true });
    // A clip deleted since the question is not shown (RAID4-8). Not knowing goes on: its sound is listened for.
    try {
      const there = await clipStillThere(deps.helix, clip.id);
      if (!mine()) return;
      if (!there) {
        r.clip = null;
        return setStep(r, "clip", { status: "failed", title: NOT_DONE.clip, detail: "Twitch no longer has it." });
      }
    } catch (err) {
      log.warn("could not ask Twitch whether the clip is still there", { error: err });
      if (!mine()) return;
    }
    deps.alerts.hold();
    play.held = true;
    deps.music.duck(MUSIC_REASON, { always: true });
    // Listening starts before it is shown, so the first sound is never missed.
    const sound: { at: number | null; heard: (() => void) | null } = { at: null, heard: null };
    play.unlisten = sourceNow.listen(() => {
      if (sound.at !== null) return;
      sound.at = now();
      sound.heard?.();
    });
    try {
      play.shown = true;
      await sourceNow.show(clipAddress(clip, raider), settings().clipVolumePercent);
    } catch (err) {
      log.warn("could not show the raider's clip", { error: err });
      await endClip(play);
      if (!mine()) return;
      r.clip = null;
      return setStep(r, "clip", {
        status: "failed",
        title: NOT_DONE.clip,
        detail: err instanceof Error && err.message.includes("isn't in OBS") ? err.message : "OBS didn't show it. Check that OBS is open.",
        retry: true,
      });
    }
    if (!mine()) return void endClip(play);
    // O-27: it has 8 seconds from being shown to make a sound; the clip's own time counts from that sound (lesson 13).
    if (sound.at === null)
      await new Promise<void>((resolve) => {
        sound.heard = resolve;
        later(r, "clip", RAID_WELCOME_LIMITS.clipStartMs, resolve);
      });
    sound.heard = null;
    if (!mine()) return;
    play.unlisten?.();
    play.unlisten = null;
    const startedAt = sound.at;
    if (startedAt === null) {
      await endClip(play);
      if (!mine()) return;
      r.clip = null;
      deps.note(`${raider.name}'s clip didn't start within 8 seconds, so it was taken off.`, false);
      return setStep(r, "clip", {
        status: "failed",
        title: "The clip didn't start",
        detail: "No sound came from it in 8 seconds, so it was taken off. Is this PC online?",
        retry: true,
      });
    }
    setStep(r, "clip", { status: "working", title: `Playing ${name}`, playing: { startedAt, seconds: clip.seconds }, stoppable: true });
    later(r, "clip", Math.max(0, startedAt + Math.ceil(clip.seconds * 1000) + CLIP_SLACK_MS - now()), () => {
      if (!mine()) return;
      r.clip = null;
      void endClip(play).then((hidden) => {
        if (hidden) return setStep(r, "clip", { status: "done", title: `Played ${name}` });
        setStep(r, "clip", {
          status: "failed",
          title: `${name.charAt(0).toUpperCase()}${name.slice(1)} is still on stream`,
          detail: `OBS didn't hide it. ShowSteward keeps trying; you can also hide "ShowSteward Clip" in OBS.`,
        });
        sweepSoon(() => setStep(r, "clip", { status: "done", title: `Played ${name}` }));
      });
    });
  }

  function takeClipOff(r: Run, detail: string | null, retry = true): boolean {
    const play = r.clip;
    if (!play) return false;
    r.clip = null;
    r.timers.get("clip")?.();
    r.timers.delete("clip");
    void endClip(play);
    setStep(r, "clip", { status: "stopped", title: `Stopped ${play.clip.title || "their clip"}`, detail, retry });
    return true;
  }

  // ---- letting everyone chat

  const chatRecord = (): RaidChat | null => deps.settings.get(raidWelcomeNowArea).chat;
  const setChatRecord = (chat: RaidChat | null): Promise<void> => deps.settings.update(raidWelcomeNowArea, (kept) => ({ ...kept, chat }));

  function backWords(record: RaidChat): string {
    const what = modesWords(record.followersMinutes !== null, record.subscribersOnly);
    return `${what} ${what.includes(" and ") ? "come" : "comes"} back at ${deps.time(record.until)}`;
  }

  async function openChat(r: Run): Promise<void> {
    const minutes = settings().chatMinutes;
    if (r.pretend) return setStep(r, "chatOpen", { status: "done", title: "Everyone can chat", detail: "Rehearsal: nothing went to Twitch." });
    // Panic's chat modes are panic's until its Undo (RAID4-1).
    const stop = stopReason(r);
    if (stop) return setStep(r, "chatOpen", { status: "stopped", title: NOT_DONE.chatOpen, detail: stop, retry: stop !== BANNED && stop !== SWITCHED });
    const me = deps.channel();
    if (!me) return setStep(r, "chatOpen", { status: "failed", title: NOT_DONE.chatOpen, detail: "Connect Twitch first.", retry: true });
    // What Twitch says is on now, not what was written down last time (RAID4-3).
    const modes: ChatModes | null = deps.chatModes.settings().modes;
    if (!modes)
      return setStep(r, "chatOpen", {
        status: "failed",
        title: NOT_DONE.chatOpen,
        detail: "ShowSteward couldn't tell which are on, so it left them.",
        retry: true,
      });
    const before = chatRecord();
    const mine = before && before.channel === me.id ? before : null;
    const until = now() + minutes * 60_000;
    const followers = modes.followersMinutes !== null;
    if (!followers && !modes.subscribersOnly) {
      if (!mine) return setStep(r, "chatOpen", { status: "done", title: "Everyone can chat already" });
      // Still open from the last welcome: for longer, and what goes back is what was there before that one.
      const longer = { ...mine, until: Math.max(mine.until, until) };
      await setChatRecord(longer);
      putBackAt(longer.until);
      return setStep(r, "chatOpen", { status: "done", title: "Everyone can chat", detail: backWords(longer) });
    }
    // What is on now goes off and comes back as it is now; what the last welcome switched off still comes back as it was.
    const record: RaidChat = {
      channel: me.id,
      followersMinutes: followers ? modes.followersMinutes : (mine?.followersMinutes ?? null),
      subscribersOnly: modes.subscribersOnly || (mine?.subscribersOnly ?? false),
      until: Math.max(mine?.until ?? 0, until),
      tries: 0,
    };
    setStep(r, "chatOpen", { status: "working", title: "Letting everyone chat" });
    // Written before the change, so it is put back even if ShowSteward closes in between (lesson 7).
    try {
      await setChatRecord(record);
    } catch (err) {
      log.warn("could not write down what to put back", { error: err });
      await setChatRecord(before).catch(() => undefined);
      return setStep(r, "chatOpen", {
        status: "failed",
        title: NOT_DONE.chatOpen,
        detail: "ShowSteward couldn't save what to put back, so it left chat as it was.",
        retry: true,
      });
    }
    // Asked again after the wait (lesson 18).
    const late = isCurrent(r) ? stopReason(r) : "";
    if (late !== null) {
      await setChatRecord(before).catch(() => undefined);
      return setStep(r, "chatOpen", { status: "stopped", title: NOT_DONE.chatOpen, detail: late || null, retry: late !== BANNED && late !== SWITCHED });
    }
    const change: Partial<ChatModes> = {};
    if (followers) change.followersMinutes = null;
    if (modes.subscribersOnly) change.subscribersOnly = false;
    const done = await deps.chatModes.moderate({ action: "modes", modes: change }, { background: true });
    if (!done.ok) {
      // A refusal changed nothing, so the record goes back as it was. Only an unsure answer keeps it: the change may have happened (lesson 11).
      if (done.reason !== UNSURE_MESSAGE) await setChatRecord(before).catch((err: unknown) => log.warn("could not take back what to put back", { error: err }));
      const kept = chatRecord();
      if (kept) putBackAt(kept.until);
      return setStep(r, "chatOpen", { status: "failed", title: NOT_DONE.chatOpen, detail: done.reason, retry: true });
    }
    putBackAt(record.until);
    setStep(r, "chatOpen", { status: "done", title: "Everyone can chat", detail: backWords(record) });
    // Banned while Twitch was being asked: what was opened goes back now.
    if (banned.has(r.view.raider.id)) await closeChatEarly();
  }

  function putBackAt(at: number): void {
    cancelPutBack?.();
    cancelPutBack = started ? deps.schedule(() => void putBack(), Math.max(0, at - now())) : null;
  }

  /** The raider was banned: what was opened goes back now, not at the end of the time. */
  async function closeChatEarly(): Promise<void> {
    const record = chatRecord();
    if (!record || record.until <= now() || record.channel !== deps.channel()?.id) return;
    try {
      await setChatRecord({ ...record, until: now() });
    } catch (err) {
      log.warn("could not bring the chat modes' return forward", { error: err });
    }
    await putBack();
  }

  /** Puts back what is still off, exactly as it was. */
  async function putBack(): Promise<void> {
    const record = chatRecord();
    if (!record || puttingBack) return;
    if (record.until > now()) return putBackAt(record.until);
    puttingBack = true;
    try {
      const again = async (why: string): Promise<void> => {
        const tries = record.tries + 1;
        if (tries >= PUT_BACK_TRIES || now() - record.until > PUT_BACK_FOR_MS) {
          await setChatRecord(null);
          const what = modesWords(record.followersMinutes !== null, record.subscribersOnly);
          deps.note(`${what} couldn't be put back on after the raid. ${why} Turn ${what.includes(" and ") ? "them" : "it"} on in Chat modes.`, false);
          return;
        }
        await setChatRecord({ ...record, tries });
        cancelPutBack = deps.schedule(() => void putBack(), PUT_BACK_AGAIN_MS);
      };
      const me = deps.channel();
      if (!me || me.id !== record.channel) return await again("Twitch isn't connected to that channel.");
      if (deps.panic.on()) {
        // Undo puts back what panic found; this goes after it, so nothing is left off.
        cancelPutBack = deps.schedule(() => void putBack(), PUT_BACK_AGAIN_MS);
        return;
      }
      // Nothing goes to Twitch while a rehearsal runs (D-47): wait for its end without using up a try (REH4-11).
      if (deps.rehearsal.active()) {
        cancelPutBack = deps.schedule(() => void putBack(), PUT_BACK_AGAIN_MS);
        return;
      }
      const modes = deps.chatModes.settings().modes;
      if (!modes) return await again("ShowSteward couldn't tell which chat modes are on.");
      const change: Partial<ChatModes> = {};
      // Only what is still as the welcome left it: a mode somebody put back on since is theirs (lesson 98).
      if (record.followersMinutes !== null && modes.followersMinutes === null) change.followersMinutes = record.followersMinutes;
      if (record.subscribersOnly && !modes.subscribersOnly) change.subscribersOnly = true;
      if (Object.keys(change).length > 0) {
        const done = await deps.chatModes.moderate({ action: "modes", modes: change }, { background: true });
        if (!done.ok) return await again(done.reason);
      }
      await setChatRecord(null);
      const r = run;
      const chatStep = r?.view.steps.find((s) => s.kind === "chatOpen");
      if (r && chatStep?.status === "done" && chatStep.detail?.includes("back at")) {
        const what = modesWords(record.followersMinutes !== null, record.subscribersOnly);
        setStep(r, "chatOpen", { status: "done", title: "Everyone can chat", detail: `${what} ${what.includes(" and ") ? "are" : "is"} back on` });
      }
    } catch (err) {
      log.warn("could not put the chat modes back", { error: err });
      cancelPutBack = deps.schedule(() => void putBack(), PUT_BACK_AGAIN_MS);
    } finally {
      puttingBack = false;
    }
  }

  // ------------------------------------------------------------ the question and the press

  function findOffer(eventId: string): RaidOffer | null {
    return offers().find((offer) => offer.eventId === eventId) ?? null;
  }
  const gone = (): { ok: false; reason: string } => ({
    ok: false,
    reason: `This raid's button has gone: it stays for ${plural(settings().offerMinutes, "minute", "minutes")}.`,
  });

  /** The question's chat line, from the modes Twitch reports (RAID4-3). */
  function chatNow(): { chat: string; needed: boolean } {
    const modes = deps.chatModes.settings().modes;
    if (!modes) return { chat: "ShowSteward can't tell which chat modes are on", needed: false };
    const followers = modes.followersMinutes !== null;
    if (followers || modes.subscribersOnly) {
      const what = modesWords(followers, modes.subscribersOnly);
      return { chat: `${what} ${what.includes(" and ") ? "are" : "is"} on now`, needed: true };
    }
    const me = deps.channel();
    const kept = chatRecord();
    if (kept && me && kept.channel === me.id && kept.until > now()) return { chat: `Everyone can chat until ${deps.time(kept.until)}`, needed: true };
    return { chat: "Everyone can chat already", needed: false };
  }

  const clipsUsable = (): boolean => clipsOn && deps.clipSource !== null && source.status === "in-obs";

  async function prepare(eventId: string): Promise<RaidPrepareResult> {
    // Said in the question itself, before anything is asked of Twitch (RAID4-1).
    if (deps.panic.on()) return { ok: false, reason: PANIC_REFUSAL };
    const offer = findOffer(eventId);
    if (!offer) return gone();
    if (offer.welcomed) return { ok: false, reason: `${offer.raider.name} has been welcomed already.` };
    const s = settings();
    const pretend = pretendOffers.includes(offer);
    let category: string | null = null;
    let clip: RaidClip | null = null;
    let noClip: string | null = null;
    if (!pretend) {
      try {
        category = await raiderCategory(deps.helix, offer.raider.id);
      } catch (err) {
        log.warn("could not ask Twitch what the raider was playing", { error: err });
      }
    }
    if (clipsUsable()) {
      if (pretend) noClip = "A rehearsal plays no clip";
      else
        try {
          clip = await raiderClip(deps.helix, offer.raider.id, s.clipMaxSeconds, now());
          if (!clip) noClip = `${offer.raider.name} has none`;
        } catch (err) {
          log.warn("could not ask Twitch for the raider's clips", { error: err });
          noClip = "Twitch didn't list their clips";
        }
    }
    prepared.set(eventId, { category, clip });
    const chat = chatNow();
    const question: RaidQuestion = {
      eventId,
      raider: offer.raider,
      viewers: offer.viewers,
      hello: raidHello(s.helloText, { raider: offer.raider.name, category, viewers: offer.viewers }),
      clipsOffered: clipsUsable(),
      clip,
      noClip,
      chat: chat.chat,
      chatNeeded: chat.needed,
      chatMinutes: s.chatMinutes,
      ticks: {
        shoutout: s.shoutout,
        hello: s.hello && s.helloText !== "",
        clip: s.clip && clip !== null && clipsUsable(),
        chatOpen: s.chatOpen && chat.needed,
      },
    };
    return { ok: true, question };
  }

  function clearRun(): void {
    const old = run;
    if (!old) return;
    for (const cancel of [...old.timers.values(), ...old.watches.values()]) cancel();
    old.timers.clear();
    old.watches.clear();
    if (old.clip) void endClip(old.clip);
    old.clip = null;
    run = null;
    cancelFinished?.();
    cancelFinished = null;
  }

  /** The run's only unfinished line is a shoutout waiting its turn: the next welcome may start, and it goes on (RAID4-7). */
  const onlyShoutoutWaits = (r: Run): boolean =>
    r.clip === null && r.view.steps.every((s) => (s.status !== "working" && s.status !== "waiting") || (s.kind === "shoutout" && s.status === "waiting"));

  function begin(raider: Raider, offer: RaidOffer | null, ticks: RaidTicks, known: Prepared, pretend: boolean): Run {
    clearRun();
    const kinds = RAID_STEPS.filter((kind) => ticks[kind]);
    const r: Run = {
      view: {
        id: newId(),
        eventId: offer?.eventId ?? "",
        raider,
        at: now(),
        steps: kinds.map((kind) => ({ kind, status: "working", title: "", detail: null, waitUntil: null, playing: null, retry: false, stoppable: false })),
        finished: false,
      },
      offer,
      prepared: known,
      pretend,
      channel: pretend ? "" : (deps.channel()?.id ?? ""),
      timers: new Map(),
      watches: new Map(),
      clip: null,
      noted: false,
    };
    run = r;
    for (const kind of kinds) step(r, kind);
    return r;
  }

  async function welcome(eventId: string, ticks: RaidTicks): Promise<RaidResult> {
    // Pressed twice: once.
    if (welcoming.has(eventId) || (run && run.view.eventId === eventId)) return { ok: true, done: "Welcoming them" };
    welcoming.add(eventId);
    try {
      return await welcomeOnce(eventId, ticks);
    } finally {
      welcoming.delete(eventId);
    }
  }

  async function welcomeOnce(eventId: string, ticks: RaidTicks): Promise<RaidResult> {
    // The guard is in the press itself, so the question, the hotkey, the deck and a rule all get it (RAID4-1).
    if (deps.panic.on()) return { ok: false, reason: PANIC_REFUSAL };
    const offer = findOffer(eventId);
    if (!offer) return gone();
    if (offer.welcomed) return { ok: false, reason: `${offer.raider.name} has been welcomed already.` };
    if (banned.has(offer.raider.id)) return { ok: false, reason: `${offer.raider.name} was banned.` };
    if (run && !run.view.finished && !onlyShoutoutWaits(run)) return { ok: false, reason: `Wait until ${run.view.raider.name}'s welcome has finished.` };
    if (!RAID_STEPS.some((kind) => ticks[kind])) return { ok: false, reason: "Tick at least one thing to do." };
    const pretend = pretendOffers.includes(offer) || deps.rehearsal.active();
    const known = prepared.get(eventId) ?? { category: null, clip: null };
    const usable: RaidTicks = { ...ticks, clip: ticks.clip && clipsUsable() && known.clip !== null };
    prepared.delete(eventId);
    // Started before anything is awaited, so nothing can change in between; the button goes after.
    begin(offer.raider, offer, usable, known, pretend);
    const pretendOffer = pretendOffers.find((o) => o.eventId === eventId);
    if (pretendOffer) pretendOffer.welcomed = true;
    // Pressed during a rehearsal, a real raid got nothing on Twitch, so it is still to be welcomed.
    else if (!pretend)
      try {
        await keepOffers((kept) => kept.map((o) => (o.eventId === eventId ? { ...o, welcomed: true } : o)));
      } catch (err) {
        log.warn("could not note the raid as welcomed", { error: err });
      }
    publish();
    return { ok: true, done: `Welcoming ${offer.raider.name}` };
  }

  async function welcomeLast(): Promise<RaidResult> {
    // The newest only: when it was welcomed already, say so, never fall back to an older one (RAID4-6).
    const newest = offers()[0];
    if (!newest) return { ok: false, reason: "No raid is waiting to be welcomed." };
    if (newest.welcomed) return { ok: false, reason: `${newest.raider.name} has been welcomed already.` };
    const asked = await prepare(newest.eventId);
    if (!asked.ok) return asked;
    return welcome(newest.eventId, asked.question.ticks);
  }

  // ------------------------------------------------------------ the clip's source

  async function look(): Promise<void> {
    if (!clipsOn) return;
    if (!deps.clipSource) {
      source = { status: "no-obs", problem: null };
      return publish();
    }
    try {
      source = await deps.clipSource.check();
    } catch (err) {
      log.warn("could not look for the clip's source", { error: err });
      source = { status: "unknown", problem: "ShowSteward couldn't read OBS." };
    }
    publish();
  }

  // ------------------------------------------------------------ the part

  return {
    start() {
      if (started) return;
      started = true;
      cleanups.push(
        deps.bus.subscribe(
          (event, meta) => {
            if (meta.test) return;
            if (event.type === "twitch.raid") onRaid(event.id, event.payload as Parameters<typeof onRaid>[1], meta.rehearsal === true);
            else if (event.type === "twitch.ban") {
              const p = event.payload as { user?: { id?: unknown }; permanent?: unknown };
              if (p.permanent === true && typeof p.user?.id === "string") onBan(p.user.id);
            }
          },
          { types: ["twitch.raid", "twitch.ban"] },
        ),
        deps.eventSub.declare(SHOUTOUT_CREATE_SUBSCRIPTION),
        deps.eventSub.onNotification(onShoutout),
        deps.settings.subscribe(raidWelcomeArea, () => publish()),
        deps.panic.subscribe(() => {
          if (!deps.panic.on()) return;
          for (const s of [...shouts])
            if (s.cancel !== null) endShout(s, { status: "stopped", title: NOT_DONE.shoutout, detail: "The panic button was pressed.", retry: true });
          if (run) takeClipOff(run, "The panic button was pressed.");
        }),
      );
      if (deps.watchChannel)
        cleanups.push(
          deps.watchChannel(() => {
            const me = deps.channel()?.id;
            if (me === undefined) return;
            for (const s of [...shouts])
              if (s.cancel !== null && s.channel !== me) endShout(s, { status: "stopped", title: NOT_DONE.shoutout, detail: SWITCHED });
          }),
        );
      // What the rehearsal's pretend audience brought goes with it.
      cleanups.push(
        deps.rehearsal.subscribe((active) => {
          if (active) return;
          pretendOffers.length = 0;
          if (run?.pretend) clearRun();
          publish();
        }),
      );
      if (deps.onObs)
        cleanups.push(
          deps.onObs(() => {
            void look();
            void sweepClip();
          }),
        );
      // What a welcome opened before ShowSteward closed goes back, for a day.
      const kept = chatRecord();
      if (kept && now() - kept.until > PUT_BACK_FOR_MS) void setChatRecord(null).catch(() => undefined);
      else if (kept) putBackAt(kept.until);
      void look();
      // A clip left on stream when ShowSteward last stopped is taken off.
      void sweepClip();
      publish();
    },
    async stop() {
      started = false;
      for (const cleanup of cleanups.splice(0)) cleanup();
      cancelExpiry?.();
      cancelPutBack?.();
      cancelFinished?.();
      cancelSweep?.();
      cancelSweep = null;
      for (const s of shouts.splice(0)) s.cancel?.();
      const play = run?.clip ?? null;
      if (run) run.clip = null;
      clearRun();
      if (play) await endClip(play);
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    prepare,
    welcome,
    welcomeLast,
    stopClip() {
      if (!run || !takeClipOff(run, null)) return { ok: false, reason: "No clip is playing." };
      return { ok: true, done: "Clip stopped" };
    },
    retry(kind) {
      const r = run;
      const was = r?.view.steps.find((s) => s.kind === kind);
      if (!r || !was || !was.retry) return Promise.resolve({ ok: false, reason: "There is nothing to try again." });
      if (!r.pretend) {
        if (deps.panic.on()) return Promise.resolve({ ok: false, reason: "The panic button is on. Try again after Undo." });
        if (banned.has(r.view.raider.id)) return Promise.resolve({ ok: false, reason: `${r.view.raider.name} was banned.` });
        if (r.channel !== "" && deps.channel()?.id !== r.channel) return Promise.resolve({ ok: false, reason: SWITCHED });
      }
      // "Try again" does the work again (lesson 83).
      setStep(r, kind, { status: "working", title: was.title });
      step(r, kind);
      return Promise.resolve({ ok: true, done: "Trying again" });
    },
    cancelShoutout(eventId) {
      const waiting = shouts.filter((s) => s.eventId === eventId && s.cancel !== null);
      if (waiting.length === 0) return { ok: false, reason: "No shoutout is waiting for that raid." };
      for (const s of waiting) endShout(s, { status: "stopped", title: NOT_DONE.shoutout, detail: "You cancelled it.", retry: true }, true);
      return { ok: true, done: "Shoutout cancelled" };
    },
    dismiss() {
      if (run?.view.finished) {
        clearRun();
        publish();
      }
      return state();
    },
    async saveSettings(next) {
      // The streamer's own change, kept also during a rehearsal: only what the rehearsal does is not kept.
      const parsed = raidWelcomeSettingsSchema.parse(next);
      await deps.settings.set(raidWelcomeArea, parsed);
      publish();
      return state();
    },
    async checkSource() {
      await look();
      return state();
    },
    async addSource() {
      if (!clipsOn) return { ok: false, reason: "Clips aren't in ShowSteward yet." };
      if (!deps.clipSource) return { ok: false, reason: "OBS isn't connected. Open OBS, and ShowSteward connects by itself." };
      const problem = await deps.clipSource.add();
      await look();
      return problem === null ? { ok: true, done: `"ShowSteward Clip" is in every scene` } : { ok: false, reason: problem };
    },
    async tryClip() {
      if (!clipsUsable()) return { ok: false, reason: "Add the clip's source to OBS first." };
      if (run && !run.view.finished) return { ok: false, reason: `Wait until ${run.view.raider.name}'s welcome has finished.` };
      const me = deps.channel();
      if (!me) return { ok: false, reason: "Connect Twitch first." };
      let clip: RaidClip | null;
      try {
        clip = await raiderClip(deps.helix, me.id, settings().clipMaxSeconds, now());
      } catch {
        return { ok: false, reason: "Twitch didn't list your clips. Try again in a minute." };
      }
      if (!clip) return { ok: false, reason: `You have no clips of ${settings().clipMaxSeconds} seconds or less to try it with.` };
      begin(
        { id: me.id, login: me.login, name: me.name },
        null,
        { shoutout: false, hello: false, clip: true, chatOpen: false },
        { category: null, clip },
        false,
      );
      return { ok: true, done: `Playing ${clip.title || "your clip"} in OBS` };
    },
  };
}
