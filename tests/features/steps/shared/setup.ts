/** Setup: going to its pages, how far I have got, putting it off, and what it asks about. What a step sets up is its own part's. */
import { expect } from "vitest";
import { FEATURE_GROUPS, FEATURES, SETUP_STEP_WORDS, SETUP_STEPS, STEP_FEATURES, type SetupStep } from "../../../../packages/protocol/src/index.js";
import { countedSteps } from "../../../../apps/desktop/src/renderer/setup/setup-facts.js";
import { cardsChanged, cardsShown, entryOf, studioMenu } from "../../../../apps/desktop/src/renderer/studio/features-format.js";
import { minimumSize } from "../../../../apps/desktop/src/window/main-window.js";
import { aSwitch, button } from "../../run/by-name.js";
import { goInSetup, setupPageCalled, setupState } from "../../run/setup-pages.js";
import { at, Given, shape, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const Page = at("screen");

const STEP = SETUP_STEPS.map((step) => SETUP_STEP_WORDS[step]).join("|");
const stepCalled = (name: string): SetupStep => {
  const step = SETUP_STEPS.find((one) => SETUP_STEP_WORDS[one] === name);
  if (!step) throw new Error(`Setup has no step "${name}". It has: ${STEP.replaceAll("|", " · ")}`);
  return step;
};
const namesIn = (list: string): SetupStep[] => (list === "none" ? [] : list.split(/, | and /).map(stepCalled));
shape("setupStep", new RegExp(STEP), stepCalled);
// "Alerts and Commands"
shape("setupSteps", new RegExp(`(?:${STEP})(?:(?:, | and )(?:${STEP}))*`), namesIn);

const counted = async (world: World): Promise<readonly SetupStep[]> => countedSteps((await setupState(world)).leftOut);
/** As Continue and "Skip this step" on a step's last page do. */
async function marks(world: World, steps: readonly SetupStep[], as: "done" | "skipped"): Promise<void> {
  const client = await world.client();
  for (const step of steps) await client.request("setup.mark", { step, as });
  await world.time.settle();
}
const hasStatus = async (world: World, status: "open" | "later" | "finished"): Promise<void> => {
  await (await world.client()).request("setup.setStatus", { status });
  await world.time.settle();
};

// ------------------------------------------------------------ its pages

Page.Given("I am on {string} in setup", goInSetup);
for (const words of ["I open {string} in setup", "I come to {string} in setup"]) Page.When(words, goInSetup);
for (const words of ["I come to the Finish page", "I have come to the Finish page"]) Page.When(words, (world: World) => goInSetup(world, "Finish"));
Page.Given("setup is open on its {setupStep} step", (world: World, step: SetupStep) => goInSetup(world, SETUP_STEP_WORDS[step]));
Page.When("I open setup", (world: World) => goInSetup(world, "Welcome back"));
Page.When("I close setup", (world: World) => world.windows.shut("dashboard"));
Page.When("setup is {int} by {int}", async (world: World, width: number, height: number) => (await world.windows.show("dashboard")).size(width, height));
Page.When("setup is as small as it goes", async (world: World) =>
  (await world.windows.show("dashboard")).size(minimumSize("dashboard").width, minimumSize("dashboard").height),
);

for (const word of ["Given", "When"] as const) {
  Page[word]("setup is at {string}", goInSetup);
  // I have been through everything before it.
  Core[word]("setup is at {string}", async (world: World, name: string) => {
    const { step } = setupPageCalled(name);
    const before = await counted(world);
    await marks(world, step === "finish" ? before : before.slice(0, step ? before.indexOf(step) : 0), "done");
  });
}
Page.Then("setup is at {string}", async (world: World, name: string) => {
  const place = await world.windows.front().setupPlace();
  if (!place) throw new Error("Setup isn't open");
  expect(place).toContain(name);
});
Core.Then("setup is at {string}", async (world: World, name: string) => {
  const { next } = await setupState(world);
  expect(next && SETUP_STEP_WORDS[next]).toBe(SETUP_STEP_WORDS[setupPageCalled(name).step!]);
});
Page.Then("setup {is} open", async (world: World, is: boolean) => {
  const screen = world.windows.at("dashboard") ?? (await world.windows.show("dashboard"));
  expect((await screen.setupPlace()) !== null).toBe(is);
});
Core.Then("setup {is} open", async (world: World, is: boolean) => expect(["new", "open"].includes((await setupState(world)).status)).toBe(is));
Page.Then("setup opens in the dashboard", async (world: World) => {
  if (!(await world.windows.at("dashboard")?.setupPlace())) throw new Error("Setup isn't open in the dashboard's window");
});

// ------------------------------------------------------------ how far I have got

When("I have done the {setupSteps} step(s)", (world: World, steps: SetupStep[]) => marks(world, steps, "done"));
When("I finish/finished the {setupSteps} step(s)", (world: World, steps: SetupStep[]) => marks(world, steps, "done"));
When("I skip/skipped the {setupSteps} step(s)", (world: World, steps: SetupStep[]) => marks(world, steps, "skipped"));
When("I skip every step of setup", async (world: World) => marks(world, await counted(world), "skipped"));
Given("these steps of setup are left: {string}", async (world: World, list: string) => {
  const left = namesIn(list);
  await marks(
    world,
    (await counted(world)).filter((step) => !left.includes(step)),
    "done",
  );
});
/** The first so many of all there are. */
async function hasDone(world: World, done: number, of: number): Promise<void> {
  const all = await counted(world);
  expect(all, "the steps setup asks about").toHaveLength(of);
  await marks(world, all.slice(0, done), "done");
}
Given("{int} of the {int} steps of setup are done", hasDone);
Given("I put setup off with {int} of the {int} steps done", async (world: World, done: number, of: number) => {
  await hasDone(world, done, of);
  await hasStatus(world, "later");
});
/** By somebody who has been through all of it. */
Given("setup is finished", async (world: World) => marks(world, [...(await counted(world)), "finish"], "done"));
Given("setup isn't finished", (world: World) => hasStatus(world, "open"));
Then("setup {is} finished", async (world: World, is: boolean) => expect((await setupState(world)).status === "finished").toBe(is));
When("I finish/finished setup", (world: World) => marks(world, ["finish"], "done"));
Core.When("I start setup again", (world: World) => world.does((client) => client.request("setup.restart", {})));
aSwitch(
  "Show what another app is playing",
  async (client) => (await client.request("otherApps.get", {})).on,
  (client, on) => client.request("otherApps.set", { on }),
);
button("Skip setup for now", async (world) => (await world.client()).request("setup.setStatus", { status: "later" }));
button("Open the dashboard", async (world) => (await world.client()).request("setup.mark", { step: "finish", as: "done" }));

for (const words of ["the {setupStep} step {is} done", "the {setupStep} step of setup {is} finished"])
  Then(words, async (world: World, step: SetupStep, is: boolean) => expect((await setupState(world)).steps[step] === "done").toBe(is));
Then("the {setupStep} step of setup is not finished", async (world: World, step: SetupStep) => expect((await setupState(world)).steps[step]).not.toBe("done"));
const IS = { done: "done", skipped: "can be done later", todo: "to do" };
Then("the steps of setup are:", async (world: World, { rows }: Under) => {
  const { steps, next } = await setupState(world);
  const now = rows.map(({ step: name = "" }) => {
    const step = stepCalled(name);
    return { step: name, is: step === next ? "the next" : IS[steps[step]] };
  });
  expect(now).toEqual(rows);
});

// ------------------------------------------------------------ what I would like, and my menu

Core.When("I choose in setup:", async (world: World, { rows }: Under) => {
  const pressed = new Map(
    rows.map(({ card = "", switched }) => {
      const group = FEATURE_GROUPS.find(({ name }) => name === card) ?? FEATURE_GROUPS.find(({ name }) => name.startsWith(card));
      if (!group) throw new Error(`Setup has no card "${card}". It has: ${FEATURE_GROUPS.map(({ name }) => name).join(" · ")}`);
      return [group.id, switched === "on"];
    }),
  );
  await world.does(async (client) => {
    const { shown } = await client.request("features.get", {});
    return client.request("features.set", cardsChanged(cardsShown(shown), pressed));
  });
});
/** On and off as the switch of its row on the Features page does it. */
export const inMenu = async (world: World, name: string, is: boolean): Promise<void> => {
  // Donations come in on the Integrations page.
  const feature = name === "Donations" ? "integrations" : FEATURES.find((id) => entryOf(id).label === name);
  if (!feature) throw new Error(`"${name}" is no page that can be left out of my menu. There are: ${FEATURES.map((id) => entryOf(id).label).join(" · ")}`);
  await world.puts((client) => client.request("features.set", is ? { show: [feature], hide: [] } : { show: [], hide: [feature] }));
};
Given("{string} {is} in my menu", inMenu);
Core.When("I take {string} out of my menu", (world: World, name: string) => inMenu(world, name, false));
Then("setup asks about {string}", async (world: World, steps: string) =>
  expect((await counted(world)).map((step) => SETUP_STEP_WORDS[step]).join(", ")).toBe(steps),
);
/** As the Studio shows it, when it is open, or would. */
const menu = async (world: World): Promise<{ group: string; pages: string[] }[]> => {
  await world.time.settle();
  const studio = world.windows.at("studio");
  if (studio) return studio.studioMenu();
  const { shown } = await (await world.client()).request("features.get", {});
  return studioMenu(shown).map(({ group, entries }) => ({ group, pages: entries.map(({ label }) => label) }));
};
const pagesOf = async (world: World): Promise<string[]> => (await menu(world)).flatMap(({ pages }) => pages);
Then("my menu has {int} pages", async (world: World, count: number) => expect(await pagesOf(world)).toHaveLength(count));
/** A page, or a whole group of them. */
Then("{string} {is} in my menu", async (world: World, name: string, is: boolean) => {
  const now = (await menu(world)).flatMap(({ group, pages }) => [group, ...pages]);
  // Whatever is looked for, there is a menu to look in.
  expect(now).toContain("Home");
  expect({ name, in: now.includes(name) }).toEqual({ name, in: is });
});
Then("these are in my menu:", async (world: World, { rows }: Under) => {
  const names = rows.map(({ page = "" }) => page);
  const now = await pagesOf(world);
  expect(names.filter((name) => now.includes(name))).toEqual(names);
});

// ------------------------------------------------------------ setup as an earlier version left it

/** The question about chat came later: what was kept of setup until then says nothing about it. */
const without = (upTo: SetupStep | null): Record<string, string> =>
  Object.fromEntries(
    SETUP_STEPS.filter((step) => step !== "family").map((step) => [
      step,
      upTo === null || SETUP_STEPS.indexOf(step) < SETUP_STEPS.indexOf(upTo) ? "done" : "todo",
    ]),
  );
Given("I finished setup in a version without the question", (world: World) => world.older("setup", 1, { status: "finished", steps: without(null) }));
Given("I had got to {string} in setup in a version without the question", async (world: World, name: string) => {
  // Setup asks it only of somebody who has picked it.
  const feature = STEP_FEATURES[stepCalled(name)];
  if (feature) await world.puts((client) => client.request("features.set", { show: [feature], hide: [] }));
  world.older("setup", 1, { status: "open", steps: without(stepCalled(name)) });
});
When("I start the version of ShowSteward that asks it", async (world: World) => {
  // The one that asks it has run until now, and is put back to what the other left.
  await world.core();
  await world.startShowSteward();
});
