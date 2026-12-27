/**
 * Rehearsal (D-47; decision records 29 and 58): runs one. The switch every part asks is rehearsal.ts.
 *
 * - Starting: refused while live, and while a show runs or starts. That it runs is written down before the
 *   switch goes on, then the show starts, as from Start show.
 * - The pretend audience acts by itself, as busy as asked, and the buttons make things happen at once. Its
 *   events go on the bus marked `rehearsal`, so they play and run as real ones do. What is pretend is that
 *   mark, carried by everything it sets going (engine runs, chat replies, plays in the queues), not whether
 *   a rehearsal runs when each step comes. What it changes is shown and never saved (pretend-copy.ts), so
 *   nothing needs putting back, and what real people do meanwhile stays.
 * - Ending: when the streamer ends it, when the show it started ends, at once when the stream goes live,
 *   and when ShowSteward closes. A show started by hand meanwhile is pretend too, and ends with it, whether the
 *   rehearsal began with a show or without one; only a show from before the rehearsal is left alone. In that same turn the audience stops, the show stops, every run the
 *   rehearsal set going is cancelled with its waiting plays (`stopPretend`), and the switch goes off: so a
 *   stream that went live is judged with the switch off. A play it set going that still waited (held, or kept
 *   for the next stream, too) never plays afterwards, and Activity says how many were left from it.
 * - Found at start-up, a rehearsal was running when ShowSteward closed: it is ended, and the show that ran in
 *   it too, if the running order carried that same run on. It never carries on.
 */
import {
  PRETEND_TWITCH_BADGES,
  REHEARSAL_LIMITS,
  type RehearsalBusy,
  type RehearsalLine,
  type RehearsalMake,
  type RehearsalNotSent,
  type RehearsalStartBusy,
  type RehearsalState,
  type RehearsalSummary,
  type Show,
  type ShowsState,
} from "@showsteward/protocol";
import type { EventBus } from "../engine/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Scheduler } from "../scheduler/index.js";
import type { Settings } from "../settings/index.js";
import { leavesOf, type Shows } from "../shows/index.js";
import { PRETEND_LINES, PRETEND_PEOPLE, type PretendPerson } from "./audience.js";
import { rehearsalNowArea, type RehearsalKeeper, type RehearsalKept } from "./put-back.js";
import type { RehearsalSwitch } from "./rehearsal.js";

export type RehearsalPress = { ok: true } | { ok: false; reason: string };

/** How often, on average, the pretend audience does each thing by itself, in milliseconds; null: never. */
interface Rates {
  chat: number | null;
  follow: number | null;
  sub: number | null;
  gift: number | null;
  donation: number | null;
  /** The one raid comes between these, from the start. */
  raid: readonly [number, number] | null;
}
const MINUTE = 60_000;
export const REHEARSAL_RATES: Readonly<Record<RehearsalBusy, Rates>> = {
  quiet: { chat: 45_000, follow: 5 * MINUTE, sub: null, gift: null, donation: null, raid: null },
  normal: { chat: 15_000, follow: 2 * MINUTE, sub: 8 * MINUTE, gift: null, donation: null, raid: [4 * MINUTE, 10 * MINUTE] },
  busy: { chat: 3_000, follow: 40_000, sub: 2 * MINUTE, gift: 7 * MINUTE, donation: 5 * MINUTE, raid: [2 * MINUTE, 5 * MINUTE] },
  stop: { chat: null, follow: null, sub: null, gift: null, donation: null, raid: null },
};
/** "Busy chat": this many lines, this far apart. */
const BURST = { lines: 24, everyMs: 450 } as const;
const AD_SECONDS = 60;
/** A part this much longer than planned says so in the summary. */
const OVER_MS = MINUTE;
/** Problems listed in the summary, at most. */
const MOST_PROBLEMS = 5;

const LIVE = "Your stream is live, so you can't rehearse now.";
const NOT_ON = "No rehearsal is running.";
/** What this ShowSteward writes down to put back: nothing, as it saves nothing a rehearsal changes. An older one's record may hold some. */
const NOTHING_KEPT: RehearsalKept = { areas: {}, counters: [], goals: [] };

export interface RehearsalRunDeps {
  rehearsal: RehearsalSwitch;
  bus: Pick<EventBus, "publish">;
  settings: Pick<Settings, "get" | "set" | "setAndForget">;
  keeper: RehearsalKeeper;
  shows: Pick<Shows, "state" | "subscribe" | "startShow" | "endForRehearsal">;
  /** The stream is live, on Twitch or in OBS. */
  live: () => boolean;
  /** Told whenever whether the stream is live may have changed. */
  onLive: (listener: () => void) => () => void;
  alerts: Pick<Scheduler, "onOutcome">;
  /**
   * Stops what the rehearsal set going: cancels the runs its events and presses started, and with them
   * their plays waiting in the queues (Engine.endRehearsal). Called as it ends, before the switch goes off.
   * Returns how many plays it set going were still waiting, and so left out (Scheduler.endRehearsal).
   */
  stopPretend: () => number;
  /** Commands the pretend audience may use, as typed: "!discord". */
  commands: () => readonly string[];
  /** The streamer's currency, for a pretend donation. */
  currency: () => string;
  /**
   * The private warning "Mic silent" (decision record 58, warnings): told to pretend. Null when it is up; else why not
   * (switched off on the Warnings page). Absent until that part is joined.
   */
  pretendWarning?: (kind: "mic-silent") => string | null;
  /** A line in Activity. */
  note: (text: string) => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** From 0 (inclusive) to 1 (exclusive). */
  random?: () => number;
}

export interface RehearsalRun {
  /** Puts back one left from before, and follows the show, the stream and the alerts. Returns what ends it all, for closing. */
  start(): () => Promise<void>;
  state(): RehearsalState;
  subscribe(listener: (state: RehearsalState) => void): () => void;
  begin(params: { show: string | null; busy: RehearsalStartBusy }): Promise<RehearsalPress>;
  end(): Promise<RehearsalPress>;
  setBusy(busy: RehearsalBusy): RehearsalPress;
  make(what: RehearsalMake): RehearsalPress;
  /** The summary was read. */
  done(): RehearsalPress;
}

interface Running {
  show: string | null;
  busy: RehearsalBusy;
  startedAt: number;
  /** The show's parts as it went into them. */
  parts: { part: string; at: number }[];
  problems: Map<string, { title: string; why: string }>;
  alerts: number;
  /** The show has been seen running. */
  ran: boolean;
  raided: boolean;
  followed: Set<string>;
  /** Plays it set going that were still waiting as it ended, left out (stopPretend). */
  leftWaiting: number;
}

type Ending = "done" | "live" | "closing" | "no-show";

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Whether the show changes scenes anywhere. */
const changesScenes = (show: Show): boolean =>
  show.parts.some((p) => p.things.some((t) => leavesOf(t.action).some((l) => l.node.action === "obs.switch-scene")));

export function createRehearsalRun(deps: RehearsalRunDeps): RehearsalRun {
  const log = deps.logger.child("rehearsal");
  const schedule = deps.schedule ?? systemSchedule;
  const random = deps.random ?? Math.random;
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: RehearsalState) => void>();

  let running: Running | null = null;
  let summary: RehearsalSummary | null = null;
  let notSent: RehearsalNotSent[] = [];
  let notSentCount = 0;
  /** Timers of the audience acting by itself, and of a burst or an ad break under way. */
  let timers: (() => void)[] = [];
  let beginning: Promise<RehearsalPress> | null = null;
  let ending: Promise<void> | null = null;
  /**
   * A show left by a rehearsal that was running when ShowSteward closed: ended once it is picked up. Only the
   * run the running order carries on from before (it started between the rehearsal and this opening), never
   * one the streamer starts now. `show`: the one it began with; null for whichever was started during it.
   */
  let stray: { show: string | null; since: number; openedAt: number } | null = null;
  let forgetStray: () => void = () => undefined;
  let serial = 0;
  let lastSaid = "";

  // ---------------------------------------------------------------- the state

  function state(): RehearsalState {
    return {
      on: running !== null,
      show: running?.show ?? null,
      busy: running?.busy ?? "normal",
      startedAt: running?.startedAt ?? null,
      notSent: notSent.slice(-REHEARSAL_LIMITS.notSent),
      notSentCount,
      summary,
    };
  }

  function changed(): void {
    const next = state();
    const key = JSON.stringify(next);
    if (key === lastSaid) return;
    lastSaid = key;
    for (const listener of [...listeners]) {
      try {
        listener(next);
      } catch (err) {
        log.warn("a rehearsal listener failed", { error: String(err) });
      }
    }
  }

  // ---------------------------------------------------------------- the pretend audience

  const person = (): PretendPerson => PRETEND_PEOPLE[Math.floor(random() * PRETEND_PEOPLE.length)]!;
  const viewer = (p: PretendPerson) => ({ id: p.id, login: p.login, displayName: p.name });
  const chatter = (p: PretendPerson) => ({ ...viewer(p), roles: p.sub ? ["subscriber" as const] : [], isFollower: true });

  function publish(type: string, payload: unknown): void {
    if (!running) return;
    const result = deps.bus.publish({ type, source: "rehearsal", payload }, { rehearsal: true });
    if (!result.ok) log.warn("the pretend audience's event was refused", { type, reason: result.error });
  }

  function chat(text?: string): void {
    const p = person();
    const commands = deps.commands();
    const said =
      text ??
      (commands.length > 0 && random() < 0.15
        ? commands[Math.floor(random() * commands.length)]!
        : PRETEND_LINES[Math.floor(random() * PRETEND_LINES.length)]!);
    publish("chat.message", {
      messageId: `rehearsal-chat-${++serial}`,
      user: chatter(p),
      text: said,
      fromShowSteward: false,
      display: {
        color: p.color,
        isAction: false,
        fragments: [{ type: "text", text: said }],
        reply: null,
        // A pretend subscriber wears Twitch's sub badge, so the chat panel and the overlay draw its picture as for a real one.
        ...(p.sub ? { badges: [{ setId: PRETEND_TWITCH_BADGES.subscriber.setId, id: PRETEND_TWITCH_BADGES.subscriber.version }] } : {}),
      },
    });
  }

  function follow(): void {
    if (!running) return;
    const fresh = PRETEND_PEOPLE.filter((p) => !running!.followed.has(p.id));
    const p = fresh.length > 0 ? fresh[Math.floor(random() * fresh.length)]! : person();
    running.followed.add(p.id);
    publish("twitch.follow", { user: viewer(p) });
  }

  const sub = (): void => publish("twitch.sub", { user: viewer(person()), tier: 1, isGift: false });
  const gift = (): void => publish("twitch.gift.batch", { user: viewer(person()), tier: 1, count: 5, cumulativeTotal: 5 });
  const donation = (): void =>
    publish("donation.received", {
      provider: "kofi",
      donorName: person().name,
      amount: { value: [3, 5, 10][Math.floor(random() * 3)]!, currency: deps.currency() },
      message: "Good luck tonight!",
    });
  function raid(): void {
    if (running) running.raided = true;
    publish("twitch.raid", { user: viewer(person()), viewers: 5 + Math.floor(random() * 36) });
  }

  /** A wait of about `mean`, never the same twice. */
  const about = (mean: number): number => Math.round(Math.min(mean * 3, Math.max(mean / 4, -Math.log(1 - random()) * mean)));

  function every(mean: number | null, act: () => void): void {
    if (mean === null) return;
    const next = (): void => {
      const cancel = schedule(() => {
        timers = timers.filter((t) => t !== cancel);
        if (!running) return;
        act();
        next();
      }, about(mean));
      timers.push(cancel);
    };
    next();
  }

  function later(ms: number, act: () => void): void {
    const cancel = schedule(() => {
      timers = timers.filter((t) => t !== cancel);
      if (running) act();
    }, ms);
    timers.push(cancel);
  }

  /** The audience's own doings, for its level. What a button set going (a burst, an ad break) is not stopped. */
  let own: (() => void)[] = [];
  function arm(): void {
    for (const cancel of own.splice(0)) cancel();
    if (!running) return;
    const before = new Set(timers);
    const rates = REHEARSAL_RATES[running.busy];
    every(rates.chat, () => chat());
    every(rates.follow, follow);
    every(rates.sub, sub);
    every(rates.gift, gift);
    every(rates.donation, donation);
    if (rates.raid && !running.raided) {
      const [from, to] = rates.raid;
      const at = running.startedAt + from + random() * (to - from);
      later(Math.max(30_000, at - now()), () => {
        if (running && !running.raided && REHEARSAL_RATES[running.busy].raid) raid();
      });
    }
    own = timers.filter((t) => !before.has(t));
  }

  function stopAudience(): void {
    for (const cancel of timers.splice(0)) cancel();
    own = [];
  }

  // ---------------------------------------------------------------- following the show, the stream and the alerts

  function onShows(s: ShowsState): void {
    const left = s.running;
    if (stray !== null && left && (stray.show === null || left.show === stray.show) && left.startedAt >= stray.since && left.startedAt < stray.openedAt) {
      stray = null;
      deps.shows.endForRehearsal();
      return;
    }
    if (!running || running.show === null || ending) return;
    const on = s.running && s.running.show === running.show ? s.running : null;
    if (on) {
      running.ran = true;
      if (running.parts.at(-1)?.part !== on.part) running.parts.push({ part: on.part, at: on.partStartedAt });
      for (const p of on.problems) running.problems.set(p.thing, { title: p.title, why: p.why });
      return;
    }
    if (s.starting || s.asking) return;
    // The show ended by itself, or never started (its question was answered "Don't start").
    void endWith(running.ran ? "done" : "no-show");
  }

  /** Told before the stream's start goes round the bus (stream-status.ts): the switch is off before it does. */
  function onLive(): void {
    if (running && !ending && deps.live()) void endWith("live");
  }

  // ---------------------------------------------------------------- starting and ending

  async function begin(show: string | null, busy: RehearsalStartBusy): Promise<RehearsalPress> {
    if (deps.live()) return { ok: false, reason: LIVE };
    // With a show or without: a real show running would be taken for the rehearsal's.
    const s = deps.shows.state();
    if (s.running) return { ok: false, reason: "A show is running. End it before you rehearse." };
    if (s.starting || s.asking) return { ok: false, reason: "The show is starting already." };
    if (show !== null) {
      if (s.picked !== show) return { ok: false, reason: "Another show has been picked since. Try again." };
      const picked = s.shows.find((e) => e.show.id === show)?.show;
      if (!picked) return { ok: false, reason: "That show has been deleted." };
      if (picked.parts.length === 0) return { ok: false, reason: `"${picked.name}" has no parts yet. Add one in the Studio, on Running order.` };
    }
    const startedAt = now();
    try {
      // Written before the first change, so that a crash still ends it, and its show, at the next start.
      await deps.settings.set(rehearsalNowArea, { running: { startedAt, show, kept: NOTHING_KEPT } });
    } catch (err) {
      log.warn("a rehearsal did not start: what to put back was not saved", { error: String(err) });
      return { ok: false, reason: "The rehearsal didn't start, as ShowSteward couldn't note how your counts are now. Try again." };
    }
    // Asked again after the wait (lesson 18): a show started meanwhile is a real one.
    const meanwhile = deps.shows.state();
    const started = meanwhile.running !== null || meanwhile.starting || meanwhile.asking !== null;
    if (deps.live() || started) {
      await forget();
      return { ok: false, reason: deps.live() ? LIVE : "A show has just been started. End it before you rehearse." };
    }
    running = { show, busy, startedAt, parts: [], problems: new Map(), alerts: 0, ran: false, raided: false, followed: new Set(), leftWaiting: 0 };
    summary = null;
    notSent = [];
    notSentCount = 0;
    deps.rehearsal.set(true);
    deps.note("A rehearsal started. Nothing goes to Twitch until it ends.");
    log.info("a rehearsal started", { show, busy });
    arm();
    changed();
    if (show !== null) {
      const pressed = deps.shows.startShow("dashboard");
      if (!pressed.ok) {
        await endWith("no-show");
        return { ok: false, reason: pressed.reason };
      }
    }
    return { ok: true };
  }

  async function forget(): Promise<void> {
    try {
      await deps.settings.setAndForget(rehearsalNowArea, { running: null });
    } catch (err) {
      log.warn("the rehearsal's notes were not cleared", { error: String(err) });
    }
  }

  /**
   * Ends it once: a second call, also one made while the show is being stopped, waits for the first. What is
   * pretend stops in this same turn, before the switch goes off (stopNow); the rest follows.
   */
  function endWith(why: Ending): Promise<void> {
    if (!running) return Promise.resolve();
    if (!ending) {
      const was = running;
      const endedAt = now();
      ending = Promise.resolve()
        .then(() => settle(was, why, endedAt))
        .catch((err: unknown) => log.error("a rehearsal did not end cleanly", { error: String(err) }))
        .finally(() => {
          ending = null;
        });
      try {
        stopNow(was);
      } catch (err) {
        log.error("a rehearsal did not stop cleanly", { error: String(err) });
        deps.rehearsal.set(false);
      }
    }
    return ending;
  }

  /** The audience, the show and every run the rehearsal set going stop, then the switch goes off. */
  function stopNow(was: Running): void {
    stopAudience();
    // Every show started since is the rehearsal's, also one started by hand (it carries the pretend mark, so it can't go
    // on as a real one). One that ran before it is real, and stays.
    const show = deps.shows.state().running;
    if (was.show !== null || !show || show.startedAt >= was.startedAt) deps.shows.endForRehearsal();
    was.leftWaiting = deps.stopPretend();
    deps.rehearsal.set(false);
  }

  async function settle(was: Running, why: Ending, endedAt: number): Promise<void> {
    await forget();
    running = null;
    summary = why === "closing" || why === "no-show" ? null : summarise(was, endedAt, why);
    // Said in the same line, so Activity tells why they never played (D-47).
    const left =
      was.leftWaiting > 0
        ? ` ${was.leftWaiting === 1 ? "1 alert" : `${was.leftWaiting} alerts`} still waiting from it ${was.leftWaiting === 1 ? "was" : "were"} left from the rehearsal and won't play.`
        : "";
    if (why === "live") deps.note(`Your stream went live, so the rehearsal ended.${left}`);
    else deps.note(`The rehearsal ended. What it changed has gone.${left}`);
    log.info("a rehearsal ended", { why });
    changed();
  }

  function summarise(was: Running, endedAt: number, why: Ending): RehearsalSummary {
    const lines: RehearsalLine[] = [];
    lines.push(
      was.alerts > 0
        ? { tone: "ok", title: `${plural(was.alerts, "alert")} played`, detail: null, part: null }
        : { tone: "no", title: "No alerts played", detail: "Check that your alerts are on, and that the overlay is in OBS.", part: null },
    );
    const show = was.show === null ? undefined : deps.shows.state().shows.find((e) => e.show.id === was.show)?.show;
    if (show && was.ran) {
      const problems = [...was.problems.values()];
      for (const p of problems.slice(0, MOST_PROBLEMS)) lines.push({ tone: "no", title: p.title, detail: p.why || null, part: null });
      const reached = new Set(was.parts.map((p) => p.part));
      const missed = show.parts.filter((p) => !reached.has(p.id));
      if (problems.length === 0 && missed.length === 0)
        lines.push({ tone: "ok", title: changesScenes(show) ? "Every scene changed" : "Everything in the running order worked", detail: null, part: null });
      else if (problems.length === 0)
        lines.push({
          tone: "ok",
          title: `${show.parts.length - missed.length} of ${plural(show.parts.length, "part")} tried, with no problems`,
          detail: `Not tried: ${missed.map((p) => p.name).join(", ")}`.slice(0, 300),
          part: null,
        });
      else if (missed.length > 0)
        lines.push({
          tone: "no",
          title: `${plural(missed.length, "part")} not tried`,
          detail: missed
            .map((p) => p.name)
            .join(", ")
            .slice(0, 300),
          part: null,
        });
      const spent = new Map<string, number>();
      was.parts.forEach((entry, i) => spent.set(entry.part, (spent.get(entry.part) ?? 0) + ((was.parts[i + 1]?.at ?? endedAt) - entry.at)));
      for (const part of show.parts) {
        const ms = spent.get(part.id);
        if (ms === undefined || part.minutes === null || ms - part.minutes * MINUTE < OVER_MS) continue;
        const over = Math.round((ms - part.minutes * MINUTE) / MINUTE);
        lines.push({
          tone: "no",
          title: `${part.name} ran ${plural(over, "minute")} over`,
          detail: `You planned ${plural(part.minutes, "minute")}`,
          part: { show: show.id, part: part.id },
        });
      }
    }
    if (notSentCount > 0)
      lines.push({ tone: "ok", title: `${plural(notSentCount, "thing")} only listed, not sent`, detail: "They are in Activity.", part: null });
    return {
      minutes: Math.floor((endedAt - was.startedAt) / MINUTE),
      parts: show && was.ran ? new Set(was.parts.map((p) => p.part)).size : null,
      ended: why === "live" ? "live" : "done",
      lines: lines.slice(0, REHEARSAL_LIMITS.lines),
      // Nothing it changed was saved, so there is nothing to put back that could fail.
      putBack: null,
    };
  }

  /**
   * Found at start-up: it was running when ShowSteward closed. Its show is ended once it is picked up. What an
   * older ShowSteward took down is put back; this one saves nothing a rehearsal changes.
   */
  async function leftOver(): Promise<void> {
    const left = deps.settings.get(rehearsalNowArea).running;
    if (!left) return;
    log.info("a rehearsal was still running when ShowSteward closed; ending it");
    stray = { show: left.show, since: left.startedAt, openedAt: now() };
    onShows(deps.shows.state());
    // The show is picked up within this, or not at all.
    forgetStray = schedule(() => (stray = null), 5 * MINUTE);
    const putBack = await deps.keeper.putBack(left.kept);
    await forget();
    deps.note(
      putBack === null
        ? "A rehearsal was still on when ShowSteward closed. It has ended, and what the pretend audience did has gone."
        : `A rehearsal was still on when ShowSteward closed. It has ended. ${putBack}`,
    );
  }

  // ---------------------------------------------------------------- the presses

  return {
    start() {
      const stops = [
        deps.shows.subscribe(onShows),
        deps.onLive(onLive),
        deps.alerts.onOutcome((o) => {
          if (running && o.lane === "alerts" && o.outcome === "played" && !o.test) running.alerts++;
        }),
        deps.rehearsal.onNotSent((what) => {
          if (!running) return;
          notSentCount++;
          notSent = [...notSent, { at: now(), what: what.slice(0, 300) }].slice(-REHEARSAL_LIMITS.notSent);
          deps.note(`Not sent while rehearsing: ${what}`);
          changed();
        }),
      ];
      void leftOver().catch((err: unknown) => log.error("a rehearsal left from before was not put back", { error: String(err) }));
      return async () => {
        for (const stop of stops) stop();
        forgetStray();
        await endWith("closing");
        stopAudience();
      };
    },

    state,

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    begin({ show, busy }) {
      if (running) return Promise.resolve({ ok: true });
      if (ending) return Promise.resolve({ ok: false, reason: "The last rehearsal is still ending. Try again in a moment." });
      beginning ??= begin(show, busy).finally(() => {
        beginning = null;
      });
      return beginning;
    },

    async end() {
      if (beginning) await beginning;
      if (!running) return { ok: true };
      await endWith("done");
      return { ok: true };
    },

    setBusy(busy) {
      if (!running) return { ok: false, reason: NOT_ON };
      if (running.busy !== busy) {
        running.busy = busy;
        arm();
        changed();
      }
      return { ok: true };
    },

    make(what) {
      if (!running || ending) return { ok: false, reason: NOT_ON };
      switch (what) {
        case "follow":
          follow();
          break;
        case "sub":
          sub();
          break;
        case "gift":
          gift();
          break;
        case "donation":
          donation();
          break;
        case "raid":
          raid();
          break;
        case "busy-chat":
          for (let i = 0; i < BURST.lines; i++) later(i * BURST.everyMs, () => chat());
          break;
        case "mic-silent": {
          if (!deps.pretendWarning) return { ok: false, reason: "The microphone warning isn't in this copy of ShowSteward yet." };
          const why = deps.pretendWarning("mic-silent");
          if (why !== null) return { ok: false, reason: why };
          break;
        }
        case "ad-break":
          // The ad breaks module times it and ends it, marked as the rehearsal's (ad-breaks.ts).
          publish("twitch.ad_break.started", { durationSeconds: AD_SECONDS, automatic: false });
          break;
      }
      return { ok: true };
    },

    done() {
      if (summary !== null) {
        summary = null;
        changed();
      }
      return { ok: true };
    },
  };
}
