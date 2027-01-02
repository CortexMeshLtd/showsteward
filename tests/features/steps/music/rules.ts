/** What a rule can do with the music, by the words a scenario has for it, and the rules that lower it. */
import { expect } from "vitest";
import type { ActionNode } from "../../../../packages/protocol/src/index.js";
import { actionStep, aStep, inARule } from "../../run/rules-world.js";
import { at, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { addStep } from "../shared/rule-editor.js";
import { A_SONG, putOn } from "../shared/music.js";
import { songsOf } from "./songs.js";

const lower = (percent: number): ActionNode => actionStep("music.control", { do: "lower", percent, seconds: 0.5 });
const RAISING = 2;
const raise = actionStep("music.control", { do: "raise", seconds: RAISING });
const WHEN: Record<string, string> = { Now: "now", "After the track playing now": "next", "At the end of the queue": "last" };

/** A playlist of mine by its name, or a song. */
async function what(world: World, name: string): Promise<object> {
  const { playlists } = await (await world.client()).request("music.getPlaylists", {});
  const playlist = playlists.find((one) => one.name === name);
  return playlist ? { playlist: playlist.id } : { track: await world.music.key(name), name };
}
aStep(/^Lower the music to (\d+)%$/, (_world, percent) => lower(Number(percent)));
aStep(/^Raise the music back$/, () => raise);
aStep(/^Put "(.+)" at the end of the queue$/, async (world, name) => actionStep("music.play", { ...(await what(world, name)), when: "last" }));
aStep(/^Exclude track and skip$/, () => actionStep("music.control", { do: "exclude" }));

inARule("plays", async (world, is, { when = "Now" }) => {
  if (!WHEN[when]) throw new Error(`Music is played "${Object.keys(WHEN).join('", "')}", and never "${when}"`);
  const playlist = /^the playlist "(.+)"$/.exec(is)?.[1];
  const music = playlist === undefined ? { track: await world.music.key(is), name: is } : { playlist: await world.music.playlistCalled(playlist) };
  return { steps: [actionStep("music.play", { ...music, when: WHEN[when] })] };
});
// Said with "plays", which reads it.
inARule("when", () => ({}));

/** One rule holds the music down for longer than the one before it, so that each can bring it back on its own, in that order. */
const WAITS = 10;
Given("the rule {string} has lowered the music to {int}%", async (world: World, name: string, percent: number) => {
  // For somebody to hear how loud it is.
  if ((await world.music.state()).status !== "playing") await putOn(world, A_SONG);
  await world.rules.have(name, { steps: [lower(percent), { type: "wait", ms: WAITS * world.rules.count * 1_000 }, raise] });
  await world.rules.run(name);
  await world.moment();
});
When("the rule {string} lowers the music to {int}%", async (world: World, name: string, percent: number) => {
  await world.rules.have(name, { steps: [lower(percent)] });
  await world.rules.run(name);
  await world.moment();
});
When("the rule {string} raises the music back", async (world: World, name: string) => {
  await world.time.sees(() => expect(world.rules.isRunning(name)).toBe(false), 500, 60_000);
  expect(world.rules.latestIs(name)).toBe(true);
  await world.time.advance(RAISING * 1_000);
});

Then("the same {int} songs are up next", async (world: World, count: number) => {
  await world.time.settle();
  expect(await world.music.upNext()).toEqual(songsOf("Song", count));
});

at("screen").When("I add a step before it that lowers the music, and one after it that raises it back", async (world: World) => {
  const page = world.windows.front();
  await addStep(world, "Lower, raise, pause or skip");
  await page.goWithKeyboard("Move Lower the music");
  await page.key("ArrowUp");
  await addStep(world, "Lower, raise, pause or skip");
  await page.set("What to do with the music", "Raise it back");
});
