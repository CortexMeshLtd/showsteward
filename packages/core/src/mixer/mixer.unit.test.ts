import { MIXER_DEFAULTS, mixerSettingsSchema, type MixerSettings } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { withoutViewers } from "../app-pages/index.js";
import { mixerArea, mixerHereArea } from "./area.js";
import { asEngineVolume01, engineSet, type EngineSetFrom } from "./engine-set.js";

const channel = (id: string, over: Partial<MixerSettings["channels"][number]> = {}) => ({ ...MIXER_DEFAULTS.channels.find((c) => c.id === id)!, ...over });
const app = (exe: string) => ({ exe, name: exe });
const mine: MixerSettings = {
  ...MIXER_DEFAULTS,
  on: true,
  setUp: true,
  headphones: { id: "{out}", name: "Headphones" },
  earsBefore: { "javaw.exe": 1 },
  mutedInObs: [{ uuid: "u1", name: "Mic/Aux" }],
  channels: [
    channel("mic", { device: { id: "{mic}", name: "Shure MV7+" } }),
    channel("game", { apps: [app("javaw.exe")], device: { id: "{card}", name: "HD60" } }),
    channel("alerts"),
    channel("music"),
    { ...channel("game"), id: "device-1", kind: "device", name: "Card", device: { id: "{card-2}", name: "Card" } },
  ],
};

describe("the mixer's settings", () => {
  it("leave this PC without what is its own, and come in without switching anything on or off", () => {
    expect(mixerArea.parse(mine)).toEqual(mine);
    const away = mixerArea.forExport!(mine);
    expect(mixerSettingsSchema.parse(away)).toEqual(away);
    expect(away).toMatchObject({ on: false, setUp: false, headphones: null, earsBefore: {}, mutedInObs: [] });
    expect(away.channels.map((c) => [c.id, c.device])).toEqual([
      ["mic", null],
      ["game", null],
      ["alerts", null],
      ["music", null],
    ]);
    expect(away.channels[1]!.apps).toEqual([app("javaw.exe")]);

    const back = mixerArea.keepRunning!({ ...away, splitMusic: false }, mine);
    expect(back).toMatchObject({
      on: true,
      setUp: true,
      splitMusic: false,
      mutedInObs: mine.mutedInObs,
      earsBefore: mine.earsBefore,
      headphones: mine.headphones,
    });
    expect(back.channels[0]!.device).toEqual({ id: "{mic}", name: "Shure MV7+" });

    // Nobody is put on stream by a file: a microphone or capture card that is muted here stays so.
    const quiet = { ...mine, channels: mine.channels.map((c) => ({ ...c, muted: true })) };
    expect(mixerArea.keepRunning!(away, quiet).channels.map((c) => [c.id, c.muted])).toEqual([
      ["mic", true],
      ["game", true],
      ["alerts", false],
      ["music", false],
    ]);
  });

  it("always have the four, each once, with nothing its kind doesn't have", () => {
    const { channels } = mixerArea.parse({
      ...mine,
      channels: [
        { ...channel("music"), voice: channel("mic").voice },
        { ...channel("mic"), duck: 50, voice: null },
      ],
    });
    expect(channels.map((c) => c.id).sort()).toEqual(["alerts", "game", "mic", "music"]);
    expect(channels.find((c) => c.id === "music")!.voice).toBeNull();
    expect(channels.find((c) => c.id === "mic")).toMatchObject({ duck: 0, voice: { preset: "clear" } });
    expect(() => mixerArea.parse({ ...mine, channels: [channel("game"), channel("game")] })).toThrow(/two of the mixer's sounds/);
    expect(() => mixerArea.parse({ ...mine, channels: [{ ...channel("mic"), id: "mic-2" }] })).toThrow(/second "mic"/);
    expect(mixerHereArea.parse({})).toEqual(mixerHereArea.defaults);
  });

  it("name no program in a support bundle", () => {
    const text = JSON.stringify(withoutViewers({ mixer: { schemaVersion: 1, data: mine } }));
    for (const name of ["javaw", "Card", "Shure", "Mic/Aux", "HD60"]) expect(text).not.toContain(name);
    expect(text).toContain('"apps":1');
  });
});

describe("what the engine is told", () => {
  const from = (over: Partial<EngineSetFrom> = {}): EngineSetFrom => ({
    channels: mine.channels,
    mixing: true,
    splitMusic: true,
    onAir: "scene-1",
    musicGain01: 1,
    dipMusic01: 0,
    ears01: () => 0.5,
    headphones: null,
    earsBefore: {},
    overlayPort: 8317,
    levels: false,
    ...over,
  });

  it("hears nothing that is muted or left out of the scene on air, nor a microphone that may be while no scene is known", () => {
    const channels = [
      channel("mic", { silentIn: ["scene-1"] }),
      channel("game", { muted: true }),
      channel("alerts", { muted: true }),
      channel("music", { muted: true }),
    ];
    const heard = (onAir: string | null, mixing = true) => engineSet(from({ channels, onAir, mixing })).channels.map((c) => c.heard);
    // The alerts' and the music's own mutes are done where they are kept.
    expect(heard("scene-1")).toEqual([false, false, true, true]);
    expect(heard(null)).toEqual([false, false, true, true]);
    expect(heard("scene-2")).toEqual([true, false, true, true]);
    expect(engineSet(from({ onAir: null })).channels.every((c) => c.heard)).toBe(true);
    // With the mixer off nobody is sent anything.
    expect(heard("scene-2", false)).toEqual([false, false, false, false]);
    expect(engineSet(from({ mixing: false })).mixing).toBe(false);
  });

  it("gives a voice its numbers, with the evenness by itself, and only while it is switched on", () => {
    const fine = { lowCutHz: 80, bassDb: 1, midDb: 0, trebleDb: 0, gateDb: -60, richness: 90, softenS: 0, evenness: 80 };
    const voice = { preset: "radio" as const, noise: false, breaths: true, fine };
    const mic = (even: boolean) => engineSet(from({ channels: [channel("mic", { voice, even })] })).channels[0]!;
    expect(mic(true)).toMatchObject({ even01: 0.8, voice: { richness: 90, noise: false, breaths: true } });
    expect(mic(true).voice).not.toHaveProperty("evenness");
    expect(mic(false).even01).toBe(0);
    expect(engineSet(from({ channels: [channel("game", { even: true })] })).channels[0]!.even01).toBe(0.5);
  });

  it("keeps the music as loud through the engine, which squares a volume, as its page plays it", () => {
    for (const gain of [0, 0.01, 0.45, 1]) expect(asEngineVolume01(gain) ** 2).toBeCloseTo(gain, 3);
    expect(asEngineVolume01(3)).toBe(1);
  });
});
