/** Twitch VOD Track in OBS, and what of my sound is in my VODs. */
import { expect } from "vitest";
import { MUSIC } from "../../run/obs-world.js";
import { at, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { tracksOf } from "../shared/obs-itself.js";

const Core = at("core");

/** Where OBS keeps it, by its output mode: Settings, Output, Streaming. */
const SWITCHES = { Simple: ["SimpleOutput/UseAdvanced", "SimpleOutput/VodTrackEnabled"], Advanced: ["AdvOut/VodTrackEnabled"] } as const;
const switches = (world: World): readonly string[] => SWITCHES[world.obs.it.profileParameters["Output/Mode"] === "Advanced" ? "Advanced" : "Simple"];

/** I change it in OBS's own settings, which OBS tells nobody. */
const sets = async (world: World, change: Record<string, string>): Promise<void> => {
  if (!world.obs.it.running) await world.obs.opens();
  await world.obs.does((obs) => void Object.assign(obs.profileParameters, change));
};
Given("OBS's output mode is {string}", (world: World, mode: string) => {
  if (!(mode in SWITCHES)) throw new Error(`OBS has no output mode "${mode}". There are: ${Object.keys(SWITCHES).join(" · ")}`);
  return sets(world, { "Output/Mode": mode });
});
Given("OBS sends Track {int} to both my stream and my VODs", async (world: World, track: number) => {
  await world.music.ready();
  await sets(world, { "Output/Mode": "Advanced", "AdvOut/TrackIndex": String(track), "AdvOut/VodTrackIndex": String(track), "AdvOut/VodTrackEnabled": "true" });
  await page(world);
});
When("I open the profile {string} in OBS", (world: World, name: string) => world.obs.opensProfile(name));
When("I turn/turned {switch} Twitch VOD Track in OBS", async (world: World, on: boolean) => {
  await sets(world, Object.fromEntries(switches(world).map((at) => [at, String(on)])));
});
Then("Twitch VOD Track is {switch} in OBS", async (world: World, on: boolean) => {
  await world.time.advance(3_000);
  // And once ShowSteward has read OBS's settings again, as it does when I open the Audio routing page.
  if (world.obs.it.running) await world.time.during((await world.client()).request("music.checkSource", {}), 50);
  const now = switches(world).map((at) => world.obs.it.profileParameters[at] === "true");
  expect({ "Twitch VOD Track": now.every(Boolean) }).toEqual({ "Twitch VOD Track": on });
});
const SERVICES: Record<string, string> = { Twitch: "Twitch", YouTube: "YouTube - RTMPS" };
When("I set OBS to stream to {string}", async (world: World, service: string) => {
  const its = SERVICES[service];
  if (!its) throw new Error(`Say what OBS calls "${service}". There are: ${Object.keys(SERVICES).join(" · ")}`);
  await world.obs.does((obs) => void (obs.streamService = { ...obs.streamService, settings: { ...obs.streamService.settings, service: its } }));
});
Then("its other tracks are as they were", async (world: World) => {
  await world.time.settle();
  const before = world.obs.sourcesThen.find(({ name }) => name === MUSIC)?.audioTracks ?? [];
  const now = tracksOf(world, MUSIC);
  expect(now.filter((_, i) => i !== 1)).toEqual(before.filter((_, i) => i !== 1));
  expect(now[1]).not.toBe(before[1]);
});

/** The Audio routing page asks for it to be read again as it opens. */
const page = async (world: World) => {
  const client = await world.client();
  await world.time.during(client.request("music.checkSource", {}), 50);
  await world.time.settle();
  const { vod } = await client.request("music.getRouting", {});
  if (!vod) throw new Error("ShowSteward doesn't know how OBS makes my VODs");
  return vod;
};
Core.Then("music {is} kept out of my VODs", async (world: World, is: boolean) => {
  const { state } = await page(world);
  expect(state).toBe(is ? "working" : "not-twitch");
});
Core.Then("my VODs go without {string}", async (world: World, source: string) => {
  expect((await page(world)).others.map(({ name }) => name)).toContain(source);
});
Core.Then("my VODs don't go without {string}", async (world: World, source: string) => {
  expect((await page(world)).others.map(({ name }) => name)).not.toContain(source);
});
