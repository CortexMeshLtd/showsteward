/**
 * Two moments Twitch sends no event for (decision record 48), worked out and put on the event bus:
 *
 * - "twitch.ad_break.soon": the next ad Twitch has scheduled is so many seconds away. Twitch gives the
 *   time of the next ad (stream-stats reads it every minute while live, and after a snooze); each rule
 *   says how long before it wants to start, and each of those times is sent once for an ad. An ad
 *   heard of late, with the time already past, is sent at once. A rule changed while an ad is coming
 *   waits for the next one when its time has passed, so editing it never sets it off.
 * - "twitch.ad_break.ended": Twitch says when a break starts and how long it is, so it ends that long
 *   after. Another break meanwhile makes it later, and the stream ending ends it.
 *
 * An ad the streamer runs by hand has no warning: it starts at once. A snooze on Twitch's own site is
 * seen at the next read, up to a minute later.
 *
 * A rehearsal's pretend ad break (D-47, marked `rehearsal` on the bus) is timed here too, and its end is
 * marked the same way. It never lengthens a real one, a real one takes its place, and it ends, without a
 * word, the moment the rehearsal does.
 */
import { AD_BREAK_SOON_EVENT, type Rule, type StreamStats } from "@showsteward/protocol";
import type { EventBus, RuleStore } from "../engine/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";

/** A time this close to the last one is the same ad: Twitch moves it a little between reads. A snooze is five minutes. */
export const SAME_AD_MS = 120_000;

export interface AdBreaksDeps {
  bus: Pick<EventBus, "publish" | "subscribe">;
  rules: Pick<RuleStore, "list" | "subscribe">;
  stats: { state(): Pick<StreamStats, "ads">; subscribe(listener: () => void): () => void };
  /** How far this PC's clock is ahead of Twitch's, in milliseconds. */
  clockAhead: () => number;
  /** Rehearsal (D-47): a pretend break ends with it. */
  rehearsal?: { active(): boolean; subscribe(listener: (active: boolean) => void): () => void };
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface AdBreaks {
  start(): void;
  stop(): void;
  /** The break playing now, and when it ends; null when none is (decision record 58: warnings and the ad break scene). */
  playing(): { endsAt: number; /** A rehearsal's (D-47). */ pretend: boolean } | null;
  /** Told when a break starts, grows longer or ends. */
  onChange(listener: () => void): () => void;
}

const SOURCE = "ad-breaks";

/** Every time before an ad that a rule switched on asks for, longest first. */
const timesWanted = (rules: readonly Rule[]): number[] =>
  [...new Set(rules.filter((r) => r.enabled).flatMap((r) => r.triggers.flatMap((t) => (t.event === AD_BREAK_SOON_EVENT && t.before ? [t.before] : []))))].sort(
    (a, b) => b - a,
  );

export function createAdBreaks(deps: AdBreaksDeps): AdBreaks {
  const log = deps.logger.child("ad-breaks");
  const now = (): number => deps.clock.now().getTime();
  const cleanups: (() => void)[] = [];
  let started = false;
  /** The ad being waited for, and the times before it already sent. Kept while Twitch gives none, as it may be the same one again. */
  let ad: { at: number; sent: Set<number> } | null = null;
  const timers: (() => void)[] = [];
  /** `pretend`: a rehearsal's (D-47). */
  let running: { endsAt: number; durationSeconds: number; pretend: boolean; cancel: () => void } | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        log.error("an ad break listener failed", { error: err });
      }
    }
  };

  function send(type: string, payload: Record<string, unknown>, pretend = false): void {
    const result = deps.bus.publish({ type, source: SOURCE, payload }, pretend ? { rehearsal: true } : {});
    if (!result.ok) log.warn("an ad break event was refused", { type, reason: result.error });
  }

  /** Sets a timer for every time still to come. `late`: send the ones that have passed (else they wait for the next ad). */
  function plan(late: boolean): void {
    for (const cancel of timers.splice(0)) cancel();
    const ads = deps.stats.state().ads;
    const at = ads?.nextAdAt ? ads.nextAdAt + deps.clockAhead() : null;
    if (!ads || at === null || at <= now()) return;
    if (ad && Math.abs(at - ad.at) <= SAME_AD_MS) ad.at = at;
    else ad = { at, sent: new Set() };
    const { sent } = ad;
    const durationSeconds = Math.min(600, Math.max(0, Math.round(ads.durationSeconds)));
    const due: number[] = [];
    for (const before of timesWanted(deps.rules.list())) {
      if (sent.has(before)) continue;
      const wait = at - before * 1000 - now();
      if (wait > 0) {
        timers.push(
          deps.schedule(() => {
            if (sent.has(before)) return;
            sent.add(before);
            send(AD_BREAK_SOON_EVENT, { before, durationSeconds, startsAt: at });
          }, wait),
        );
        continue;
      }
      sent.add(before);
      if (late) due.push(before);
    }
    for (const before of due) send(AD_BREAK_SOON_EVENT, { before, durationSeconds, startsAt: at });
  }

  /** `quietly`: no "ended" event (a rehearsal's break, cut short because the rehearsal ended). */
  function end(quietly = false): void {
    if (!running) return;
    const { durationSeconds, pretend, cancel } = running;
    running = null;
    cancel();
    if (!quietly) send("twitch.ad_break.ended", { durationSeconds }, pretend);
    changed();
  }

  function begin(durationSeconds: number, startedAt: number, pretend: boolean): void {
    const endsAt = startedAt + durationSeconds * 1000;
    // A pretend break never touches a real one; a real one takes a pretend one's place.
    if (running && !running.pretend && pretend) return;
    if (running && running.pretend && !pretend) end(true);
    if (running && running.endsAt >= endsAt) return;
    running?.cancel();
    running = { endsAt, durationSeconds, pretend, cancel: deps.schedule(() => end(), Math.max(0, endsAt - now())) };
    changed();
  }

  return {
    start() {
      if (started) return;
      started = true;
      cleanups.push(
        deps.stats.subscribe(() => plan(true)),
        deps.rules.subscribe(() => plan(false)),
        deps.bus.subscribe(
          (event, meta) => {
            if (meta.test) return;
            const pretend = meta.rehearsal === true;
            if (event.type === "stream.ended") return pretend ? undefined : end();
            // Late, after its rehearsal ended.
            if (pretend && deps.rehearsal?.active() !== true) return;
            const { durationSeconds } = event.payload as { durationSeconds: number };
            // Twitch's time for it, by this PC's clock. A rehearsal's goes by this PC's alone.
            begin(durationSeconds, pretend ? Math.min(event.timestamp, now()) : Math.min(event.timestamp + deps.clockAhead(), now()), pretend);
          },
          { types: ["twitch.ad_break.started", "stream.ended"] },
        ),
        ...(deps.rehearsal
          ? [
              deps.rehearsal.subscribe((on) => {
                if (!on && running?.pretend) end(true);
              }),
            ]
          : []),
      );
      plan(true);
    },

    stop() {
      for (const cleanup of cleanups.splice(0)) cleanup();
      for (const cancel of timers.splice(0)) cancel();
      const was = running !== null;
      running?.cancel();
      running = null;
      ad = null;
      started = false;
      if (was) changed();
    },

    playing: () => (running ? { endsAt: running.endsAt, pretend: running.pretend } : null),

    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
