/**
 * Wheels (S-44, O-25; decision record 58): the streamer's wheels, and spinning them on stream.
 *
 * - The wheels are kept in the "wheels" settings area. Each has a revision, so a save from a window
 *   that started from an older one is refused and that window shows the wheel as it is now.
 * - A spin waits for its turn in the Alerts lane, so one spins at a time and none starts while an
 *   alert plays. When its turn comes the choice is picked, then the wheel goes in the Wheel widget's
 *   `spin` prop (withWheel) for every copy of the overlay to draw the same.
 * - When it lands: "Say it in chat", "Take that choice off until you reset it", and the
 *   "wheel.landed" event for rules and Activity. If viewers can't see it, it lands at once, is still
 *   said in chat, and the event says why viewers didn't see it.
 * - A test spin shows on stream marked as a test and keeps and sends nothing. For a rehearsal's spins (its
 *   pretend audience's, its rules' and the streamer's press in one) nothing goes to chat and no choice is
 *   taken off, also when one lands after the rehearsal. A real viewer's spin meanwhile is real (lesson 138).
 * - Viewers spin it with its command or its channel point reward. Who may, and how often, is the wheel's.
 *   A redemption that can't spin (switched off, too many waiting, dropped, closing) is said in Activity
 *   and the log, and its points go back where ShowSteward made the reward. Each is written down until it has
 *   landed or been given back (`wheel-paid`), so one that waited when ShowSteward crashed is given back at the next start.
 * - A spin no rule made can't be replayed: Replay on its event offers the event's other plays.
 * - A rule's spin is the viewer's whose event started the rule; "The wheel lands" can't set off a
 *   rule that spins the same wheel again (the engine's "its own actions led to this", whose window
 *   starts when the spin gets its turn).
 */
import { randomBytes } from "node:crypto";
import type { Random } from "../giveaways/index.js";
import {
  NEW_WHEEL,
  pickWheelChoice,
  WHEEL_LANDED_EVENT,
  WHEEL_LIMITS,
  WHEEL_TIMES,
  WHEEL_WIDGET,
  wheelIdSchema,
  wheelSchema,
  wheelWords,
  withLive,
  type PlayerState,
  type QueueLaneState,
  type StreamEvent,
  type Wheel,
  type WheelFrom,
  type WheelPaid,
  type WheelLandedPayload,
  type WheelOnStream,
  type WheelsSettings,
  type WheelsState,
  type WheelTryResult,
  type WheelVia,
} from "@showsteward/protocol";
import type { CommandWords } from "../commands/index.js";
import { wordTakenMessage } from "../commands/index.js";
import { counterRoleAllows } from "../counters/index.js";
import {
  payloadOf,
  personOf,
  showsTestTag,
  type ActionContext,
  type ActionDefinition,
  type DeliveryMeta,
  type EventBus,
  type EventPerson,
  type FollowerCheck,
} from "../engine/index.js";
import { steadyNow, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { takeTurn, type RequestPlay } from "../scheduler/index.js";
import type { Settings } from "../settings/index.js";
import { wheelPaidArea, wheelsArea } from "./area.js";

export const WHEEL_SPIN_ACTION = "wheel.spin";

export type WheelChanged = { ok: true; id: string | null } | { ok: false; reason: string; changedElsewhere?: boolean };
export type WheelSpun = { ok: boolean; message: string };
/**
 * Why a spin asked for now waits in the Alerts lane, or null when it can start at once: "panic", the
 * panic button holds everything; "after-panic", after its Undo what it held waits for the streamer
 * to choose; "held", the streamer held alerts; "paused", the lane is paused; "playing", something
 * plays or waits before it.
 */
export type AlertsWait = "panic" | "after-panic" | "held" | "paused" | "playing" | null;

/** Why the Alerts lane would keep a spin waiting, from its state (the queue's `alerts` lane). */
export function alertsWaitOf(lane: Pick<QueueLaneState, "heldBy" | "held" | "paused" | "running" | "queued"> | undefined): AlertsWait {
  if (!lane) return null;
  if (lane.heldBy === "panic" || lane.heldBy === "after-panic") return lane.heldBy;
  if (lane.held) return "held";
  if (lane.paused) return "paused";
  return lane.running.length > 0 || lane.queued.length > 0 ? "playing" : null;
}
/** How giving a viewer's channel points back went, for a redemption that didn't spin the wheel. */
export type WheelRefund = { kind: "refunded" } | { kind: "not-ours" } | { kind: "done-already" } | { kind: "failed"; reason: string };
/** A redemption that spins a wheel: what the viewer paid for. */
export interface WheelRedemption {
  rewardId: string;
  redemptionId: string;
  title: string;
  cost: number;
}
/** Replay's words for a spin: no rule made it, so there is no rule to run again. */
export const SPIN_NO_REPLAY = "A wheel's spin can't be replayed. Spin the wheel again instead.";

export interface WheelsDeps {
  settings: Pick<Settings, "get" | "set" | "subscribe" | "status">;
  requestPlay: RequestPlay;
  /** Why viewers can't see the wheel now ("Not shown: the Just chatting layout doesn't have the wheel"), or null. */
  cannotShow(): string | null;
  /** OBS is showing the overlay page. */
  pageOpen(): boolean;
  /** Why a spin asked for now would wait in the Alerts lane, or null. */
  alertsWait(): AlertsWait;
  /**
   * Gives a viewer's points back for a redemption that couldn't spin the wheel (Twitch's Update
   * Redemption Status, CANCELED): only for a reward ShowSteward made that still waits in its queue.
   */
  refund?(redemption: WheelRedemption): Promise<WheelRefund>;
  /** A line in Activity, for a redemption that didn't spin: `who` is the viewer, shown in bold. */
  note?(line: { who: string; text: string; ok: boolean; test: boolean; person?: { id: string; login: string; name: string } }): void;
  /** A wheel was renamed: steps that name it by its old name are moved to its id (lesson 93). */
  renamed?(from: string, wheel: Pick<Wheel, "id" | "name">): void;
  /** Sends "Say it in chat", as a reply to `replyTo` when there is one. `typed`: the streamer's own line, not filled in. */
  say(wheel: Pick<Wheel, "id" | "name">, text: string, replyTo: string | null, typed: string): Promise<void>;
  bus: Pick<EventBus, "publish" | "subscribe">;
  /** notSent lists what would have gone to chat while rehearsing. */
  rehearsal: { active(): boolean; notSent?(what: string): void };
  /** The channel signed in, for {user} when the streamer spins it; null when signed out. */
  streamer(): { id: string; login: string; displayName: string } | null;
  /** Told when who is signed in may have changed: points left owed by a crash wait for their channel. */
  watchChannel?(listener: () => void): () => void;
  words?: Pick<CommandWords, "taken">;
  followerCheck?: FollowerCheck;
  /** From 0 up to 1. Default Math.random. */
  random?: Random;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

/** Who spun it, and how. */
interface Spinner {
  via: WheelVia;
  person: EventPerson | null;
  test: boolean;
  /** Made by rehearsal's pretend audience. */
  pretend: boolean;
  /** The chat message to reply to. */
  replyTo: string | null;
  /** The rule run, for a rule's spin. */
  ctx?: ActionContext;
  event?: StreamEvent;
  /** A channel point redemption paid for it. */
  paid?: WheelRedemption;
  /** Decision record 64: a mod spun it from the mod view. */
  mod?: { login: string; name: string };
}

type Owed = WheelPaid["waiting"][number];

interface Turn {
  key: string;
  wheel: string;
  by: string | null;
  /** Paid for with channel points: not counted in the five waiting. */
  paid: boolean;
  /** Takes it out of the queue before its turn: ShowSteward is closing. */
  leave: AbortController;
}

export interface Wheels {
  state(): WheelsState;
  subscribe(listener: (state: WheelsState) => void): () => void;
  create(name?: string): WheelChanged;
  save(rev: number, wheel: Wheel): WheelChanged;
  setOn(id: string, on: boolean): WheelChanged;
  remove(id: string): WheelChanged;
  restore(wheel: Wheel, at: number): WheelChanged;
  /** Puts back every choice taken off. */
  reset(id: string): WheelChanged;
  /** "!spin" and the like: each command of a wheel that is on with its command on, for rehearsal's pretend audience. */
  commands(): string[];
  /**
   * The streamer pressed Spin, or a mod did on the mod view (`mod`, decision record 64: Activity names them). Answers at
   * once: it spins now, or waits its turn.
   */
  spin(id: string, from: WheelFrom, mod?: { login: string; name: string }): WheelSpun;
  /** S-44 "Try a spin": picks as a spin on stream does, and nothing else happens. */
  tryIt(shares: readonly number[]): WheelTryResult;
  /** The overlay state with the spinning wheel in every Wheel widget's `spin` prop (null when none spins). */
  withWheel(state: PlayerState): PlayerState;
  /** The "wheel.spin" rule action. */
  action: ActionDefinition<{ wheel: string }>;
  /** A giveaway's names on the Wheel, landing on its fair pick (decision 68, O-33). */
  spinNames(spin: {
    names: readonly string[];
    landed: number;
    title: string;
    test: boolean;
    /** Part of a rehearsal: it leaves the queue with it when the rehearsal ends. */
    rehearsal?: boolean;
  }): NamesSpin;
  start(): void;
  /** Takes the spins out of the queue and, for those viewers paid for, gives the points back where it can. */
  stop(): Promise<void>;
}

/** How it went: true once it has landed and left, false when it didn't spin. "closing": ShowSteward closed before it was over. */
export type NamesSpun = boolean | "closing";
/** `cancel` takes it out of the queue, or off the stream when it spins already; `done` then settles false. */
export type NamesSpin = { ok: true; done: Promise<NamesSpun>; cancel: () => void } | { ok: false; reason: string };

const newId = (prefix: "wh" | "wc"): string => `${prefix}-${randomBytes(6).toString("hex")}`;
/** What Spin says when the Alerts lane keeps it waiting, for each reason (WHEEL4-4). */
const WAIT_WORDS: Readonly<Record<NonNullable<AlertsWait>, (wheel: string) => string>> = {
  panic: (wheel) => `The panic button is holding everything, so ${wheel} waits until you choose.`,
  "after-panic": (wheel) => `Alerts held by the panic button wait for you to choose, so ${wheel} waits too.`,
  held: (wheel) => `Alerts are on hold, so ${wheel} spins when you let them play.`,
  paused: (wheel) => `Alerts are paused, so ${wheel} spins when you resume them.`,
  playing: (wheel) => `${wheel} spins after what is playing now.`,
};
/** Closing waits this long at most for refunds of paid spins that were still waiting. */
const CLOSE_WAIT_MS = 5_000;
/** Points left owed by a crash: Twitch may not be reached yet at start-up, so it is asked this often, this many times. */
const OWED_RETRY = { everyMs: 60_000, times: 5 } as const;
const GONE: WheelChanged = { ok: false, reason: "This wheel has been deleted.", changedElsewhere: true };
/** "Not shown: the X layout doesn't have the wheel" becomes "the X layout doesn't have the wheel". */
const whyUnseen = (notShown: string): string => notShown.replace(/^Not shown: /, "");

export function createWheels(deps: WheelsDeps): Wheels {
  const { settings, clock } = deps;
  const log = deps.logger.child("wheels");
  const random: Random = deps.random ?? Math.random;
  const steady = steadyNow(clock);
  const listeners = new Set<(state: WheelsState) => void>();
  const revs = new Map<string, { json: string; rev: number }>();
  let lastRev = 0;
  const waiting: Turn[] = [];
  let spinning: Turn | null = null;
  let current: WheelOnStream | null = null;
  /** When a viewer's command last spun each wheel (steady clock). */
  const spunFromChat = new Map<string, number>();
  const cleanups: (() => void)[] = [];
  /** Redemptions already said not to have spun, so one is never refunded or listed twice. */
  const unspun = new Set<string>();
  /** Paid spins found at start-up: they were waiting when ShowSteward stopped without closing. */
  let leftOwed: readonly Owed[] = [];
  /** Ends the wait before Twitch is asked again. */
  let stopping = new AbortController();
  /** Refunds under way, which closing waits for. */
  const refunds = new Set<Promise<void>>();
  /** Spins under way or waiting, which closing waits for. */
  const runs = new Set<Promise<unknown>>();
  let closing = false;

  const list = (): readonly Wheel[] => settings.get(wheelsArea).wheels;
  const byId = (id: string): Wheel | undefined => list().find((w) => w.id === id);
  const byRef = (ref: string): Wheel | undefined => {
    const key = ref.trim();
    return byId(key) ?? list().find((w) => w.name.toLowerCase() === key.toLowerCase());
  };

  function state(): WheelsState {
    return {
      wheels: list().map((wheel) => ({ wheel, rev: revs.get(wheel.id)?.rev ?? 0 })),
      spinning: spinning && spinning.wheel !== "giveaway" ? { wheel: spinning.wheel, by: spinning.by } : null,
      // A giveaway's names (spinNames) are no wheel of the streamer's, so S-44 doesn't list them.
      waiting: waiting.filter((t) => t.wheel !== "giveaway").map((t) => ({ wheel: t.wheel, by: t.by })),
    };
  }
  function changed(): void {
    const now = state();
    for (const listener of listeners) listener(now);
  }
  function onWheels(): void {
    const wheels = list();
    for (const wheel of wheels) {
      const json = JSON.stringify(wheel);
      if (revs.get(wheel.id)?.json !== json) revs.set(wheel.id, { json, rev: ++lastRev });
    }
    for (const id of [...revs.keys()]) if (!wheels.some((w) => w.id === id)) revs.delete(id);
    changed();
  }

  /** Why the change was not taken, or null. One taken but not on disk yet is tried again by the settings module. */
  function write(wheels: Wheel[]): WheelChanged | null {
    const before = settings.get(wheelsArea);
    const next: WheelsSettings = { wheels };
    settings.set(wheelsArea, next).catch((err: unknown) => log.warn("could not save the wheels", { error: String(err) }));
    if (settings.get(wheelsArea) !== before) return null;
    const { state: kept } = settings.status(wheelsArea);
    if (kept === "too-new")
      return { ok: false, reason: "Your wheels were saved by a newer ShowSteward, so they can't be changed here. Update ShowSteward to change them." };
    if (kept === "unreadable")
      return { ok: false, reason: "ShowSteward couldn't read your wheels yet, so nothing was changed. It keeps trying: try again in a moment." };
    return { ok: false, reason: "This couldn't be saved, so nothing was changed." };
  }
  const replace = (wheel: Wheel): Wheel[] => list().map((w) => (w.id === wheel.id ? wheel : w));

  /** Why this wheel can't be saved as it is, or null. */
  function problem(wheel: Wheel): string | null {
    const others = list().filter((w) => w.id !== wheel.id);
    if (others.some((w) => w.name.toLowerCase() === wheel.name.toLowerCase())) return `There is already a wheel called "${wheel.name}".`;
    if (!wheel.on || !wheel.command.on) return null;
    const word = wheel.command.word;
    const other = others.find((w) => w.on && w.command.on && w.command.word === word);
    if (other) return `!${word} is already used by the wheel "${other.name}".`;
    const taken = deps.words?.taken([word], { except: { kind: "wheel", id: wheel.id } });
    return taken ? wordTakenMessage(taken) : null;
  }

  // ---------------------------------------------------------------- spinning

  const waitFor = (ms: number, signal: AbortSignal): Promise<boolean> =>
    new Promise((resolve) => {
      if (signal.aborted) return resolve(false);
      const onAbort = (): void => {
        cancel();
        resolve(false);
      };
      const cancel = deps.schedule(() => {
        signal.removeEventListener("abort", onAbort);
        resolve(true);
      }, ms);
      signal.addEventListener("abort", onAbort, { once: true });
    });

  const keepOwed = (next: (waiting: readonly Owed[]) => Owed[]): void => {
    settings
      .set(wheelPaidArea, { waiting: next(settings.get(wheelPaidArea).waiting).slice(-500) })
      .catch((err: unknown) => log.warn("could not note which paid spins wait", { error: String(err) }));
  };
  /** A viewer paid for this spin: written down until it has landed or its points went back. */
  const owe = (wheelName: string, who: Spinner): void => {
    const { paid } = who;
    if (!paid || who.test || who.pretend) return;
    const { rewardId, redemptionId, title, cost } = paid;
    const one: Owed = { channel: deps.streamer()?.id ?? null, wheel: wheelName, rewardId, redemptionId, title: title.slice(0, 200), cost };
    keepOwed((waiting) => [...waiting.filter((o) => o.redemptionId !== redemptionId), one]);
  };
  const settled = (paid: WheelRedemption | undefined): void => {
    if (paid && settings.get(wheelPaidArea).waiting.some((o) => o.redemptionId === paid.redemptionId))
      keepOwed((waiting) => waiting.filter((o) => o.redemptionId !== paid.redemptionId));
  };
  /** Gives back what a crash left owed, once the channel it was paid on is signed in. */
  function giveBackLeft(): void {
    const channel = deps.streamer()?.id;
    if (!channel) return;
    const ours = leftOwed.filter((o) => o.channel === null || o.channel === channel);
    leftOwed = leftOwed.filter((o) => !ours.includes(o));
    for (const paid of ours) {
      const who: Spinner = { via: "reward", person: null, test: false, pretend: false, replyTo: null, paid };
      notSpun(paid.wheel, who, "ShowSteward stopped before it landed.", paid);
    }
  }

  /** Nothing is kept or sent: a test, or part of a rehearsal. The spin's own mark, never whether one runs as it lands. */
  const keepsNothing = (who: Spinner): boolean => who.test || who.pretend;

  /**
   * A spin a viewer paid for with channel points didn't happen (WHEEL4-2): the log and Activity say
   * why, and the points go back where ShowSteward made the reward. `why` is a sentence ("Stopped by
   * the panic button."). Once for each redemption, however many ways it fails. `left`: a crash left it
   * owed, so Twitch is asked a few times, a minute apart, before Activity says it didn't work.
   */
  function notSpun(wheelName: string, who: Spinner, why: string, left: Owed | null = null): void {
    const paid = who.paid;
    if (!paid || unspun.has(paid.redemptionId)) return;
    unspun.add(paid.redemptionId);
    if (unspun.size > 1_000) unspun.delete(unspun.values().next().value as string);
    const name = who.person?.displayName ?? "A viewer";
    const about = who.person ? { person: { id: who.person.id, login: who.person.login, name: who.person.displayName } } : {};
    const first = (why.split(/(?<=\.) /)[0] ?? why).replace(/\.$/, "");
    const line = `'s "${paid.title}" didn't spin ${wheelName}. ${first}.`;
    const test = who.test || who.pretend;
    log.info("a redemption didn't spin the wheel", { wheel: wheelName, redemption: paid.redemptionId, why: first, test });
    // A test or the pretend audience paid nothing.
    const refund = deps.refund && ((redemption: WheelRedemption): Promise<WheelRefund> => deps.refund!(redemption));
    if (test || !refund) {
      deps.note?.({ who: name, text: test ? line : `${line} Refund it on Twitch.`, ok: false, test, ...about });
      settled(paid);
      return;
    }
    /** Null: it stays written down, as ShowSteward is closing (tried at the next start) or its channel isn't signed in any more. */
    const ask = async (tries: number): Promise<WheelRefund | null> => {
      // At start-up a sign-in that has ended still counts for a moment. Another channel would only say it isn't its own.
      if (left?.channel && left.channel !== deps.streamer()?.id) {
        unspun.delete(paid.redemptionId);
        leftOwed = [...leftOwed, left];
        return null;
      }
      const done = await refund(paid).catch((err: unknown): WheelRefund => ({ kind: "failed", reason: err instanceof Error ? err.message : String(err) }));
      if (done.kind !== "failed" || tries <= 1) return done;
      return (await waitFor(OWED_RETRY.everyMs, stopping.signal)) ? ask(tries - 1) : null;
    };
    const going = ask(left ? OWED_RETRY.times : 1)
      .then((done) => {
        if (!done) return;
        settled(paid);
        const points = paid.cost === 1 ? "1 point was" : `${paid.cost.toLocaleString("en-GB")} points were`;
        const after =
          done.kind === "refunded"
            ? ` Their ${points} given back.`
            : done.kind === "not-ours"
              ? " ShowSteward can only give points back for rewards it made, so refund it on Twitch."
              : done.kind === "done-already"
                ? " Twitch had already marked it as done, so the points can't be given back."
                : ` The points weren't given back: ${done.reason}`;
        if (done.kind === "failed")
          log.warn("a redemption that didn't spin the wheel was not refunded", { redemption: paid.redemptionId, reason: done.reason });
        else log.info("a redemption that didn't spin the wheel", { redemption: paid.redemptionId, refund: done.kind });
        deps.note?.({ who: name, text: `${line}${after}`, ok: done.kind === "refunded", test: false, ...about });
      })
      .finally(() => refunds.delete(going));
    refunds.add(going);
  }

  function land(wheel: Wheel, choiceId: string, who: Spinner, shown: boolean, why: string): void {
    const choice = wheel.choices.find((c) => c.id === choiceId);
    if (!choice) return;
    settled(who.paid);
    const quiet = keepsNothing(who);
    if (wheel.say.on && !who.test && who.pretend) {
      const text = wheelWords(wheel.say.text, { user: who.person?.displayName ?? deps.streamer()?.displayName ?? "", result: choice.label, wheel: wheel.name });
      deps.rehearsal.notSent?.(`The wheel's line in chat: "${text.slice(0, 120)}"`);
    }
    if (wheel.say.on && !quiet) {
      const text = wheelWords(wheel.say.text, { user: who.person?.displayName ?? deps.streamer()?.displayName ?? "", result: choice.label, wheel: wheel.name });
      deps.say(wheel, text, who.replyTo, wheel.say.text).catch((err: unknown) => log.warn("the wheel's result was not said in chat", { error: String(err) }));
    }
    if (wheel.takeOff && !quiet) {
      // As it is now: the streamer may have changed it while it spun.
      const now = byId(wheel.id);
      if (now?.choices.some((c) => c.id === choiceId && !c.off)) {
        const why = write(replace({ ...now, choices: now.choices.map((c) => (c.id === choiceId ? { ...c, off: true } : c)) }));
        if (why) log.warn("a choice could not be taken off the wheel", { wheel: wheel.id, reason: why.ok ? "" : why.reason });
      }
    }
    const user = who.person ? { id: who.person.id, login: who.person.login, displayName: who.person.displayName } : who.via === "you" ? deps.streamer() : null;
    const payload: WheelLandedPayload = {
      wheel: { id: wheel.id, name: wheel.name },
      result: choice.label,
      user,
      via: who.via,
      shown,
      why,
      ...(who.mod ? { mod: who.mod } : {}),
    };
    const published = deps.bus.publish(
      { type: WHEEL_LANDED_EVENT, source: "showsteward", payload },
      { test: who.test, ...(who.pretend ? { rehearsal: true } : {}) },
    );
    if (!published.ok) log.warn("the wheel landing could not be published", { error: published.error });
  }

  /** Waits for the turn, picks, shows it and lands. The choice's words, or null when it didn't spin. */
  async function run(turn: Turn, wheel: Wheel, who: Spinner): Promise<string | null> {
    const label = `${wheel.name} · ${who.person?.displayName ?? who.mod?.name ?? (who.via === "rule" ? "a rule" : "you")}`;
    const event: StreamEvent = who.event ?? { id: newId("wh"), type: WHEEL_LANDED_EVENT, timestamp: clock.now().getTime(), source: "showsteward", payload: {} };
    const answer = who.ctx
      ? await takeTurn(deps.requestPlay, who.ctx, { lane: "alerts", label })
      : await deps.requestPlay({
          lane: "alerts",
          rule: { id: `wheel:${wheel.id}`, name: wheel.name, kind: "custom" },
          event,
          runId: turn.key,
          test: who.test,
          // A spin by the pretend audience is left out when the rehearsal ends (D-47).
          ...(who.pretend ? { rehearsal: true } : {}),
          label,
          signal: turn.leave.signal,
          // No rule made it, so Replay has no rule to run again (WHEEL4-3).
          noReplay: SPIN_NO_REPLAY,
        });
    if (!answer.ok) {
      log.info("a spin didn't have its turn", { wheel: wheel.id, reason: answer.reason });
      notSpun(wheel.name, who, closing ? "ShowSteward was closing." : answer.reason);
      return null;
    }
    const { grant } = answer;
    const at = waiting.indexOf(turn);
    if (at !== -1) waiting.splice(at, 1);
    const now = byId(wheel.id);
    if (!now?.on) {
      grant.release(now ? `Not shown: ${now.name} was switched off` : "Not shown: the wheel was deleted");
      notSpun(wheel.name, who, now ? "It was switched off." : "The wheel was deleted.");
      changed();
      return null;
    }
    const picked = pickWheelChoice(now.choices, () => random({ wheel: now }));
    const choice = picked === null ? undefined : now.choices[picked];
    if (!choice) {
      grant.release(`Not shown: every choice on ${now.name} had been taken off`);
      notSpun(now.name, who, "Every choice had been taken off.");
      changed();
      return null;
    }
    /** Why viewers can't see the wheel now, or null: asked when it starts and again when it lands (lesson 92). */
    const unseenNow = (): string | null => deps.cannotShow() ?? (deps.pageOpen() ? null : "Not shown: OBS wasn't showing the overlay");
    const notShown = unseenNow();
    if (notShown) {
      land(now, choice.id, who, false, whyUnseen(notShown));
      grant.release(notShown);
      changed();
      return choice.label;
    }
    const on = now.choices.filter((c) => !c.off);
    spinning = turn;
    current = {
      id: turn.key,
      wheel: now.name,
      choices: on.map((c) => ({ label: c.label, shares: c.shares })),
      landed: on.indexOf(choice),
      // Not right on a line, so viewers can see which it landed on.
      spot: 0.15 + random() * 0.7,
      turns: 4 + Math.floor(random() * 3),
      by: who.person?.displayName ?? null,
      startedAt: clock.now().getTime(),
      test: who.ctx ? showsTestTag(who.ctx) : who.test,
    };
    changed();
    // Closing ends it as well: waited for to its end, it would use up the time that every part has to close in (app/closing.ts).
    const over = AbortSignal.any([grant.signal, stopping.signal]);
    try {
      if (!(await waitFor(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs, over))) {
        notSpun(now.name, who, closing ? "ShowSteward was closing." : "It was stopped before it landed.");
        return null;
      }
      // The scene may have changed to one without the wheel while it spun (WHEEL4-5).
      const gone = unseenNow();
      land(now, choice.id, who, gone === null, gone ? whyUnseen(gone) : "");
      if (gone) {
        grant.release(gone);
        return choice.label;
      }
      await waitFor(WHEEL_TIMES.landedMs, over);
      current = null;
      changed();
      await waitFor(WHEEL_TIMES.outMs, over);
      return choice.label;
    } finally {
      current = null;
      spinning = null;
      grant.release();
      changed();
    }
  }

  /** Why a spin can't be asked for: `message` for whoever pressed Spin, `why` for Activity's line about a redemption. */
  type Refused = { ok: false; message: string; why: string };

  /** Puts a spin in the queue, or says why not. `done` settles when it has landed (or didn't spin). */
  function begin(wheel: Wheel | undefined, who: Spinner): Refused | { ok: true; message: string; done: Promise<string | null> } {
    if (!wheel) return { ok: false, message: "This wheel has been deleted.", why: "The wheel has been deleted." };
    if (!wheel.on) return { ok: false, message: `${wheel.name} is switched off. Switch it on in Wheels first.`, why: "It is switched off." };
    if (wheel.choices.every((c) => c.off))
      return { ok: false, message: `Every choice on ${wheel.name} has been taken off. Reset it in Wheels first.`, why: "Every choice has been taken off." };
    // A paid spin isn't counted in the five a command may fill (WHEEL4-2): it has a cap of its own.
    const paid = who.paid !== undefined;
    const most = paid ? WHEEL_LIMITS.rewardsWaiting : WHEEL_LIMITS.waiting;
    if (waiting.filter((t) => t.wheel === wheel.id && t.paid === paid).length >= most)
      return {
        ok: false,
        message: `${wheel.name} already has ${most} spins waiting. Let one finish first.`,
        why: `It already had ${most} ${paid ? "paid spins" : "spins"} waiting.`,
      };
    const wait = deps.alertsWait() ?? (spinning !== null ? "playing" : null);
    const unseen = deps.cannotShow();
    const turn: Turn = { key: newId("wh"), wheel: wheel.id, by: who.person?.displayName ?? null, paid, leave: new AbortController() };
    waiting.push(turn);
    changed();
    const done = run(turn, wheel, who)
      .catch((err: unknown) => {
        log.warn("a spin failed", { wheel: wheel.id, error: String(err) });
        notSpun(wheel.name, who, "Something went wrong while it spun.");
        return null;
      })
      .finally(() => {
        runs.delete(done);
        const at = waiting.indexOf(turn);
        if (at === -1) return;
        waiting.splice(at, 1);
        changed();
      });
    runs.add(done);
    // Says why it waits, so a hold forgotten an hour ago doesn't pass for "after what is playing" (WHEEL4-4).
    const message =
      wait !== null && wait !== "playing"
        ? WAIT_WORDS[wait](wheel.name)
        : unseen
          ? `${wheel.name} spins, but viewers won't see it: ${whyUnseen(unseen)}.`
          : wait === "playing"
            ? WAIT_WORDS.playing(wheel.name)
            : `${wheel.name} is spinning.`;
    return { ok: true, message, done };
  }

  // ---------------------------------------------------------------- viewers

  async function onCommand(event: StreamEvent, meta: DeliveryMeta): Promise<void> {
    const p = payloadOf(event);
    if (typeof p.command !== "string") return;
    const wheel = list().find((w) => w.on && w.command.on && w.command.word === p.command);
    const person = personOf(event);
    if (!wheel || !person) return;
    if (!(await counterRoleAllows(wheel.command.who, person, deps.followerCheck))) return;
    const streamer = person.roles?.includes("broadcaster") === true;
    const last = spunFromChat.get(wheel.id);
    if (!streamer && !meta.test && last !== undefined && steady() - last < wheel.command.waitSeconds * 1000) {
      log.debug("a spin from chat came within the wait, so it was ignored", { wheel: wheel.id });
      return;
    }
    const pretend = meta.rehearsal === true;
    const who: Spinner = { via: "command", person, test: meta.test, pretend, replyTo: typeof p.messageId === "string" ? p.messageId : null, event };
    const started = begin(byId(wheel.id), who);
    if (started.ok && !meta.test && !pretend) spunFromChat.set(wheel.id, steady());
  }

  function onReward(event: StreamEvent, meta: DeliveryMeta): void {
    const p = payloadOf(event);
    const reward = p.reward as { id?: unknown; title?: unknown; cost?: unknown } | undefined;
    if (typeof reward?.id !== "string") return;
    // Switched off still counts as this wheel's reward: the viewer paid, so they hear why it didn't spin.
    const ours = (w: Wheel): boolean => w.reward.on && w.reward.id === reward.id;
    const wheel = list().find((w) => w.on && ours(w)) ?? list().find(ours);
    if (!wheel) return;
    const paid: WheelRedemption = {
      rewardId: reward.id,
      redemptionId: typeof p.redemptionId === "string" ? p.redemptionId : event.id,
      title: typeof reward.title === "string" && reward.title ? reward.title : wheel.reward.title || "Spin the wheel",
      cost: typeof reward.cost === "number" ? reward.cost : wheel.reward.cost,
    };
    const who: Spinner = { via: "reward", person: personOf(event), test: meta.test, pretend: meta.rehearsal === true, replyTo: null, event, paid };
    owe(wheel.name, who);
    const started = begin(wheel, who);
    if (!started.ok) notSpun(wheel.name, who, started.why);
  }

  // ---------------------------------------------------------------- a giveaway's names (decision 68, O-33)

  /**
   * A giveaway's names on the Wheel: one equal slice each, landing on `landed`, the giveaway's own fair pick (made in
   * the Core before this is asked). It waits its turn in Alerts like any spin. The streamer's wheels and their
   * choices are untouched, no "The wheel lands" event is sent and nothing goes in Activity: the giveaway says who won.
   * `done` settles true once it has landed, false when it didn't spin (cancelled, the wheel not on air), and "closing"
   * when ShowSteward closes before it is over: the giveaway then says who won at the next start.
   */
  function spinNames(spin: { names: readonly string[]; landed: number; title: string; test: boolean; rehearsal?: boolean }): NamesSpin {
    if (closing) return { ok: false, reason: "ShowSteward is closing." };
    const names = spin.names.slice(0, WHEEL_LIMITS.maxChoices).map((n) => n.slice(0, WHEEL_LIMITS.choice));
    if (names.length < 2 || !Number.isInteger(spin.landed) || spin.landed < 0 || spin.landed >= names.length)
      return { ok: false, reason: "The wheel needs 2 to 50 names." };
    const unseen = deps.cannotShow();
    if (unseen) return { ok: false, reason: whyUnseen(unseen) };
    const title = spin.title.slice(0, WHEEL_LIMITS.name);
    const turn: Turn = { key: newId("wh"), wheel: "giveaway", by: null, paid: false, leave: new AbortController() };
    waiting.push(turn);
    changed();
    const go = async (): Promise<boolean> => {
      const answer = await deps.requestPlay({
        lane: "alerts",
        rule: { id: "giveaway-wheel", name: title, kind: "custom" },
        event: { id: newId("wh"), type: WHEEL_LANDED_EVENT, timestamp: clock.now().getTime(), source: "showsteward", payload: {} },
        runId: turn.key,
        test: spin.test,
        label: `${title} · names on the wheel`,
        signal: turn.leave.signal,
        noReplay: SPIN_NO_REPLAY,
        ...(spin.rehearsal ? { rehearsal: true } : {}),
      });
      if (!answer.ok) return false;
      const { grant } = answer;
      const at = waiting.indexOf(turn);
      if (at !== -1) waiting.splice(at, 1);
      try {
        if (deps.cannotShow() !== null || !deps.pageOpen()) return false;
        spinning = turn;
        current = {
          id: turn.key,
          wheel: title,
          choices: names.map((label) => ({ label, shares: 1 })),
          landed: spin.landed,
          // Only where the pointer stops inside the winner's slice and how many turns: the winner is already chosen.
          spot: 0.15 + random() * 0.7,
          turns: 4 + Math.floor(random() * 3),
          by: null,
          startedAt: clock.now().getTime(),
          test: spin.test,
          names: true,
        };
        changed();
        // Closing ends it, as it does a wheel of the streamer's (run).
        const over = AbortSignal.any([grant.signal, stopping.signal]);
        if (!(await waitFor(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs, over))) return false;
        await waitFor(WHEEL_TIMES.landedMs, over);
        current = null;
        changed();
        await waitFor(WHEEL_TIMES.outMs, over);
        return true;
      } finally {
        current = null;
        spinning = null;
        grant.release();
        changed();
      }
    };
    const done: Promise<NamesSpun> = go()
      .catch((err: unknown) => {
        log.warn("a giveaway's names didn't spin", { error: String(err) });
        return false;
      })
      .then((landed) => (closing ? "closing" : landed))
      .finally(() => {
        runs.delete(done);
        const at = waiting.indexOf(turn);
        if (at === -1) return;
        waiting.splice(at, 1);
        changed();
      });
    runs.add(done);
    return { ok: true, done, cancel: () => turn.leave.abort() };
  }

  // ---------------------------------------------------------------- the rule action

  /** Why a step's wheel can't be found: it holds a wheel's id (deleted since), or an older step's name. */
  const missing = (ref: string): string =>
    wheelIdSchema.safeParse(ref).success
      ? "The wheel it spins has been deleted. Choose another wheel."
      : `There is no wheel called "${ref}". Check its name in Wheels.`;

  const action: ActionDefinition<{ wheel: string }> = {
    name: WHEEL_SPIN_ACTION,
    label: "Spin a wheel",
    outsideEffects: false,
    // Waiting for its turn doesn't count.
    timeoutMs: WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs + WHEEL_TIMES.landedMs + WHEEL_TIMES.outMs + 10_000,
    // A rule for "The wheel lands" that spins the same wheel can't start itself again for ever: the engine
    // notes this, and starts the note's window again when the spin gets its turn (wheels.unit.test.ts "rules").
    causes: (params) => ({
      type: WHEEL_LANDED_EVENT,
      matches: (payload) => {
        const wheel = payload.wheel as { id?: unknown; name?: unknown } | undefined;
        const ref = params.wheel.toLowerCase();
        return wheel?.id === params.wheel || (typeof wheel?.name === "string" && wheel.name.toLowerCase() === ref);
      },
    }),
    parse(params) {
      const ref = params.wheel;
      if (typeof ref !== "string" || !ref.trim() || ref.trim().length > WHEEL_LIMITS.name) throw new Error("Choose the wheel to spin.");
      return { wheel: ref.trim() };
    },
    problem(params) {
      const wheel = byRef(params.wheel);
      if (!wheel) return missing(params.wheel);
      return wheel.on ? null : `${wheel.name} is switched off.`;
    },
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const wheel = byRef(params.wheel);
      if (!wheel) throw new Error(missing(params.wheel));
      // Spun for the viewer whose event started the rule, as every other step's {user} is (WHEEL4-6).
      const started = begin(wheel, { via: "rule", person: personOf(ctx.event), test: ctx.test, pretend: ctx.rehearsal === true, replyTo: null, ctx });
      if (!started.ok) throw new Error(started.message);
      const result = await started.done;
      ctx.note(result === null ? `${wheel.name} didn't spin.` : `${wheel.name} landed on ${result}.`);
    },
  };

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    create(name) {
      const wheels = list();
      if (wheels.length >= WHEEL_LIMITS.wheels) return { ok: false, reason: `You can have up to ${WHEEL_LIMITS.wheels} wheels. Delete one first.` };
      const taken = new Set(wheels.map((w) => w.name.toLowerCase()));
      const base = name?.trim().slice(0, WHEEL_LIMITS.name) || "Wheel";
      let named = base;
      for (let n = 2; taken.has(named.toLowerCase()); n++) named = `${base.slice(0, WHEEL_LIMITS.name - 4)} ${n}`;
      const wheel = wheelSchema.parse({
        ...NEW_WHEEL,
        id: newId("wh"),
        name: named,
        on: true,
        choices: NEW_WHEEL.choices.map((label) => ({ id: newId("wc"), label, shares: 1, off: false })),
      });
      return write([...wheels, wheel]) ?? { ok: true, id: wheel.id };
    },

    save(rev, wheel) {
      const before = byId(wheel.id);
      if (!before) return GONE;
      // As the state says it: a window that was open while the Core was away sends what it kept before they are numbered.
      if ((revs.get(wheel.id)?.rev ?? 0) !== rev)
        return { ok: false, reason: "This wheel was changed somewhere else, so here it is as it is now.", changedElsewhere: true };
      const why = problem(wheel);
      if (why) return { ok: false, reason: why };
      const refused = write(replace(wheel));
      if (refused) return refused;
      // Steps that named it by its old name now hold its id, so they still spin it, and a new wheel given the old name isn't spun instead (WHEEL4-7).
      if (before.name !== wheel.name) deps.renamed?.(before.name, wheel);
      return { ok: true, id: wheel.id };
    },

    setOn(id, on) {
      const wheel = byId(id);
      if (!wheel) return GONE;
      if (wheel.on === on) return { ok: true, id };
      const next = { ...wheel, on };
      const why = problem(next);
      if (why) return { ok: false, reason: why };
      return write(replace(next)) ?? { ok: true, id };
    },

    remove(id) {
      // Pressed twice, or deleted in another window.
      if (!byId(id)) return { ok: true, id: null };
      return write(list().filter((w) => w.id !== id)) ?? { ok: true, id };
    },

    restore(wheel, at) {
      const wheels = list();
      // Undo pressed twice.
      if (wheels.some((w) => w.id === wheel.id)) return { ok: true, id: wheel.id };
      if (wheels.length >= WHEEL_LIMITS.wheels) return { ok: false, reason: `You can have up to ${WHEEL_LIMITS.wheels} wheels. Delete one first.` };
      const why = problem(wheel);
      // Its command was given to something else meanwhile: it comes back with the command off.
      const back =
        why && wheel.command.on && !problem({ ...wheel, command: { ...wheel.command, on: false } })
          ? { ...wheel, command: { ...wheel.command, on: false } }
          : wheel;
      if (back === wheel && why) return { ok: false, reason: why };
      return write([...wheels.slice(0, at), back, ...wheels.slice(at)]) ?? { ok: true, id: wheel.id };
    },

    reset(id) {
      const wheel = byId(id);
      if (!wheel) return GONE;
      if (!wheel.choices.some((c) => c.off)) return { ok: true, id };
      return write(replace({ ...wheel, choices: wheel.choices.map((c) => ({ ...c, off: false })) })) ?? { ok: true, id };
    },

    commands() {
      return list()
        .filter((w) => w.on && w.command.on)
        .map((w) => `!${w.command.word}`);
    },

    spin(id, from, mod) {
      const started = begin(byId(id), { via: "you", person: null, test: false, pretend: deps.rehearsal.active(), replyTo: null, ...(mod ? { mod } : {}) });
      if (started.ok) log.info("a wheel was spun", { wheel: id, from });
      return { ok: started.ok, message: started.message };
    },

    tryIt(shares) {
      const landed = pickWheelChoice(
        shares.map((n) => ({ shares: n, off: false })),
        () => random({ tried: shares }),
      );
      return { landed: landed ?? 0, spot: 0.15 + random() * 0.7, turns: 4 + Math.floor(random() * 3) };
    },

    withWheel(playerState) {
      return withLive(playerState, WHEEL_WIDGET, () => ({ spin: current }));
    },

    action,
    spinNames,

    start() {
      if (cleanups.length > 0) return;
      closing = false;
      stopping = new AbortController();
      onWheels();
      leftOwed = settings.get(wheelPaidArea).waiting;
      giveBackLeft();
      cleanups.push(
        ...(deps.watchChannel ? [deps.watchChannel(giveBackLeft)] : []),
        settings.subscribe(wheelsArea, onWheels),
        deps.bus.subscribe((event, meta) => onCommand(event, meta), { types: ["chat.command"] }),
        deps.bus.subscribe((event, meta) => onReward(event, meta), { types: ["twitch.reward.redeemed"] }),
      );
    },

    async stop() {
      for (const off of cleanups.splice(0)) off();
      // Those waiting won't spin: a viewer who paid hears why, and gets the points back where ShowSteward can (WHEEL4-2).
      closing = true;
      stopping.abort();
      for (const turn of [...waiting]) turn.leave.abort();
      let cancel = (): void => undefined;
      const enough = new Promise<void>((resolve) => (cancel = deps.schedule(resolve, CLOSE_WAIT_MS)));
      await Promise.race([Promise.allSettled([...runs]).then(() => Promise.allSettled([...refunds])), enough]);
      cancel();
    },
  };
}
