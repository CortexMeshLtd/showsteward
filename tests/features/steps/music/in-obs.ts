/** "ShowSteward Music" in OBS: putting it there, putting it right, what I am asked and warned about it, and how I hear the music. */
import { expect } from "vitest";
import { musicWarnings } from "../../../../apps/desktop/src/renderer/dashboard/music-format.js";
import type { MusicSettingsView } from "../../../../packages/protocol/src/index.js";
import { button, setting } from "../../run/by-name.js";
import { MUSIC } from "../../run/obs-world.js";
import { at, Given, Then, When } from "../../run/steps.js";
import { alsoAsked, alsoWarned } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const Core = at("core");

const ours = (name: string): void => expect(name).toBe(MUSIC);

// ------------------------------------------------------------ in OBS

/** What the dashboard says of the music in OBS, and asks. */
const said = async (world: World): Promise<ReturnType<typeof musicWarnings>> =>
  musicWarnings(await (await world.client()).request("music.getRouting", {}), await world.music.state());
const NEW_SCENE = "music-new-scene";
alsoWarned(async (world) => (await said(world)).filter(({ code }) => code !== NEW_SCENE).map(({ title }) => title));
alsoAsked(async (world) =>
  (await said(world)).flatMap(({ code, title, scenes = [] }) => {
    const [scene] = scenes;
    if (code !== NEW_SCENE || scene === undefined) return [];
    return [
      {
        asks: title,
        answers: {
          Add: async () => (await world.client()).request("music.repairSource", { scenes: [scene] }),
          "Not in this scene": async () => (await world.client()).request("music.leaveOutScene", { scene }),
        },
      },
    ];
  }),
);
Given("I said {string} for {string}", async (world: World, answer: string, scene: string) => {
  expect(answer).toBe("Not in this scene");
  expect(await (await world.client()).request("music.leaveOutScene", { scene })).toMatchObject({ ok: true });
  await world.time.settle();
});

When("I add {string} to OBS", (world: World, name: string) => {
  ours(name);
  return world.does((client) => client.request("music.repairSource", { scenes: "all" }));
});
When("I remove {string} from OBS with ShowSteward", (world: World, name: string) => {
  ours(name);
  return world.does((client) => client.request("music.removeSource", {}));
});
// As the Audio routing page has them.
button("Repair", async (world) => (await world.client()).request("music.repairSource", { scenes: [] }));
button("Put it back", async (world) => (await world.client()).request("music.repairSource", { scenes: "before" }));

Given("OBS has not loaded {string}", (world: World, name: string) => {
  ours(name);
  return world.music.isNotLoaded();
});
Then("{string} is small, at the bottom and locked in each, with a slider in OBS's mixer", (world: World, name: string) => {
  const { settings } = world.obs.source(name);
  // Without its sound sent through OBS a browser source has no slider.
  expect(settings).toMatchObject({ reroute_audio: true });
  expect(Math.max(Number(settings?.width), Number(settings?.height))).toBeLessThan(100);
  for (const { name: scene, items } of world.obs.it.scenes)
    expect({ scene, bottom: items[0]?.sourceName, locked: items[0]?.locked }).toEqual({ scene, bottom: name, locked: true });
});

// ------------------------------------------------------------ how I hear it

const listen = (words: string, listenBy: MusicSettingsView["listenBy"]): void =>
  button(words, async (world) => (await world.client()).request("music.setSettings", { listenBy }));
listen("Listen in ShowSteward", "app");
listen("Listen through OBS monitoring", "obs");
listen("Don't play it to me", "off");
const DEFAULT_DEVICE = "Windows default device";
setting("Play to", {
  get: async (world) => (await (await world.client()).request("music.getSettings", {})).listenDevice?.name ?? DEFAULT_DEVICE,
  set: async (world, name) => {
    if (name !== DEFAULT_DEVICE) await world.sound.has(name);
    return (await world.client()).request("music.setSettings", { listenDevice: name === DEFAULT_DEVICE ? null : { id: name, name } });
  },
});
Given("my computer has the sound devices {string} and {string}", (world: World, one: string, other: string) => world.sound.has(one, other));
When("I unplug {string}", (world: World, name: string) => world.sound.unplug(name));
When("I plug in {string}", (world: World, name: string) => world.sound.has(name));
Given("ShowSteward's own player can't open", (world: World) => {
  world.music.cantOpen = true;
});

Core.Then("I can hear {string} only from {string}", (world: World, song: string, from: string) =>
  world.time.sees(() => expect(world.music.iHear().map((heard) => ({ song: heard.song, from: heard.from }))).toEqual([{ song, from }]), 100, 5_000),
);
Core.Then("I hear nothing", async (world: World) => {
  await world.time.settle();
  expect(world.music.iHear()).toEqual([]);
});
