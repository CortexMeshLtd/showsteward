/**
 * The streamer's own reminders, ticked by hand (D-41). The ticks are for one stream: they clear once it has been
 * over for as long as a dropped one can still come back (stream-status/last-stream.ts), never in the middle of it.
 */
import { STREAM_TOP_LIMITS, type PreshowTicked } from "@showsteward/protocol";
import type { LeftOut } from "./looks.js";
import type { Clock, Schedule } from "../ports/index.js";
import { unsavedWords, useThenSay, type Settings } from "../settings/index.js";
import type { StreamStatus } from "../stream-status/index.js";
import { preshowArea, preshowTickedArea } from "./area.js";

export interface RemindersDeps {
  settings: Pick<Settings, "get" | "set">;
  stream: Pick<StreamStatus, "state" | "last" | "subscribe">;
  clock: Clock;
  schedule: Schedule;
  onChange: () => void;
  /** The stream they were for is over, or another one has begun since. */
  onStreamOver: () => void;
}

export interface Reminders {
  start(): () => void;
  ticked(): string[];
  /** Null once saved, else why not. */
  tick(id: string, on: boolean): Promise<string | null>;
  /** Kept in the same file, but not for one stream only. */
  readonly leftOut: LeftOut & { add(scenes: PreshowTicked["leftOut"]): void };
}

export function createReminders(deps: RemindersDeps): Reminders {
  const { settings, stream } = deps;
  let cancelTimer: (() => void) | null = null;
  let saving: Promise<void> = Promise.resolve();

  const kept = (): PreshowTicked => settings.get(preshowTickedArea);
  const has = (id: string): boolean => settings.get(preshowArea).reminders.some((r) => r.id === id);

  /** One after another, each made to what is kept by then, so two quick ticks both count. */
  function change(to: (now: PreshowTicked) => PreshowTicked): Promise<void> {
    const next = saving.then(async () => {
      const now = kept();
      const then = to(now);
      if (JSON.stringify(then) === JSON.stringify(now)) return;
      await useThenSay(settings.set(preshowTickedArea, then), deps.onChange);
    });
    saving = next.catch(() => undefined);
    return next;
  }

  function begin(name: string | null): void {
    // A tick that can't be cleared on disk is tried again with the next change of the stream.
    void change((now) => ({ ...now, ticked: [], stream: name })).catch(() => undefined);
    deps.onStreamOver();
  }

  function follow(): void {
    cancelTimer?.();
    cancelTimer = null;
    const { state } = stream.state();
    const last = stream.last();
    if (state === "unknown" || !last) return;
    const name = `${last.channel}:${last.since}`;
    const { stream: ticksFor } = kept();
    if (state === "live") {
      if (ticksFor === name) return;
      // Ticked before it started: they are for this one. Ticked for one whose end was missed: they are over.
      if (ticksFor === null) void change((now) => ({ ...now, stream: name })).catch(() => undefined);
      else begin(name);
      return;
    }
    if (ticksFor === null) return;
    const left = (last.endedAt ?? last.seenAt) + STREAM_TOP_LIMITS.sameStreamMs - deps.clock.now().getTime();
    if (left < 0) begin(null);
    else
      cancelTimer = deps.schedule(() => {
        cancelTimer = null;
        follow();
      }, left + 1);
  }

  const changeLeftOut = (to: (now: PreshowTicked["leftOut"]) => PreshowTicked["leftOut"]): void =>
    void change((now) => ({ ...now, leftOut: to(now.leftOut).slice(-200) })).catch(() => undefined);

  return {
    leftOut: {
      has: (what, scene) => kept().leftOut.some((l) => l.what === what && l.scene === scene),
      backIn(what, scenes) {
        const back = (l: PreshowTicked["leftOut"][number]): boolean => l.what === what && scenes.includes(l.scene);
        if (kept().leftOut.some(back)) changeLeftOut((now) => now.filter((l) => !back(l)));
      },
      add: (scenes) => changeLeftOut((now) => [...now, ...scenes.filter((s) => !now.some((l) => l.what === s.what && l.scene === s.scene))]),
    },
    start() {
      const off = stream.subscribe(follow);
      follow();
      return () => {
        off();
        cancelTimer?.();
      };
    },
    ticked: () => kept().ticked.filter(has),
    async tick(id, on) {
      if (!has(id)) return "That reminder has been removed.";
      try {
        await change((now) => ({ ...now, ticked: [...now.ticked.filter((t) => t !== id && has(t)), ...(on ? [id] : [])] }));
        return null;
      } catch (err) {
        return unsavedWords(err) ?? "That couldn't be saved. Try again.";
      }
    },
  };
}
