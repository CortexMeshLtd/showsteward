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
  it("shows what viewers hear in the scene on air, to a mod with its tick, while the mixer has the sound", async () => {
    expect(MODVIEW_LIMITS.mixerSounds).toBe(MIXER_LIMITS.channels);
    const { shown, mixer, act } = start({ channels: channels({ music: { silentIn: ["u-brb"] }, mic: { muted: true } }) });
    expect((await shown())?.map((s) => [s.id, s.icon, s.volume, s.muted, s.mustAsk])).toEqual([
      ["mic", "mic", 80, true, true],
      ["game", "monitor", 65, false, false],
      ["alerts", "bell", 75, false, false],
      ["music", "music", 45, false, false],
    ]);
    expect(await shown(actor("Rookwood", ["live.music", "live.alerts"].slice(1) as ModTick[]))).toBeUndefined();
    mixer.set({ onAir: "u-brb" });
    expect((await shown())?.map((s) => s.id)).toEqual(["mic", "game", "alerts"]);
    expect(await act({ type: "mixer.volume", soundId: "music", percent: 10 })).toMatchObject({ ok: false, refusal: "not-now" });
    expect(await act({ type: "mixer.mute", soundId: "app-gone", muted: true })).toMatchObject({ ok: false, refusal: "not-found" });
    expect(await act({ type: "mixer.mute", soundId: "game", muted: true }, actor("Rookwood", ["live.music"]))).toMatchObject({
      ok: false,
      refusal: "not-allowed",
    });
    for (const off of [
      { on: false, running: "off" },
      { on: true, running: "stopped" },
    ] as const) {
      mixer.set(off);
      expect(await shown()).toBeUndefined();
      expect(await act({ type: "mixer.mute", soundId: "game", muted: true })).toEqual({ ok: false, refusal: "not-now", words: "The mixer is off." });
    }
    expect(mixer.calls).toEqual([]);
  });

  it("changes a volume and a mute, never the headphones, with one Undo for a whole slide", async () => {
    const { act, sound, lines, settled, desk, yours, pass } = start();
    const ears = sound("game").ears;
    expect(await act({ type: "mixer.volume", soundId: "game", percent: 50 })).toEqual({ ok: true, words: "Game at 50%." });
    pass(1_000);
    await act({ type: "mixer.volume", soundId: "game", percent: 30 });
    expect(lines.map((l) => l.words)).toEqual(["PixelWarden set Game to 50% on stream", "PixelWarden set Game to 30% on stream"]);
    expect(lines[0]!.merge).toBe(lines[1]!.merge);
    expect(settled).toEqual([[lines[0]!.undoId, false]]);
    expect(await desk.undo(lines[1]!.undoId!)).toEqual({ ok: true, message: null });
    expect(sound("game")).toMatchObject({ volume: 65, ears });
    expect(yours).toEqual(["You put Game back as it was before PixelWarden's change"]);

    await act({ type: "mixer.mute", soundId: "alerts", muted: true });
    expect(sound("alerts").muted).toBe(true);
    await act({ type: "mixer.mute", soundId: "alerts", muted: false }, actor("Rookwood"));
    expect(sound("alerts").muted).toBe(false);
    const refused = await desk.undo(lines[2]!.undoId!);
    expect(refused).toMatchObject({ ok: false });
    expect(refused.message).toContain("Alerts has changed again since.");
  });

  it("never lets a mod alone make a silent microphone heard (lesson 42)", async () => {
    const webcam = { id: "{dev-1}", name: "Webcam microphone" };
    const { act, sound, mixer, desk } = start({ channels: channels({ mic: { volume: 0 }, game: { device: webcam, muted: true } }) });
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
    expect(await act({ type: "mixer.volume", soundId: "mic", percent: 0 })).toEqual({ ok: true, words: "Microphone muted." });
    expect(sound("mic")).toMatchObject({ volume: 40, muted: true });
  });

  it("asks the streamer to unmute a microphone, and only their yes does it", async () => {
    const { act, sound, desk, lines, yours, shown } = start();
    let heard = 0;
    desk.subscribeUnmutes(() => heard++);
    expect(await act({ type: "mixer.askUnmute", soundId: "mic" })).toEqual({ ok: true, words: "Microphone is on already." });
    await act({ type: "mixer.mute", soundId: "mic", muted: true });
    expect(await act({ type: "mixer.askUnmute", soundId: "mic" })).toEqual({ ok: true, words: "Asked ComedyMonkey." });
    expect(await act({ type: "mixer.askUnmute", soundId: "mic" }, actor("Rookwood"))).toEqual({ ok: true, words: "ComedyMonkey has been asked already." });
    expect(desk.unmuteAsks()).toMatchObject([{ by: { name: "PixelWarden" }, sound: { id: "mic", name: "Microphone", mic: true } }]);
    expect(lines.at(-1)!.words).toBe("PixelWarden asked to unmute Microphone");
    expect((await shown())![0]).toMatchObject({ mustAsk: true, asked: "waiting" });

    expect(await desk.answerUnmute(desk.unmuteAsks()[0]!.id, "not-now")).toEqual({ ok: true, message: null });
    expect([sound("mic").muted, desk.unmuteAsks()]).toEqual([true, []]);
    expect((await shown())![0]).toMatchObject({ asked: "not-now" });

    await act({ type: "mixer.askUnmute", soundId: "mic" });
    const { id } = desk.unmuteAsks()[0]!;
    expect(await desk.answerUnmute(id, "unmute")).toEqual({ ok: true, message: null });
    expect(sound("mic")).toMatchObject({ muted: false, volume: 80 });
    expect(yours.at(-1)).toBe("You unmuted Microphone, as PixelWarden asked");
    expect(await desk.answerUnmute(id, "unmute")).toEqual({ ok: false, message: "That question has gone." });
    expect(heard).toBe(4);
  });

  it("lets go of a question once the microphone is on again, or the mixer is off", async () => {
    for (const over of [
      (m: ReturnType<typeof start>["mixer"]) => m.update({ id: "mic", change: { muted: false } }),
      (m: ReturnType<typeof start>["mixer"]) => m.switch(false),
    ]) {
      const { act, desk, mixer } = start({ channels: channels({ mic: { muted: true } }) });
      await act({ type: "mixer.askUnmute", soundId: "mic" });
      expect(desk.unmuteAsks()).toHaveLength(1);
      await over(mixer);
      expect(desk.unmuteAsks()).toEqual([]);
    }
  });
});
