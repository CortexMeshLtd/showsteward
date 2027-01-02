/** Profiles: more than one set-up of mine, which is in use, and what each of them holds. */
import { expect } from "vitest";
import { PROFILE_AREAS, SHARED_AREAS, type ProfilesSettings } from "../../../../packages/protocol/src/index.js";
import { beforeWhen, Given, Then, at, type Under } from "../../run/steps.js";
import { alsoTold, isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { addsSound } from "../shared/alerts.js";
import { find, haveProfile, profileCalled, state, uses } from "../shared/profiles.js";
import { animationCalled } from "../shared/rewards.js";
import { themeOfMine } from "../shared/themes.js";

const Core = at("core");

alsoTold(async (world) => [(await state(world)).notice]);

// ------------------------------------------------------------ having them

Given("I have {int} profiles", async (world: World, count: number) => {
  const names = ["Main", "Charity weekend", ...Array.from({ length: count }, (_, i) => `Profile ${i + 3}`)].slice(0, count);
  for (const name of names) await haveProfile(world, name);
  expect((await state(world)).profiles).toHaveLength(count);
});

// ------------------------------------------------------------ what I do with them

/** The one the story then has in use says so itself. */
Given("the profile {string} has the theme {string}", async (world: World, name: string, theme: string) => {
  await haveProfile(world, name);
  await uses(world, (await profileCalled(world, name)).id);
  const its = await themeOfMine(world, theme);
  await world.puts((client) => client.request("overlayTheme.use", { theme: its }));
});
Core.When("I make the profile {string}", (world: World, name: string) => world.does((client) => client.request("profiles.create", { name })));
Core.When("I rename the profile {string} to {string}", async (world: World, name: string, to: string) => {
  const { id } = await profileCalled(world, name);
  await world.does((client) => client.request("profiles.rename", { id, name: to }));
});
Core.When("I delete the profile {string}", async (world: World, name: string) => {
  const { id } = await profileCalled(world, name);
  await world.does((client) => client.request("profiles.remove", { id }));
});
Core.When("ShowSteward crashes before it has finished", async (world: World) => {
  const { switching } = await world.keeps<ProfilesSettings>("profiles");
  if (!switching) throw new Error("It had finished already, or hadn't begun");
  await world.crash();
});

// ------------------------------------------------------------ what there is

Core.Then("the question says {string}", async (world: World, words: string) => {
  const said = (await isAsked(world)).map(({ asks, why = "" }) => `${asks} ${why}`);
  if (!said.some((one) => one.includes(words))) throw new Error(`The question says: ${said.join(" · ") || "nothing"}`);
});
Then("there is a profile {string}", profileCalled);
Then("there is no profile {string}", async (world: World, name: string) => expect((await state(world)).profiles.map((one) => one.name)).not.toContain(name));
Then("I have {int} profiles", async (world: World, count: number) => expect((await state(world)).profiles).toHaveLength(count));
Then("the profile {string} is in use", async (world: World, name: string) => {
  await world.time.settle();
  expect((await state(world)).profiles.filter(({ inUse }) => inUse).map((one) => one.name)).toEqual([name]);
});

type SetUp = Record<string, unknown>;
/** Counted by itself while I do nothing, or for this one address only: nothing of these is set by me. */
const BY_ITSELF: Record<string, (value: never) => unknown> = {
  // A scene with the layout that every scene has is as one that isn't there: it learns those from OBS.
  "overlay-layout": ({ nextNumber: _next, ...layout }: { nextNumber?: number; scenes: { layout: string }[]; defaultLayout: string }) => ({
    ...layout,
    scenes: layout.scenes.filter((scene) => scene.layout !== layout.defaultLayout),
  }),
};
const asKept = (area: string, value: unknown): unknown => (BY_ITSELF[area] ? BY_ITSELF[area](value as never) : value);
/** What is set in a profile, part by part, in use or not. */
export async function setUpOf(world: World, name: string): Promise<SetUp> {
  await world.time.settle();
  const { id, inUse } = await profileCalled(world, name);
  const client = await world.client();
  // What a profile not in use holds is on no page: it is only kept.
  const stored = inUse ? null : (await world.keeps<ProfilesSettings>("profiles")).stored[id];
  if (!inUse && !stored) throw new Error(`Nothing is kept of the profile "${name}"`);
  const entries = [];
  for (const area of PROFILE_AREAS) {
    const value = stored ? stored[area]?.data : (await client.request("settings.get", { area })).value;
    entries.push([area, asKept(area, value)]);
  }
  return Object.fromEntries(entries) as SetUp;
}
const sameSetUp = (now: SetUp, was: SetUp, name: string): void => {
  for (const area of PROFILE_AREAS) expect(now[area], `the ${area} of "${name}"`).toEqual(was[area]);
};

/** Each as it was when the last When began. */
const asLeft = new WeakMap<World, Map<string, SetUp>>();
const looksAt = async (world: World, name: string): Promise<void> => {
  if (!(await find(world, name))) return;
  asLeft.set(world, (asLeft.get(world) ?? new Map<string, SetUp>()).set(name, await setUpOf(world, name)));
};
beforeWhen(/^the profile "(.*)" is as I left it$/, looksAt);
beforeWhen(/^my alerts, commands and overlay are those of "(.*)"$/, looksAt);
const left = (world: World, name: string): SetUp => {
  const was = asLeft.get(world)?.get(name);
  if (!was) throw new Error(`Nothing before this says how I left the profile "${name}"`);
  return was;
};
Then("the profile {string} is as I left it", async (world: World, name: string) => sameSetUp(await setUpOf(world, name), left(world, name), name));
Then("my alerts, commands and overlay are those of {string}", async (world: World, name: string) => {
  const { inUse } = await profileCalled(world, name);
  expect(inUse).toBe(true);
  sameSetUp(await setUpOf(world, name), left(world, name), name);
});
Then("the profile {string} has no counter {string}", async (world: World, name: string, counter: string) => {
  const { counters } = (await setUpOf(world, name)).counters as { counters: { name: string }[] };
  expect(counters.map((one) => one.name)).not.toContain(counter);
});

// ------------------------------------------------------------ what they share

/** Of mine, whichever profile is in use, and how it comes to be there. */
const SHARED: Record<string, { areas: string[]; have: (world: World) => Promise<unknown> }> = {
  "my Twitch sign-in": { areas: ["twitch"], have: (world) => world.onTwitch.isSignedIn() },
  "my music": { areas: ["music", "music-library"], have: (world) => world.music.have([{ title: "A song of mine", folder: "My music" }]) },
  "my chat filters": {
    areas: ["chat-filters"],
    have: async (world) => {
      const client = await world.client();
      const { settings } = await client.request("chatFilters.get", {});
      await client.request("chatFilters.save", { links: { on: !settings.links.on } });
    },
  },
};
const sharedOf = new WeakMap<World, string[]>();
const shared = async (world: World): Promise<SetUp> => {
  await world.time.settle();
  const client = await world.client();
  const areas = sharedOf.get(world)!;
  const values: SetUp = {};
  for (const area of areas) values[area] = (await client.request("settings.get", { area })).value;
  return { ...values, "signed in as": await world.onTwitch.signedInAs() };
};
Given("these are shared by every profile:", async (world: World, { rows }: Under) => {
  const areas = [];
  for (const { what = "" } of rows) {
    const one = SHARED[what];
    if (!one) throw new Error(`Say how I come to have "${what}", in steps/shell/profiles.ts. There are: ${Object.keys(SHARED).join(" · ")}`);
    await one.have(world);
    areas.push(...one.areas);
  }
  expect(areas.filter((area) => !SHARED_AREAS.includes(area))).toEqual([]);
  sharedOf.set(world, areas);
  await world.time.settle();
});
const sharedBefore = new WeakMap<World, SetUp>();
beforeWhen(/^what every profile shares is as I left it$/, async (world) => void sharedBefore.set(world, await shared(world)));
Then("what every profile shares is as I left it", async (world: World) => expect(await shared(world)).toEqual(sharedBefore.get(world)));

// ------------------------------------------------------------ what only another one uses

/** By a command of its own. The answer: how its page has it. */
const USED: Record<string, (world: World, name: string) => Promise<string>> = {
  sound: async (world, name) => (await addsSound(world, name), "Sound"),
  animation: async (world, name) => (await animationCalled(world, name), "Animation"),
};
Given("only the profile {string} uses:", async (world: World, name: string, { rows }: Under) => {
  const used = (await state(world)).inUse;
  await uses(world, (await profileCalled(world, name)).id);
  for (const row of rows) {
    const [, kind = "", its = ""] = /^the (sound|animation) (.+)$/.exec(row.what ?? "") ?? [];
    const [, command] = /^the command (!\w+)$/.exec(row.in ?? "") ?? [];
    if (!command || !USED[kind]) throw new Error(`Say how a profile uses "${row.what}" in "${row.in}", in steps/shell/profiles.ts`);
    await world.commands.have(command, [{ what: await USED[kind](world, its), is: its }]);
  }
  await uses(world, used);
});
Then("I am told that {string} uses it", (world: World, name: string) => {
  if (!world.answered.some((said) => said.includes(name))) throw new Error(`I am told: ${world.answered.join(" · ") || "nothing"}`);
});

Core.When("I delete the animation {string}", async (world: World, name: string) => {
  const id = await animationCalled(world, name);
  await world.does((client) => client.request("animations.remove", { id }));
});
