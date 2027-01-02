/** What reaches the sites, the programs and my home, from a rule of mine: and what doesn't. */
import { expect } from "vitest";
import type { Site } from "../../run/at-home.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

// ------------------------------------------------------------ sites

When("{string} answers {string}", async (world: World, address: string, said: string) => (await world.lights.around.site(address)).answers(said));
When("{string} answers {string} after {time}", async (world: World, address: string, said: string, ms: number) =>
  (await world.lights.around.site(address)).answers(said, ms),
);
When("{string} can't be reached", async (world: World, address: string) => void ((await world.lights.around.site(address)).away = true));
Given("{string} sends requests on to {string}", async (world: World, address: string, to: string) => {
  // Both are there, so a request that shouldn't go on would get there.
  await world.lights.around.site(to);
  (await world.lights.around.site(address)).sendsOnTo(to);
});
const gets = async (world: World, address: string): Promise<ReturnType<Site["since"]>> => {
  const site = await world.lights.around.site(address);
  // Longer than one takes to go out.
  await world.time.advance(1_000);
  return site.since();
};
Then("{string} gets {int} request(s)", async (world: World, address: string, times: number) => expect(await gets(world, address)).toHaveLength(times));
Then("{string} gets no request", async (world: World, address: string) => expect(await gets(world, address)).toEqual([]));
/** By what is in its JSON, or by its headers. */
Then("{string} gets the request, with:", async (world: World, address: string, { rows }: Under) => {
  const [got, ...more] = await gets(world, address);
  if (!got || more.length > 0) throw new Error(`${address} gets ${got ? more.length + 1 : "no"} requests`);
  const inBody = (got.body.startsWith("{") ? JSON.parse(got.body) : {}) as Record<string, string>;
  const of = (what: string): string => inBody[what] ?? String(got.headers[what.toLowerCase()] ?? "Nothing");
  expect(rows.map(({ what = "" }) => ({ what, is: of(what) }))).toEqual(rows);
});

// ------------------------------------------------------------ programs

const started = async (world: World, name: string) => {
  await world.time.advance(1_000);
  return world.lights.around.sinceStarted().filter((one) => one.file === name);
};
const running = (world: World, name: string) => {
  const one = world.lights.around.programs.findLast(({ file }) => file === name);
  if (!one) throw new Error(`The program "${name}" hasn't been started`);
  return one;
};
Then("the program {string} is started with {string}", async (world: World, name: string, args: string) =>
  expect((await started(world, name)).map((one) => one.args.join(" "))).toEqual([args]),
);
Then("the program {string} is started in {string}", async (world: World, name: string, folder: string) => {
  const real = await (await world.disk()).at(folder);
  expect((await started(world, name)).map((one) => one.startIn)).toEqual([real]);
});
Then("the program {string} isn't started", async (world: World, name: string) => expect(await started(world, name)).toEqual([]));
Then("the program {string} is still open", (world: World, name: string) => expect(running(world, name).open).toBe(true));
When("the program {string} ends after {time}", async (world: World, name: string, ms: number) => {
  // A second of it went by as the story looked whether it had started.
  await world.time.advance(ms - running(world, name).since());
  running(world, name).ends(0);
  await world.time.settle();
});
When("the program {string} ends with error code {int}", async (world: World, name: string, code: number) => {
  running(world, name).ends(code);
  await world.time.settle();
});
When("the file {string} can't be found", (world: World, name: string) => void world.lights.around.missing.add(name));

// ------------------------------------------------------------ whether a step has done anything

/** What each has reached since I last looked. */
const REACHES: Record<string, (world: World) => Promise<number>> = {
  "Home Assistant": async (world) => (await world.lights.calls()).length,
  "Web request": (world) => world.lights.around.newlyAsked(),
};
const reached = async (world: World, step: string): Promise<number> => {
  const reach = REACHES[step];
  if (!reach) throw new Error(`Say what the step "${step}" reaches`);
  await world.time.advance(1_000);
  return reach(world);
};
Core.Then("the step {string} runs", async (world: World, step: string) => expect(await reached(world, step)).toBeGreaterThan(0));
Core.Then("the step {string} doesn't run", async (world: World, step: string) => expect(await reached(world, step)).toBe(0));
