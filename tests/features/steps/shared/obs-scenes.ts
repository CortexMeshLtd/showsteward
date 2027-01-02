/** What OBS's scenes hold, and where each source is in them; what I add, move and take out there myself; and OBS when it doesn't do as it is asked. */
import { expect } from "vitest";
import type { Box } from "../../run/obs-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Something I do there, and ShowSteward has had the time to see it. */
const does = async (world: World, action: (obs: World["obs"]["it"]) => unknown): Promise<void> => {
  await world.obs.does(action);
  await world.time.advance(3_000);
};
/** A source a story calls by what it is ("the overlay", "a text"), in the scene it was made for. Whatever it doesn't know is a source's own name. */
type Called = (world: World, name: string, scene: string) => string | undefined;
const otherNames: Called[] = [];
export const alsoCalled = (called: Called): void => void otherNames.push(called);
const nameOf = (world: World, name: string, scene: string): string => {
  for (const called of otherNames) {
    const found = called(world, name, scene);
    if (found !== undefined) return found;
  }
  return name;
};

const PLACES = ["Across", "Down", "Width", "Height"] as const;
const boxIn = (row: Record<string, string>): Partial<Box> =>
  Object.fromEntries(PLACES.flatMap((side): [string, number][] => (row[side] ? [[side, Number(row[side])]] : [])));

const inWords = (all: readonly Record<string, string>[]): string => all.map((row) => `\n  ${Object.values(row).join(" | ")}`).join("") || " nothing";
/** From the front to the back, exactly these. */
Given("the scene {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.obs.hasScene(name);
  const its = rows.map((row) => ({ source: nameOf(world, row.source ?? "", name), box: boxIn(row) }));
  await does(world, (obs) => {
    const more = world.obs.scene(name).items.filter(({ sourceName }) => !its.some(({ source }) => source === sourceName));
    if (more.length > 0) throw new Error(`"${name}" has more in it than the story says: ${more.map(({ sourceName }) => sourceName).join(" · ")}`);
    for (const { source, box } of its) {
      if (!world.obs.scene(name).items.some(({ sourceName }) => sourceName === source)) obs.addSource(name, source);
      if (!obs.scenes.some((scene) => scene.name === source)) world.obs.mine(source);
      if (Object.keys(box).length > 0)
        world.obs.places(
          world.obs.scene(name).items.find(({ sourceName }) => sourceName === source)!,
          box,
        );
    }
    const scene = world.obs.scene(name);
    const depth = (source: string): number => its.findIndex((one) => one.source === source);
    scene.items.sort((a, b) => depth(b.sourceName) - depth(a.sourceName));
  });
});
Then("the scene {string} has:", async (world: World, name: string, { rows }: Under) => {
  const sides = PLACES.filter((side) => rows.some((row) => side in row));
  const look = (): void => {
    const now = [...world.obs.scene(name).items].reverse().map((item) => {
      const box = world.obs.boxOf(item);
      return { source: item.sourceName, ...Object.fromEntries(sides.map((side) => [side, String(box[side])])) };
    });
    const wanted = rows.map((row) => ({ ...row, source: nameOf(world, row.source ?? "", name) }));
    if (inWords(now) !== inWords(wanted)) throw new Error(`"${name}" has, from the front:${inWords(now)}\nand not:${inWords(wanted)}`);
  };
  await world.time.sees(look, 500, 5_000);
  // And it stays so.
  await world.time.advance(3_000);
  look();
});
Then("there is no scene {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(world.obs.it.scenes.map((scene) => scene.name)).not.toContain(name);
});

When("I add/added the source {string} to the scene {string}", async (world: World, source: string, name: string) => {
  world.obs.scene(name);
  // One that is only a name in a scene so far is the same one in both.
  if (world.obs.it.scenes.some(({ items }) => items.some(({ sourceName }) => sourceName === source))) world.obs.mine(source);
  await does(world, (obs) => obs.addSource(name, nameOf(world, source, name)));
});
When("I delete/deleted the source {string} from the scene {string}", async (world: World, source: string, name: string) => {
  const its = nameOf(world, source, name);
  if (!world.obs.scene(name).items.some(({ sourceName }) => sourceName === its)) throw new Error(`"${name}" has no "${source}" to delete`);
  await does(world, (obs) => obs.removeSceneItem(name, its));
});
When("I rename/renamed the source {string} to {string} in OBS", (world: World, source: string, to: string) => {
  world.obs.source(source);
  return does(world, (obs) => obs.renameInput(source, to));
});
When("I hide {string} in the scene {string} in OBS", (world: World, source: string, name: string) => {
  expect(isDrawn(world, source, name)).toBe(true);
  return does(world, (obs) => obs.setItemShown(name, source, false));
});

const isDrawn = (world: World, source: string, name: string): boolean => {
  const item = world.obs.scene(name).items.find(({ sourceName }) => sourceName === source);
  if (!item) throw new Error(`"${name}" has no "${source}" in it at all`);
  return item.enabled;
};
for (const [words, drawn] of [
  ["OBS shows {string} in the scene {string}", true],
  ["OBS doesn't show {string} in the scene {string}", false],
] as const)
  Then(words, async (world: World, source: string, name: string) => {
    // Longer than ShowSteward leaves between a game that is picked and what OBS draws.
    await world.time.advance(5_000);
    expect({ [source]: isDrawn(world, source, name) }).toEqual({ [source]: drawn });
  });

/** One source, in however many scenes: a second one of the same name can't be, so one made beside it has a number after it. */
Then("OBS has {int} source(s) {string}", async (world: World, count: number, name: string) => {
  await world.time.settle();
  const all = world.obs.it.inputs.map((input) => input.name).filter((one) => one === name || (one.startsWith(`${name} (`) && one.endsWith(")")));
  if (all.length !== count) throw new Error(`OBS has ${all.length} of "${name}". It has: ${world.obs.it.inputs.map((input) => input.name).join(" · ")}`);
});
Then("there is no source {string} in OBS", async (world: World, name: string) => {
  await world.time.settle();
  expect(world.obs.it.inputs.map((input) => input.name)).not.toContain(name);
});

const slider = (world: World, source: string): number => Math.round((world.obs.source(source).volumeMul ?? 1) * 100);
When("the source {string} is at {int} in OBS", async (world: World, source: string, at: number) => {
  world.obs.source(source);
  await does(world, (obs) => obs.setVolume(source, 20 * Math.log10(at / 100)));
});
Then("the source {string} is at {int} in OBS", async (world: World, source: string, at: number) => {
  // One follows another a moment later.
  await world.time.advance(3_000);
  expect({ [source]: slider(world, source) }).toEqual({ [source]: at });
});
/** By the name OBS gives a filter that is new. */
const FILTERS: Record<string, string> = { "Colour Correction": "color_filter_v2", "Noise Suppression": "noise_suppress_filter_v2", Gain: "gain_filter" };
Given("the source {string} has the filter {string}", async (world: World, source: string, name: string) => {
  const kind = FILTERS[name];
  if (!kind) throw new Error(`Say what kind of filter "${name}" is, in steps/shared/obs-scenes.ts`);
  await does(world, () => (world.obs.mine(source).filters ??= []).push({ name, kind, enabled: true, settings: {} }));
});
Then("the source {string} has the filter {string}", async (world: World, source: string, name: string) => {
  await world.time.settle();
  expect((world.obs.source(source).filters ?? []).map((filter) => filter.name)).toContain(name);
});

// ------------------------------------------------------------ OBS doesn't do as it is asked

When("OBS refuses, as {string}", async (world: World, why: string) => {
  if (!/not ready/.test(why)) throw new Error(`Say how OBS refuses everything, as "${why}", in steps/shared/obs-scenes.ts`);
  await world.obs.does((obs) => obs.refuseNotReady(true));
});
/** It goes on by itself, and what it shows with it. */
When("OBS can't be reached", (world: World) => world.obs.losesTouch());
When("OBS crashes", (world: World) =>
  world.obs.does((obs) => {
    obs.running = false;
    obs.drop();
  }),
);
