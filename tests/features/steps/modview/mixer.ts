/** The mixer in a moderator's Live controls, and what I am asked when they would have viewers hear my microphone again. */
import { expect } from "vitest";
import { unmuteWords } from "../../../../apps/desktop/src/renderer/modview-dash/dash-format.js";
import { PACE_MS } from "../../run/mods-world.js";
import type { Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import { alsoAsked, isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { mixerSound } from "../shared/mixer.js";
import { buttonOf } from "./page.js";

/** With a key held down on it, which tells ShowSteward of every step on the way. */
When("{who} slides {string} down from {int} to {int} without letting go", async (world: World, who: Person, name: string, from: number, to: number) => {
  await world.time.advance(PACE_MS);
  await buttonOf(world, who, name);
  const page = world.mods.page(who);
  const label = `${name}: volume on stream`;
  expect(page.field(label).value).toBe(String(from));
  for (let at = from - 10; at >= to; at -= 10) {
    const slider = page.field(label);
    page.slides(slider, at, "input");
    page.slides(slider, at, "change");
    await world.time.advance(100);
  }
});

// ------------------------------------------------------------ being asked to unmute me

alsoAsked(async (world) => {
  if (!world.isRunning) return [];
  const { unmuteAsks = [] } = await (await world.client()).request("modView.get", {});
  return unmuteAsks.map((ask) => {
    const { title, text } = unmuteWords(ask);
    const answer = (answer: "unmute" | "not-now") => async (): Promise<unknown> =>
      (await world.client()).request("modView.answerUnmute", { askId: ask.id, answer });
    return { asks: title, why: text, answers: { "Unmute it": answer("unmute"), "Not now": answer("not-now") } };
  });
});
Then("I am asked {string} once", async (world: World, words: string) => {
  await world.time.settle();
  expect((await isAsked(world)).map(({ asks }) => asks)).toEqual([words]);
});
const asksMe = async (world: World, who: Person, name: string): Promise<void> => {
  const { id, muted } = await mixerSound(world, name);
  if (!muted) await world.puts((client) => client.request("mixer.update", { id, change: { muted: true } }));
  await world.time.advance(PACE_MS);
  const [page, button] = await buttonOf(world, who, "Ask to unmute");
  page.click(button);
  await world.time.settle();
  expect(await isAsked(world)).toHaveLength(1);
};
Given("{who} asked me to unmute {string}", asksMe);
When("{who} asks me to unmute {string}", asksMe);
/** The mixer has one of its own for the music, and then the music's panel has none. */
Then("{who} can see one slider for the music, in {string}", async (world: World, who: Person, where: string) => {
  await world.time.advance(PACE_MS);
  const page = world.mods.page(who);
  page.app.go("live");
  await world.time.settle();
  const of = (part: string): number => {
    const sliders = page.canSee(part) ? page.part(part).querySelectorAll("input") : [];
    return sliders.filter((one) => ["Music: volume on stream", "The volume on stream"].includes(one.getAttribute("aria-label") ?? "")).length;
  };
  const there = { Mixer: page.words.includes("What viewers hear, in the scene on air") ? of("Mixer") : 0, Music: of("Music") };
  expect(there).toEqual({ Mixer: 0, Music: 0, [where]: 1 });
});
