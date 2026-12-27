/**
 * "Your headphones" for programs (decision 81). For a game, an app, the rest and the music's programs that volume is Windows' own
 * slider: the engine moves it when `ears01` differs from the one it was sent before, and says in its status where it is. So the
 * value has two writers, the mixer and Windows' volume mixer, and this decides which of them a difference came from.
 *
 * - A program the mixer hasn't had before (just picked, or the mixer's first time on): Windows' value is taken as it is.
 * - One it has had: its slider was put back when the mixer last went off, so it is moved to what the streamer had set again.
 * - After that, a slider that isn't where it was put, a while after it was put there, was moved in Windows by the streamer: that is
 *   the new value. Its own echo never is (lesson 207).
 *
 * The engine only moves a slider for a value other than the last, so "move it there again" is the same value a thousandth off.
 */
import type { MixerChannel } from "@showsteward/protocol";
import type { Clock } from "../ports/index.js";

/** How long after a slider was sent Windows may still say where it was before. */
export const EARS_SETTLE_MS = 500;
const SAME = 0.01;
const NUDGE = 0.002;
/** Everything else on this PC has no programs by name. */
const REST = "*rest";

export interface EarsDeps {
  clock: Clock;
  /** Programs whose slider the mixer has had before, kept over a restart. */
  known: { get(): readonly string[]; add(programs: readonly string[]): void };
  /** Saves and sends what the streamer set in Windows, 0 to 1. */
  adopt: (channel: MixerChannel, ears01: number) => void;
  /** What is sent has changed. */
  resend: () => void;
  /** Look again after this long. */
  later: (ms: number) => void;
}

/** What the engine says of one channel. */
export interface EarsSeen {
  open: readonly string[];
  ears01: number | null;
}

export interface Ears {
  /** What to send for this channel: `own01` is what the streamer has set. */
  sent(channel: MixerChannel, own01: number): number;
  /** The engine's status. Call it again when `later` asks. */
  heard(channels: readonly MixerChannel[], seen: Readonly<Record<string, EarsSeen>>, own01: (channel: MixerChannel) => number): void;
  /** Another engine: nothing has been put anywhere yet. */
  reset(): void;
}

export const isProgram = ({ kind }: Pick<MixerChannel, "kind">): boolean => kind === "game" || kind === "app" || kind === "rest" || kind === "music";

export function createEars(deps: EarsDeps): Ears {
  const now = (): number => deps.clock.now().getTime();
  /** By channel: the last value sent, and when it changed. */
  let last = new Map<string, { value: number; at: number }>();
  /** By channel, how far off its value is sent (0 or NUDGE), to have it moved again. */
  let nudges = new Map<string, number>();
  /** Programs taken over from this engine's first word on them. */
  let settled = new Set<string>();

  const key = (channel: MixerChannel, exe: string): string => `${channel.id}:${exe}`;
  const nudged = (value: number, by: number): number => Math.round((value + by > 1 ? value - by : value + by) * 10_000) / 10_000;

  function move(channel: MixerChannel): void {
    nudges.set(channel.id, nudges.get(channel.id) ? 0 : NUDGE);
    deps.resend();
  }

  return {
    sent(channel, own01) {
      if (!isProgram(channel)) return own01;
      const value = nudged(own01, nudges.get(channel.id) ?? 0);
      const was = last.get(channel.id);
      if (was?.value !== value) last.set(channel.id, { value, at: now() });
      return value;
    },
    heard(channels, seen, own01) {
      for (const channel of channels) {
        const said = seen[channel.id];
        const sent = last.get(channel.id);
        if (!isProgram(channel) || !said || !sent) continue;
        const open = channel.kind === "rest" ? [REST] : said.open;
        const fresh = open.filter((exe) => !settled.has(key(channel, exe)));
        const known = new Set(deps.known.get());
        if (said.ears01 === null) {
          // Two or more that differ, one of them just come: all go where the channel is. One alone has no slider yet.
          if (open.length > 1 && fresh.length > 0 && fresh.every((exe) => known.has(exe))) {
            for (const exe of fresh) settled.add(key(channel, exe));
            move(channel);
          }
          continue;
        }
        const differs = Math.abs(said.ears01 - sent.value) > SAME;
        if (fresh.length > 0) {
          for (const exe of fresh) settled.add(key(channel, exe));
          // The music has a volume of its own for the headphones already: a program that joins it follows that.
          const take = channel.kind !== "music" && fresh.some((exe) => !known.has(exe));
          deps.known.add(fresh);
          if (!differs) continue;
          if (take) deps.adopt(channel, said.ears01);
          else move(channel);
          continue;
        }
        if (!differs || Math.abs(said.ears01 - own01(channel)) <= SAME) continue;
        const wait = sent.at + EARS_SETTLE_MS - now();
        if (wait > 0) deps.later(wait);
        else deps.adopt(channel, said.ears01);
      }
    },
    reset() {
      last = new Map();
      nudges = new Map();
      settled = new Set();
    },
  };
}
