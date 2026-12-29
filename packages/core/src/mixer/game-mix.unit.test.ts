import { MIXER_DEFAULTS, mixerSettingsSchema, type MixerChannel, type MixerSettings } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { changeGame, tidyMixes, type GameMixFrom } from "./game-mix.js";

const with_ = (settings: MixerSettings, changes: Record<string, Partial<MixerChannel>>): MixerSettings => ({
  ...settings,
  channels: settings.channels.map((c) => ({ ...c, ...changes[c.id] })),
});
const from = (settings: MixerSettings, over: Partial<GameMixFrom> = {}): GameMixFrom => ({
  actual: settings.channels,
  follows: true,
  held: new Set(),
  effects: 100,
  ...over,
});
const at = (settings: MixerSettings, id: string) => settings.channels.find((c) => c.id === id)!;
const base: MixerSettings = {
  ...MIXER_DEFAULTS,
  channels: [
    ...MIXER_DEFAULTS.channels,
    { ...MIXER_DEFAULTS.channels[1]!, id: "app-1", kind: "app", name: "Discord", apps: [{ exe: "discord.exe", name: "Discord" }] },
  ],
};

describe("a mix for each game (decision 82)", () => {
  it("a game's first mix is Default's, and what is changed for one game is there again when it is picked again", () => {
    const usual = with_(base, { game: { volume: 50, silentIn: ["brb"] }, "app-1": { duck: 20 } });
    const blocks = changeGame(usual, "game-blocks", from(usual)).settings;
    expect(blocks.game).toBe("game-blocks");
    expect(blocks.channels).toEqual(usual.channels);
    const loud = with_(blocks, { game: { volume: 90, silentIn: [], duck: 0 }, "app-1": { muted: true } });
    // A second game starts with Default's too, not with those of the game before it.
    const kart = changeGame(loud, "game-kart", from(loud)).settings;
    expect(kart.channels).toEqual(usual.channels);
    const again = changeGame(kart, "game-blocks", from(kart)).settings;
    expect(again.channels).toEqual(loud.channels);
    expect(changeGame(again, null, from(again)).settings.channels).toEqual(usual.channels);
    expect(mixerSettingsSchema.parse(again)).toEqual(again);
  });

  it("never mutes or unmutes a microphone, nor a sound the panic button has muted", () => {
    const usual = with_(base, {});
    const blocks = changeGame(usual, "game-blocks", from(usual)).settings;
    const quiet = with_(blocks, { mic: { muted: true, volume: 60 }, game: { muted: true }, "app-1": { muted: true } });
    const held = new Set(["game"]);
    const back = changeGame(quiet, null, from(quiet, { held })).settings;
    expect([at(back, "mic").muted, at(back, "mic").volume]).toEqual([true, 80]);
    expect([at(back, "game").muted, at(back, "app-1").muted]).toEqual([true, false]);
    // Unmuted since: the panic button's mute wasn't the game's own, and Discord's was.
    const spoke = with_(back, { mic: { muted: false }, game: { muted: false } });
    const then = changeGame(spoke, "game-blocks", from(spoke)).settings;
    expect([at(then, "mic").muted, at(then, "game").muted, at(then, "app-1").muted]).toEqual([false, false, true]);
  });

  it("leaves the voice, the headphones, the names and what each sound comes from alone", () => {
    const usual = with_(base, {});
    const blocks = changeGame(usual, "game-blocks", from(usual)).settings;
    const other = with_(blocks, {
      mic: { voice: { ...at(usual, "mic").voice!, preset: "radio" }, ears: { volume: 5, muted: false }, even: false },
      game: { apps: [{ exe: "javaw.exe", name: "Minecraft" }] },
      "app-1": { name: "Voice chat" },
    });
    expect(changeGame(other, null, from(other)).settings.channels).toEqual(other.channels);
  });

  it("hands back what Alerts and Music are to be, and doesn't take volumes changed while the mixer was off for the last game's", () => {
    const actual = (music: number, alerts: number) => with_(base, { music: { volume: music }, alerts: { volume: alerts, muted: alerts === 0 } }).channels;
    const blocks = changeGame(base, "game-blocks", from(base, { actual: actual(40, 70) }));
    expect(Object.fromEntries(blocks.elsewhere)).toEqual({ music: { volume: 40, muted: false }, alerts: { volume: 70, muted: false, effects: 100 } });
    const back = changeGame(blocks.settings, null, from(blocks.settings, { actual: actual(10, 0) }));
    expect(back.elsewhere.get("music")).toEqual({ volume: 40, muted: false });
    const off = changeGame(back.settings, "game-blocks", from(back.settings, { actual: actual(99, 99), follows: false }));
    expect(Object.fromEntries(off.elsewhere)).toEqual({ music: { volume: 10, muted: false }, alerts: { volume: 0, muted: true, effects: 100 } });
    expect(changeGame(off.settings, null, from(off.settings, { actual: actual(10, 0) })).elsewhere.get("music")?.volume).toBe(40);
  });

  it("keeps the Effect sounds volume with Alerts, and leaves it alone for a mix kept before there was one (decision 100)", () => {
    const blocks = changeGame(base, "game-blocks", from(base, { effects: 80 })).settings;
    const back = changeGame(blocks, null, from(blocks, { effects: 20 }));
    expect(back.elsewhere.get("alerts")?.effects).toBe(80);
    expect(changeGame(back.settings, "game-blocks", from(back.settings, { effects: 80 })).elsewhere.get("alerts")?.effects).toBe(20);
    // Moved while the mixer was off: nobody's.
    expect(changeGame(back.settings, "game-blocks", from(back.settings, { effects: 5, follows: false })).settings.mixes.default!.alerts!.effects).toBe(80);
    const { effects: _, ...older } = back.settings.mixes["game-blocks"]!.alerts!;
    const before = { ...back.settings, mixes: { ...back.settings.mixes, "game-blocks": { ...back.settings.mixes["game-blocks"], alerts: older } } };
    expect(changeGame(before, "game-blocks", from(before)).elsewhere.get("alerts")).not.toHaveProperty("effects");
  });

  it("a sound added while another game is in use keeps what it has, and mixes nobody needs are cleared", () => {
    const blocks = changeGame(base, "game-blocks", from(base)).settings;
    const added = {
      ...blocks,
      channels: [...blocks.channels, { ...at(base, "game"), id: "rest", kind: "rest" as const, name: "Everything else", volume: 33 }],
    };
    const back = changeGame(added, null, from(added)).settings;
    expect(at(back, "rest").volume).toBe(33);
    expect(tidyMixes(back, ["game-blocks"])).toBe(back);
    const tidy = tidyMixes({ ...back, channels: back.channels.filter((c) => c.id !== "app-1") }, []);
    expect(Object.keys(tidy.mixes)).toEqual(["default"]);
    expect(Object.keys(tidy.mixes.default!)).not.toContain("app-1");
  });

  it("settings from before games had mixes read as one mix, Default's", () => {
    const { game: _game, mixes: _mixes, ...old } = MIXER_DEFAULTS;
    expect(mixerSettingsSchema.parse(old)).toEqual(MIXER_DEFAULTS);
  });
});
