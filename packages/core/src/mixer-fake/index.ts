/**
 * Tests only: a mixer in memory that keeps the contract (../mixer/types.ts and the protocol's mixer.ts), so what decks and
 * assistants send it is checked as the real one checks it. What goes in and what comes out are read with the contract's own
 * schemas, and what a kind of sound doesn't have is refused.
 */
import {
  MIXER_DEFAULTS,
  MIXER_FIXED,
  mixerAddParamsSchema,
  mixerChoicesSchema,
  mixerHeadphonesParamsSchema,
  mixerRemovedSchema,
  mixerSceneParamsSchema,
  mixerStateSchema,
  mixerUpdateParamsSchema,
  type MixerChannel,
  type MixerChoices,
  type MixerState,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { Mixer } from "../mixer/index.js";

type Part = "state" | "subscribe" | "switch" | "update" | "add" | "remove" | "restore" | "setScene" | "setHeadphones" | "choices";
export interface FakeMixer extends Pick<Mixer, Part> {
  /** Changes what the state says, as the engine or the streamer would. */
  set(over: Partial<MixerState>): void;
  /** Every method called that changes something, with what it was given. */
  readonly calls: [string, unknown][];
  /** The same mixer by the names of its methods in the app's contract, for the assistants' tools. */
  readonly answers: Record<string, (params: Record<string, unknown>) => unknown>;
}

const refuse = (why: string): never => {
  throw new IpcMethodError("bad_request", why);
};

export function createFakeMixer(over: Partial<MixerState> = {}): FakeMixer {
  let channels: MixerChannel[] = structuredClone(MIXER_DEFAULTS.channels);
  let rest: Omit<MixerState, "channels"> = {
    supported: true,
    on: true,
    setUp: true,
    running: "running",
    why: null,
    splitMusic: true,
    headphones: null,
    headphonesMissing: false,
    game: null,
    scenes: [
      { uuid: "u-game", name: "Gameplay" },
      { uuid: "u-brb", name: "BRB" },
    ],
    onAir: "u-game",
    replaces: ["Mic/Aux", "Desktop Audio"],
    missingScenes: [],
    obs: true,
    sample: { doing: null, kept: false },
  };
  const choices: MixerChoices = mixerChoicesSchema.parse({
    devices: [{ id: "{dev-1}", name: "Webcam microphone" }],
    outputs: [{ id: "{out-1}", name: "Headphones (Arctis Nova 7)" }],
    apps: [
      { exe: "javaw.exe", name: "Minecraft", playing: true },
      { exe: "spotify.exe", name: "Spotify", playing: false },
    ],
  });
  const listeners = new Set<(state: MixerState) => void>();
  const calls: [string, unknown][] = [];
  const state = (): MixerState =>
    mixerStateSchema.parse({ ...rest, channels: channels.map((c) => ({ ...c, status: { state: "ok", from: c.name, why: null, open: [] } })) });
  const changed = (): void => {
    const now = state();
    for (const listener of listeners) listener(now);
  };
  const find = (id: string): MixerChannel => channels.find((c) => c.id === id) ?? refuse("That sound has been taken out.");
  const put = (next: MixerChannel): MixerChannel => {
    channels = channels.map((c) => (c.id === next.id ? next : c));
    changed();
    return structuredClone(next);
  };
  const set = ({ channels: given, ...more }: Partial<MixerState>): void => {
    if (given) channels = given.map(({ status: _status, ...c }) => c);
    rest = { ...rest, ...more };
    changed();
  };
  set(over);

  const mixer: Omit<FakeMixer, "answers"> = {
    calls,
    set,
    state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async switch(on) {
      calls.push(["mixer.switch", { on }]);
      await Promise.resolve();
      set({ on, running: on ? "running" : "off" });
      return { ok: true, message: null };
    },
    // Answers after a moment, as the real one saves first.
    async update(params) {
      const { id, change } = mixerUpdateParamsSchema.parse(params);
      calls.push(["mixer.update", params]);
      const before = find(id);
      if (change.voice !== undefined && before.kind !== "mic") refuse("Only the microphone has a voice.");
      if (change.duck !== undefined && before.kind === "mic") refuse("The microphone isn't lowered.");
      if (change.apps !== undefined && !["game", "music", "app"].includes(before.kind)) refuse("It has no programs.");
      if (change.device !== undefined && !["mic", "device", "game"].includes(before.kind)) refuse("It has no device.");
      await Promise.resolve();
      return put({ ...find(id), ...change });
    },
    async add(params) {
      const given = mixerAddParamsSchema.parse(params);
      calls.push(["mixer.add", params]);
      await Promise.resolve();
      const id = `${given.kind}-1`;
      const name = given.kind === "app" ? given.app.name : given.kind === "device" ? given.device.name : "Everything else";
      const made: MixerChannel = {
        ...MIXER_DEFAULTS.channels[2]!,
        id,
        kind: given.kind,
        name,
        apps: given.kind === "app" ? [given.app] : [],
        device: given.kind === "device" ? given.device : null,
      };
      channels = [...channels, made];
      changed();
      return { id };
    },
    async remove(id) {
      calls.push(["mixer.remove", { id }]);
      await Promise.resolve();
      if ((MIXER_FIXED as readonly string[]).includes(id)) refuse("That one is always there.");
      const channel = find(id);
      const at = channels.indexOf(channel);
      channels = channels.filter((c) => c !== channel);
      changed();
      return { channel, at };
    },
    async restore(removed) {
      const { channel, at } = mixerRemovedSchema.parse(removed);
      calls.push(["mixer.restore", removed]);
      await Promise.resolve();
      channels = [...channels.slice(0, at), channel, ...channels.slice(at)];
      changed();
      return { id: channel.id };
    },
    async setScene(id, scene, heard) {
      mixerSceneParamsSchema.parse({ id, scene, heard });
      calls.push(["mixer.setScene", { id, scene, heard }]);
      await Promise.resolve();
      if (!rest.scenes.some((s) => s.uuid === scene)) refuse("OBS has no such scene.");
      const channel = find(id);
      const silentIn = channel.silentIn.filter((s) => s !== scene);
      return put({ ...channel, silentIn: heard ? silentIn : [...silentIn, scene] });
    },
    async setHeadphones(device) {
      mixerHeadphonesParamsSchema.parse({ device });
      calls.push(["mixer.setHeadphones", { device }]);
      await Promise.resolve();
      set({ headphones: device });
      return { ok: true, message: null };
    },
    choices: () => Promise.resolve(structuredClone(choices)),
  };
  return {
    ...mixer,
    answers: {
      "mixer.get": () => state(),
      "mixer.switch": (p) => mixer.switch(p.on as boolean),
      "mixer.update": (p) => mixer.update(p as never),
      "mixer.add": (p) => mixer.add(p as never),
      "mixer.remove": (p) => mixer.remove(p.id as string),
      "mixer.restore": (p) => mixer.restore(p as never),
      "mixer.setScene": (p) => mixer.setScene(p.id as string, p.scene as string, p.heard as boolean),
      "mixer.setHeadphones": (p) => mixer.setHeadphones(p.device as never),
      "mixer.choices": () => mixer.choices(),
    },
  };
}
