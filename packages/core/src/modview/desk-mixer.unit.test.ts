/**
 * The mixer in the mods' Live controls (decision 88, MV-20): what a mod sees and may change of it, the microphone only the
 * streamer brings back, and the Activity lines with their Undo. The desk itself, with a mixer in memory.
 */
import { describe, expect, it } from "vitest";
import { MIXER_LIMITS, MODVIEW_LIMITS, type MixerState, type ModAction, type ModTick } from "@showsteward/protocol";
import { createFakeMixer } from "../mixer-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createModDesk, type ModDeskDeps } from "./desk.js";
import type { ModActor } from "./types.js";

type Words = (string | [string])[];
const flat = (words: Words): string => words.map((w) => (typeof w === "string" ? w : w[0])).join("");
const actor = (name = "PixelWarden", ticks: ModTick[] = ["live.mixer"]): ModActor => ({
  who: { userId: name.length.toString(), login: name.toLowerCase(), name },
  level: "custom",
  ticks: new Set(ticks),
  panicAllowed: false,
  device: "phone",
  session: "session-1",
  held: null,
});

function start(over: Partial<MixerState> = {}) {
  const mixer = createFakeMixer(over);
  let time = 1_800_000_000_000;
  const lines: { words: string; undoId?: string | null; merge?: string }[] = [];
  const settled: [string, boolean][] = [];
  const yours: string[] = [];
  const nothing = { subscribe: () => () => undefined, list: () => [], state: () => ({}) };
  const deps = {
    call: (name: string) => {
      const answers: Record<string, unknown> = {
        "queues.getState": { lanes: [] },
        "panic.get": { phase: "off" },
        "rewards.list": { status: "off", rewards: [] },
      };
      return Promise.resolve(answers[name]);
    },
    activity: {
      ...nothing,
      noteMod: (l: { words: Words; undoId?: string | null; merge?: string }) => void lines.push({ ...l, words: flat(l.words) }),
      noteModByYou: (l: { words: Words }) => void yours.push(flat(l.words)),
      settleModUndo: (id: string, undone: boolean) => void settled.push([id, undone]),
    },
    wheels: nothing,
    games: nothing,
    giveaways: { ...nothing, state: () => ({ now: null, saved: [] }) },
    points: { ...nothing, bookOwner: () => "1001" },
    quotes: nothing,
    regulars: nothing,
    chatFilters: nothing,
    chat: { entries: () => [], subscribe: () => () => undefined },
    mixer,
    streamer: () => ({ login: "comedymonkey", name: "ComedyMonkey" }),
    clock: { now: () => new Date(time) },
    logger: silentLogger,
    setTimer: () => () => undefined,
  } as unknown as ModDeskDeps;
  const desk = createModDesk(deps);
  desk.start();
  const sound = (id: string) => mixer.state().channels.find((c) => c.id === id)!;
  const act = (action: ModAction, who = actor()) => desk.act(who, action);
  const shown = async (who = actor()) => {
    const view = await desk.view(who, "live");
    if (view?.view !== "live") throw new Error("no live view");
    return view.mixer?.sounds;
  };
  return { mixer, desk, lines, settled, yours, sound, act, shown, pass: (ms: number) => void (time += ms) };
}
/** The mixer's channels with some changed. */
const channels = (change: Record<string, object>): MixerState["channels"] =>
  createFakeMixer()
    .state()
    .channels.map((c) => ({ ...c, ...change[c.id] }));

describe("the mixer for mods", () => {
  it("has room for every sound the mixer can have", () => {
    expect(MODVIEW_LIMITS.mixerSounds).toBe(MIXER_LIMITS.channels);
  });

  it("leaves a microphone muted when the streamer says not now, and the mod sees that answer", async () => {
    const { act, sound, desk, shown } = start();
    await act({ type: "mixer.mute", soundId: "mic", muted: true });
    await act({ type: "mixer.askUnmute", soundId: "mic" });
    expect(await desk.answerUnmute(desk.unmuteAsks()[0]!.id, "not-now")).toEqual({ ok: true, message: null });
    expect([sound("mic").muted, desk.unmuteAsks()]).toEqual([true, []]);
    expect((await shown())![0]).toMatchObject({ mustAsk: true, asked: "not-now" });
  });

  it("never lets a mod alone make a silent microphone heard (lesson 42)", async () => {
    const webcam = { id: "{dev-1}", name: "Webcam microphone" };
    const { act, sound, mixer, desk, pass } = start({ channels: channels({ mic: { volume: 0 }, game: { device: webcam, muted: true } }) });
    for (const soundId of ["mic", "game"]) {
      expect(await act({ type: "mixer.volume", soundId, percent: 60 })).toMatchObject({ ok: false, refusal: "not-allowed" });
      expect(await act({ type: "mixer.mute", soundId, muted: false })).toMatchObject({ ok: soundId === "mic" });
    }
    expect(mixer.calls).toEqual([]);
    expect(sound("game").muted).toBe(true);
    expect(desk.unmuteAsks()).toEqual([]);
    // Turned right down is muted, so it comes back as loud as it was.
    mixer.set({ channels: channels({}) });
    expect(await act({ type: "mixer.volume", soundId: "mic", percent: 40 })).toMatchObject({ ok: true });
    pass(5_000);
    expect(await act({ type: "mixer.volume", soundId: "mic", percent: 0 })).toEqual({ ok: true, words: "Microphone muted." });
    expect(sound("mic")).toMatchObject({ volume: 40, muted: true });
    // With a key held down each step is sent, and it comes back as it was before all of them.
    await mixer.update({ id: "mic", change: { muted: false, volume: 80 } });
    pass(120_000);
    for (const percent of [50, 20, 0]) await act({ type: "mixer.volume", soundId: "mic", percent });
    expect(sound("mic")).toMatchObject({ volume: 80, muted: true });
  });
});
