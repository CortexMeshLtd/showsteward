/** What ShowSteward warns me of while I am live: a silent microphone, a scene that waits too long, and which of them I want. */
import { expect } from "vitest";
import type { AD_TELL_BEFORE, WarningsPressResult, WarningsSettings, WarningsState } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, buttonLike, setting } from "../../run/by-name.js";
import { listed } from "../../run/fields.js";
import { at, Given, Then, When } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import { offers } from "../shared/told.js";
import type { Client, World } from "../../run/world.js";
import { sound } from "../shared/pre-show.js";

const state = async (world: World): Promise<WarningsState> => (await world.client()).request("warnings.get", {});
const save = async (client: Client, change: (settings: WarningsSettings) => WarningsSettings): Promise<unknown> =>
  client.request("warnings.saveSettings", { settings: change((await client.request("warnings.get", {})).settings) });

// The strip on the dashboard, which compact mode and the Studio show as well.
alsoTold(async (world) => {
  if (!world.isRunning) return [];
  const { items, cleared, ads } = await state(world);
  return [...items.flatMap(({ title, text }) => [title, text]), cleared?.title, ads.problem?.title, ads.stuck?.title];
});

// ------------------------------------------------------------ the Warnings page, by the words of each row

for (const [words, key] of [
  ["Your microphone is silent", "micSilent"],
  ["Your microphone is muted in OBS", "micMuted"],
  ["A waiting scene is up too long", "waitingScene"],
  ["Frames are being dropped", "frames"],
  ["The stream is cutting out", "cuttingOut"],
  ["Your PC can't keep up, or the disk is filling", "pc"],
] as const)
  aSwitch(
    words,
    async (client) => (await client.request("warnings.get", {})).settings[key].on,
    (client, on) => save(client, (settings) => ({ ...settings, [key]: { ...settings[key], on } })),
  );
for (const [words, key] of [
  ["A Windows message", "windows"],
  ["A voice in your headphones", "voice"],
] as const)
  aSwitch(
    words,
    async (client) => (await client.request("warnings.get", {})).settings[key],
    (client, on) => save(client, (settings) => ({ ...settings, [key]: on })),
  );
for (const [words, key] of [
  ["Minutes of silence", "micSilent"],
  ["Minutes a waiting scene may be up", "waitingScene"],
] as const)
  setting(words, {
    get: async (world) => String((await state(world)).settings[key].minutes),
    set: async (world, minutes) => save(await world.client(), (settings) => ({ ...settings, [key]: { ...settings[key], minutes: Number(minutes) } })),
  });
Given("my waiting scenes are {string}", async (world: World, names: string) => {
  for (const name of listed(names)) await world.obs.hasScene(name);
  await save(await world.client(), (settings) => ({ ...settings, waitingScene: { ...settings.waitingScene, scenes: listed(names) } }));
});
Then("my waiting scenes are {string}", async (world: World, names: string) => {
  await world.time.settle();
  const { settings, found } = await state(world);
  // Until I choose, they are those whose names say so.
  expect(settings.waitingScene.scenes ?? found).toEqual(listed(names));
});

// ------------------------------------------------------------ its row "Ad breaks"

type Ads = WarningsSettings["ads"];
const saveAds = (client: Client, change: Partial<Ads>): Promise<unknown> => save(client, (settings) => ({ ...settings, ads: { ...settings.ads, ...change } }));
aSwitch(
  "Switch scene while ads play",
  async (client) => (await client.request("warnings.get", {})).settings.ads.switchScene,
  (client, switchScene) => saveAds(client, { switchScene }),
);
const ofAds = (words: string, get: (ads: Ads) => string, set: (is: string, world: World) => Promise<Partial<Ads>>): void =>
  setting(words, {
    get: async (world) => get((await state(world)).settings.ads),
    set: async (world, is) => saveAds(await world.client(), await set(is, world)),
  });
const scenesOf = async (world: World, is: string): Promise<string[]> => {
  for (const name of listed(is)) await world.obs.hasScene(name);
  return listed(is);
};
ofAds(
  "The scene for ads",
  ({ scene }) => scene ?? "",
  async (is, world) => ({ scene: (await scenesOf(world, is))[0] ?? null }),
);
ofAds(
  "Only when you are on",
  ({ onlyFrom }) => onlyFrom.join(", "),
  async (is, world) => ({ onlyFrom: await scenesOf(world, is) }),
);
const BEFORE = { "1 minute before": 60, "30 seconds before": 30, "2 minutes before": 120 } as const satisfies Record<string, (typeof AD_TELL_BEFORE)[number]>;
ofAds(
  "Tell you before",
  ({ tellBefore }) => Object.entries(BEFORE).find(([, seconds]) => seconds === tellBefore)![0],
  (is) => Promise.resolve({ tellBefore: BEFORE[is as keyof typeof BEFORE] }),
);

// ------------------------------------------------------------ what OBS hears

/** It hears it from the next reading on, a twentieth of a second away. */
const A_READING = 100;
const its = async (world: World, mic: string): Promise<void> => {
  if (!world.obs.spokenOf) await world.obs.opens();
  world.obs.source(mic);
};
When("OBS hears nothing from {string} for {duration}", async (world: World, mic: string, ms: number) => {
  await its(world, mic);
  world.obs.picksUp(sound("nothing"));
  await world.time.advance(ms + A_READING);
});
When("OBS hears {string}", async (world: World, mic: string) => {
  await its(world, mic);
  world.obs.picksUp(sound("my voice"));
  await world.time.advance(A_READING);
});

// ------------------------------------------------------------ the buttons beside a warning

const pressed = async (asks: (client: Client) => Promise<WarningsPressResult>, world: World): Promise<unknown> => asks(await world.client());
button("I'm being quiet", (world) => pressed((client) => client.request("warnings.quiet", {}), world));
const canGoBack = async (world: World): Promise<boolean> => {
  const { playing, stuck } = (await state(world)).ads;
  return playing !== null || stuck !== null;
};
offers("Go back now", canGoBack);
button("Go back now", async (world) => {
  expect(await canGoBack(world)).toBe(true);
  return pressed((client) => client.request("warnings.adBack", {}), world);
});
offers("5 more minutes", async (world) => (await state(world)).items.some(({ code }) => code === "waiting-scene"));
button("5 more minutes", (world) => pressed((client) => client.request("warnings.moreTime", {}), world));
const backTo = async (world: World): Promise<(string | null)[]> =>
  (await state(world)).items.flatMap((item) => (item.code === "waiting-scene" ? [item.back] : []));
offers("Switch to Gameplay", async (world) => (await backTo(world)).includes("Gameplay"));
buttonLike(/^Switch to (.+)$/, async (world, scene) => {
  // The button goes back to one scene, and there is none for another.
  expect(await backTo(world)).toEqual([scene]);
  return pressed((client) => client.request("warnings.switchTo", { scene }), world);
});

// ------------------------------------------------------------ told by Windows, and on my deck

const Core = at("core");
Core.Then("Windows has told me {int} time(s)", async (world: World, times: number) => {
  await world.time.settle();
  expect(world.tray.told).toBe(times);
});
Core.When("OBS uses a lot of the processor", async (world: World) => {
  world.obs.it.stats.cpuUsage = 95;
  // By the last few looks at it.
  await world.time.advance(15_000);
  const { warnings } = await (await world.client()).request("obs.getState", {});
  expect(warnings.map(({ code }) => code)).toContain("cpu-high");
});
Core.Given("every ShowSteward window is closed", (world: World) => world.program.close("dashboard", "studio"));
Core.Then("the dashboard opens", async (world: World) => {
  expect(await world.program.isOpen("dashboard")).toBe(true);
  expect(world.program.opened).toEqual(["dashboard"]);
});
