/** The music in my scenes: taken out, put back, and tried in OBS. */
import { expect } from "vitest";
import { heardNow } from "../../run/hearing.js";
import { sourcesOf } from "../../run/my-folders.js";
import { isMusic } from "../../run/obs-world.js";
// What is said of the music itself, here too: the question about a new scene, and what viewers hear.
import "../music/in-obs.js";
import "../music/playing.js";
import "../music/test-tone.js";
import { at, Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

Core.Then("a test sound plays through {string} in OBS", async (world: World, name: string) => {
  expect(isMusic(world.obs.source(name))).toBe(true);
  await world.time.sees(async () => expect(await heardNow(world, "viewers")).toMatchObject([{ name: "a soft tone" }]), 100, 10_000);
});

Given("I answered {string} for {string}", async (world: World, answer: string, scene: string) => {
  expect(answer).toBe("Not in this scene");
  // My other scenes have the music, and this one is new.
  await world.obs.opens();
  if (!world.obs.it.inputs.some(isMusic)) await world.music.isIn("all");
  await world.obs.hasScene(scene);
  await world.time.advance(3_000);
  expect(await (await world.client()).request("music.leaveOutScene", { scene })).toMatchObject({ ok: true });
  await world.time.settle();
});

// ------------------------------------------------------------ a folder I type

Given("ShowSteward watches the folder {string}", async (world: World, folder: string) => {
  await world.music.have([{ title: "Tidewater", folder }]);
  await (await world.disk()).folder(`${folder}\\Calm`);
});
/** As it is typed: whole, or just a name. */
When("I add the folder {string}", async (world: World, typed: string) => {
  const place = typed.includes("\\") ? (await world.disk()).real(typed) : typed;
  await world.does((client) => client.request("musicLibrary.addFolder", { path: place }));
});
Core.Then("the only folder ShowSteward watches is {string}", async (world: World, folder: string) => {
  const disk = await world.disk();
  const mine = (await sourcesOf(world)).filter(({ provider }) => provider === "local");
  expect(mine.map(({ name }) => disk.said(name))).toEqual([folder]);
});
