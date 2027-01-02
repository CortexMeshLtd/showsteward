/** What a page asks ShowSteward to do (run/asked.ts). */
import { expect } from "vitest";
import { canBeAsked, whatWasAsked } from "../../run/asked.js";
import { permissionCalled } from "../../run/twitch-world.js";
import type { TwitchFeature } from "../../../../packages/protocol/src/index.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");

const asked = async (world: World, words: string): Promise<Record<string, string | undefined>[]> => {
  const all = await whatWasAsked(world, words);
  if (all.length === 0) throw new Error(`It isn't asked to. It is asked for: ${world.windows.asked.join(" · ") || "nothing"}`);
  return all;
};
Then("ShowSteward is asked to {string}", async (world: World, words: string) => void (await asked(world, words)));
Then("ShowSteward is asked to {string} {int} times", async (world: World, words: string, times: number) =>
  expect(await asked(world, words)).toHaveLength(times),
);
Then("ShowSteward is asked to {string}, with:", async (world: World, words: string, { rows }: Under) => {
  const last = (await asked(world, words)).at(-1)!;
  expect(Object.fromEntries(rows.map(({ what = "" }) => [what, last[what]]))).toEqual(Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is])));
});
/** However often I pressed. */
Then("ShowSteward is asked only once to {string}", async (world: World, words: string) => {
  const { length } = await asked(world, words);
  if (length > 1) throw new Error(`It is asked ${length} times to "${words}"`);
});
/** Each time with the same. */
Then("ShowSteward is asked {int} time(s) to {string}, with:", async (world: World, times: number, words: string, { rows }: Under) => {
  const said = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const all = (await asked(world, words)).map((one) => Object.fromEntries(Object.keys(said).map((what) => [what, one[what]])));
  expect(all).toEqual(Array.from({ length: times }, () => said));
});

Then("ShowSteward isn't asked to {string}", async (world: World, words: string) => expect(await whatWasAsked(world, words)).toEqual([]));

canBeAsked("Set off panic", "panic.press");
canBeAsked("Undo the reset", "points.undoReset");
/** By the names the Twitch page has for them. */
canBeAsked<{ features: TwitchFeature[] }>("Allow on Twitch", "twitch.signIn", {
  with: ({ features }) => ({ Permission: features.map(permissionCalled).join(", ") }),
});
canBeAsked<{ title?: string; categoryId?: string }>("Save the stream info", "streamInfo.save", {
  with: ({ title, categoryId }, { stats }) => ({ Title: title, Category: categoryId === undefined ? undefined : stats.categoryName(categoryId) || "none" }),
});
canBeAsked<{ rule: { name: string } }>("Save a rule", "rules.save", { with: ({ rule }) => ({ Name: rule.name }) });
/** By its number, which a story never says: its name is what the Core has for it. */
canBeAsked<{ id: string }>("Test a rule", "rules.test", {
  with: async ({ id }, world) => ({ Name: (await (await world.client()).request("rules.list", {})).rules.find(({ rule }) => rule.id === id)?.rule.name }),
});
