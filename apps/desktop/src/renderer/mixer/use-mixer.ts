/** The mixer as a screen shows and changes it (S-64, D-59): `mixer.state` with what is being changed drawn over it. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { MixerChannel, MixerOutcome, MixerState } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { usePatchSaver } from "../music/patch-saver.js";
import type { ChannelView } from "./mixer-format.js";
import { createMixerSender, type ChannelChange } from "./mixer-sender.js";

export interface Mixer {
  /** Null until the Core has said it. */
  state: MixerState | null;
  /** The newest of one sound, what was changed a moment ago included: build the next change on this, not on what was drawn (lesson 48). */
  now: (id: string) => ChannelView | null;
  change: (id: string, change: ChannelChange) => void;
  hold: (id: string, now: ChannelChange) => void;
  release: (id: string) => void;
  /** Changes a sound and waits for the answer; throws when it is refused (a dialog that says so itself). */
  ask: (id: string, change: ChannelChange) => Promise<void>;
  setScene: (id: string, scene: string, heard: boolean) => void;
  /** Something with an outcome (switching on, repairing). Says what went wrong; true when it worked. */
  run: (doing: string, ask: () => Promise<MixerOutcome>) => Promise<boolean>;
}

const sceneKey = (id: string, scene: string): string => `${id}|${scene}`;

export function useMixer(): Mixer {
  const bridge = useBridge();
  const toaster = useToaster();
  const core = useRef<MixerState | null>(null);
  /** The problems `run` has said. They go once the mixer runs, wherever it was started from (lesson 80). */
  const said = useRef<number[]>([]);
  const [, draw] = useState(0);
  const again = useCallback((): void => {
    draw((n) => n + 1);
  }, []);
  useEffect(
    () =>
      bridge.subscribe("mixer.state", (state) => {
        if (state.running === "running" && core.current?.running !== "running") for (const id of said.current.splice(0)) toaster.dismiss(id);
        core.current = state;
        again();
      }),
    [bridge, again, toaster],
  );
  /** The answer to a change is newer than what the topic said before it. */
  const put = (channel: MixerChannel): void => {
    const state = core.current;
    if (!state) return;
    core.current = { ...state, channels: state.channels.map((c) => (c.id === channel.id ? { ...channel, status: c.status } : c)) };
    again();
  };
  const failed = (err: unknown): void => void toaster.show({ kind: "problem", title: "That change was not made", text: failureText(err, "change") });

  const ask = async (id: string, change: ChannelChange): Promise<void> => put(await bridge.request("mixer.update", { id, change }));
  const latest = useRef({ ask, failed });
  latest.current = { ask, failed };
  const [sender] = useState(() =>
    createMixerSender({
      send: (id, change) => latest.current.ask(id, change),
      failed: (err) => latest.current.failed(err),
      changed: again,
      wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    }),
  );
  const scenes = usePatchSaver<Record<string, boolean>>(async (patch) => {
    for (const [key, heard] of Object.entries(patch)) {
      const at = key.indexOf("|");
      put(await bridge.request("mixer.setScene", { id: key.slice(0, at), scene: key.slice(at + 1), heard: heard === true }));
    }
  }, failed);

  const drawn = (channel: ChannelView): ChannelView => {
    let silentIn = channel.silentIn;
    for (const [key, heard] of Object.entries(scenes.waiting)) {
      const at = key.indexOf("|");
      if (key.slice(0, at) !== channel.id) continue;
      const scene = key.slice(at + 1);
      silentIn = silentIn.filter((s) => s !== scene);
      if (!heard) silentIn = [...silentIn, scene];
    }
    return { ...channel, ...(sender.over(channel.id) as Partial<ChannelView>), silentIn };
  };
  const state = core.current && { ...core.current, channels: core.current.channels.map(drawn) };

  return {
    state,
    now: (id) => {
      const channel = core.current?.channels.find((c) => c.id === id);
      return channel ? { ...channel, ...(sender.over(id) as Partial<ChannelView>) } : null;
    },
    change: sender.change,
    hold: sender.hold,
    release: sender.release,
    ask,
    setScene: (id, scene, heard) => scenes.change({ [sceneKey(id, scene)]: heard }),
    run: async (doing, asked) => {
      try {
        const { ok, message } = await asked();
        if (!ok) said.current.push(toaster.show({ kind: "problem", title: doing, text: message ?? undefined }));
        else if (message) toaster.show({ kind: "done", title: message });
        return ok;
      } catch (err) {
        said.current.push(toaster.show({ kind: "problem", title: doing, text: failureText(err, "change") }));
        return false;
      }
    },
  };
}
