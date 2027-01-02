/** What Diagnostics' checks find: by the name of each, as its page has it. */
import { expect } from "vitest";
import { healthFix } from "../../../../apps/desktop/src/renderer/app-pages/app-pages-format.js";
import type { HealthReport } from "../../../../packages/core/src/diagnostics/index.js";
import { at, When, type Under } from "../../run/steps.js";
import { isWarnedOfMore } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const Core = at("core");

export type State = HealthReport["state"];
/** As the tables have it, and "the check … is …". */
const FOUND: Record<string, State> = {
  passes: "ok",
  passed: "ok",
  "is off": "off",
  closed: "off",
  warns: "degraded",
  "a warning": "degraded",
  fails: "failed",
  "a problem": "failed",
};
export const stateOf = (said: string): State => {
  const state = FOUND[said];
  if (!state) throw new Error(`A check is one of these, and never "${said}": ${Object.keys(FOUND).join(" · ")}`);
  return state;
};
const checks = async (world: World) => (await (await world.client()).request("diagnostics.getHealth", {})).checks;
export async function check(world: World, name: string) {
  const all = await checks(world);
  const it = all.find((one) => one.name.toLowerCase() === name.toLowerCase());
  if (!it) throw new Error(`There is no check "${name}". There are: ${all.map((one) => one.name).join(" · ")}`);
  return it;
}
/** The button its row has on the page. */
const offerOf = async (world: World, name: string): Promise<string> => {
  const obs = await (await world.client()).request("obs.getState", {});
  return healthFix(await check(world, name), obs, null)?.says ?? "";
};
const is = (world: World, name: string, how: string, why = ""): Promise<void> =>
  world.time.sees(async () => {
    const { state, reason, off } = await check(world, name);
    expect({ name, state }, reason).toEqual({ name, state: stateOf(how) });
    if (how === "closed") expect(off).toBe("closed");
    expect(reason).toContain(why);
  });
When("the checks are run", (world: World) => world.does((client) => client.request("diagnostics.getHealth", {})));
Core.Then("the check {string} is {string}", (world: World, name: string, how: string) => is(world, name, how));
Core.Then("the check {string} says {string}", async (world: World, name: string, words: string) => expect((await check(world, name)).reason).toContain(words));
const named = new WeakMap<World, string[]>();
Core.Then("Diagnostics says:", async (world: World, { rows }: Under) => {
  for (const { check: name = "", "how it is": how = "", why, offers } of rows) {
    await is(world, name, how, why);
    if (offers !== undefined) expect({ [name]: await offerOf(world, name) }).toEqual({ [name]: offers });
  }
  named.set(
    world,
    rows.map((row) => row.check!),
  );
});
Core.Then("no other check is a problem or a warning", async (world: World) => {
  const said = await Promise.all(named.get(world)!.map(async (name) => (await check(world, name)).reason));
  expect((await isWarnedOfMore(world)).filter((words) => !said.includes(words))).toEqual([]);
});
