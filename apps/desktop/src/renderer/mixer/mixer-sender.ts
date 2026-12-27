/**
 * Sends what the streamer changes on the mixer (S-64, D-59): one request at a time for each sound, the newest value winning, at most one
 * every MIXER_SEND_MS, so a slider is heard as it moves without flooding the Core. What was changed is on screen at once and stays until
 * the Core has answered. While a slider is held it keeps what the hand gave it, whatever a deck or the other window does (lesson 48).
 */
import type { MixerUpdateParams } from "@showsteward/protocol";
import { createPatchSaver, type PatchSaver } from "../music/patch-saver.js";

export type ChannelChange = MixerUpdateParams["change"];

export const MIXER_SEND_MS = 60;

export interface MixerSender {
  change: (id: string, change: ChannelChange) => void;
  /** A slider is taken hold of, at this value; `release` when it is let go. */
  hold: (id: string, now: ChannelChange) => void;
  release: (id: string) => void;
  /** What to draw over what the Core last said. */
  over: (id: string) => ChannelChange;
}

export function createMixerSender(deps: {
  /** Makes the change; its answer is on screen before this resolves. */
  send: (id: string, change: ChannelChange) => Promise<unknown>;
  failed: (err: unknown) => void;
  /** Something to draw has changed. */
  changed: () => void;
  wait: (ms: number) => Promise<void>;
}): MixerSender {
  const savers = new Map<string, PatchSaver<ChannelChange>>();
  const held = new Map<string, ChannelChange>();
  const saverOf = (id: string): PatchSaver<ChannelChange> => {
    let saver = savers.get(id);
    if (!saver) {
      saver = createPatchSaver<ChannelChange>({
        send: async (change) => {
          // Both: the next one leaves when this is answered and its time is up.
          const [sent] = await Promise.allSettled([deps.send(id, change), deps.wait(MIXER_SEND_MS)]);
          if (sent.status === "rejected") throw sent.reason;
        },
        failed: (err) => {
          // What was refused is not kept under the hand either.
          held.delete(id);
          deps.failed(err);
        },
        changed: deps.changed,
      });
      savers.set(id, saver);
    }
    return saver;
  };
  return {
    change(id, change) {
      const hand = held.get(id);
      if (hand) held.set(id, { ...hand, ...change });
      saverOf(id).change(change);
    },
    hold(id, now) {
      held.set(id, now);
    },
    release(id) {
      if (held.delete(id)) deps.changed();
    },
    over: (id) => ({ ...held.get(id), ...savers.get(id)?.waiting() }),
  };
}
