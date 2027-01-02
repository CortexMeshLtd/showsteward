/** What viewers and I hear, whatever it is (run/hearing.ts): a song, an alert's sound, something read aloud. */
import { expect } from "vitest";
import { heardNow, type Listener, type Sound } from "../../run/hearing.js";
import { Given, Then, When, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";

word<Listener>("listener", { viewers: "viewers", I: "I" });

export const hears = async (world: World, who: Listener, name: string, fits: (sound: Sound) => boolean = () => true): Promise<void> => {
  const is = async (): Promise<void> => {
    const now = await heardNow(world, who);
    if (!now.some((sound) => sound.name === name && fits(sound)))
      throw new Error(
        `Now ${who} hear: ${now.map((sound) => `"${sound.name}" at ${sound.loud}${sound.position === undefined ? "" : `, ${Math.floor(sound.position)} s in it`}`).join(" and ") || "nothing"}`,
      );
  };
  // On a page nothing has said that OBS is there yet. The music's page is put in it, which takes as long as a short sound: not for what is heard already.
  if (who === "viewers" && !(await heardNow(world, who)).some((sound) => sound.name === name)) await world.music.ready();
  // As long as a song that has to be fetched may take, and what won't play to be passed over.
  await world.time.sees(is, 100, 5_000);
};
Then("{listener} can hear {string}", (world: World, who: Listener, name: string) => hears(world, who, name));
Then("{listener} can hear {string} at {int}", async (world: World, who: Listener, name: string, loud: number) => {
  if (loud > 0) return hears(world, who, name, (sound) => sound.loud === loud);
  // At nothing it goes on, and isn't heard.
  await world.time.sees(async () => expect((await heardNow(world, who)).map((sound) => sound.name)).not.toContain(name), 100, 5_000);
  expect(await world.music.state()).toMatchObject({ status: "playing", track: { title: name } });
});
Then("{listener} can't hear {string}", async (world: World, who: Listener, name: string) => {
  // What the program that mixes is told, it is told at a pace.
  await (world.mixer.isThere ? world.mixer.isTold() : world.time.settle());
  expect((await heardNow(world, who)).map((sound) => sound.name)).not.toContain(name);
});
Then("{listener} hear nothing", async (world: World, who: Listener) => {
  // The real page takes a moment to turn down, so that it makes no click.
  await world.time.advance(world.music.realSound ? 100 : 0);
  expect(await heardNow(world, who)).toEqual([]);
});

Given("the music is at {int}", async (world: World, loud: number) => {
  await (await world.client()).request("music.setVolume", { output: "stream", fraction: loud / 100 });
  await world.time.settle();
});
Then("the music is at {int}", async (world: World, loud: number) => {
  // It moves there little by little, and stays.
  const is = async (): Promise<void> => {
    const now = (await heardNow(world, "viewers")).map((sound) => sound.loud);
    // What is at nothing isn't heard.
    if (loud === 0) expect(now).toEqual([]);
    else expect(now).toContain(loud);
  };
  await world.time.sees(is, 100, 3_000);
  await world.time.advance(500);
  await is();
});
Given("the music is at {int} in my headphones", async (world: World, loud: number) => {
  await (await world.client()).request("music.setVolume", { output: "listen", fraction: loud / 100 });
  await world.time.settle();
});
Then("the music is at {int} in my headphones", async (world: World, loud: number) => {
  await world.time.sees(async () => expect((await heardNow(world, "I")).map((sound) => sound.loud)).toEqual([loud]), 100, 3_000);
});
/** ShowSteward is running, and nothing tells it. */
When("every voice is taken off this PC", (world: World) => Promise.resolve(world.voices.allTakenOff()));
