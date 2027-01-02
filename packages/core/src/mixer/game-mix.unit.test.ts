import { MIXER_DEFAULTS, mixerSettingsSchema, type MixerSettings } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { changeGame, tidyMixes, type GameMixFrom } from "./game-mix.js";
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
  it("keeps how far each sound goes down while I talk, and takes no volume changed with the mixer off for the last game's", () => {
    const withDuck = (settings: MixerSettings, duck: number): MixerSettings => ({
      ...settings,
      channels: settings.channels.map((c) => (c.id === "game" ? { ...c, duck } : c)),
    });
    const music = (volume: number) => base.channels.map((c) => (c.id === "music" ? { ...c, volume } : c));
    const blocks = withDuck(changeGame(base, "game-blocks", from(base, { actual: music(40) })).settings, 0);
    const back = changeGame(blocks, null, from(blocks, { actual: music(10) })).settings;
    expect(at(back, "game").duck).toBe(at(base, "game").duck);
    const off = changeGame(back, "game-blocks", from(back, { actual: music(99), follows: false }));
    expect(at(off.settings, "game").duck).toBe(0);
    expect(changeGame(off.settings, null, from(off.settings, { actual: music(10) })).elsewhere.get("music")?.volume).toBe(40);
  });

  it("leaves the Effect sounds volume alone for a mix kept before there was one, and when it was moved with the mixer off (decision 100)", () => {
    const blocks = changeGame(base, "game-blocks", from(base, { effects: 80 })).settings;
    const back = changeGame(blocks, null, from(blocks, { effects: 20 }));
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
