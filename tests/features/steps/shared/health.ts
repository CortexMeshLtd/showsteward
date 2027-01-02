/** What the health checks find in the whole app, where nothing is found for them (steps/shell/diagnostics.ts has the Core's and the page's). */
import { expect } from "vitest";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");
const FOUND = { passes: "ok", passed: "ok", warns: "degraded", "a warning": "degraded", fails: "failed", "a problem": "failed" } as const;
async function finds(world: World, name: string, how: string): Promise<void> {
  const state = FOUND[how as keyof typeof FOUND];
  if (!state) throw new Error(`A check is one of these, and never "${how}": ${Object.keys(FOUND).join(" · ")}`);
  const client = await world.client();
  await world.time.sees(async () => {
    const { checks } = await client.request("diagnostics.getHealth", {});
    const found = checks.find((one) => one.name.toLowerCase() === name.toLowerCase());
    expect({ name, state: found?.state }, found?.reason ?? checks.map((one) => one.name).join(" · ")).toEqual({ name, state });
  });
}
Then("the check {string} is {string}", finds);
Then("Diagnostics says:", async (world: World, { rows }: Under) => {
  for (const { check = "", "how it is": how = "" } of rows) await finds(world, check, how);
});
