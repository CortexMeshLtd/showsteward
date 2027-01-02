/** The last moments again, on stream: OBS saves them, and the overlay plays the file. */
import { expect } from "vitest";
import { hasStage } from "../../../../packages/core/src/overlay/layouts.js";
import type { ActionNode, Rule } from "../../../../packages/protocol/src/index.js";
import { buttonWhile, setting } from "../../run/by-name.js";
import { heardNow } from "../../run/hearing.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import type { Person } from "../../run/people.js";
import { at, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { recordings } from "../shared/replays.js";

const Core = at("core");
const Page = at("screen");

aStep(/^Save a replay and play it$/, () => actionStep("obs.replay", { play: true, sound: false }));

const SCREEN = { width: 1920, height: 1080 };
When("OBS records in {string}", (world: World, how: string) => {
  const its = recordings.get(world)!;
  if (how.startsWith(".")) its.ending = how;
  else its.codec = how.toLowerCase();
});
When("I hide {string} in the layout {string}", async (world: World, name: string, called: string) => {
  const client = await world.client();
  const layout = await world.overlay.layoutCalled(called);
  const { layout: now } = await client.request("overlayLayout.get", { layout });
  const widget = now.widgets.find((one) => hasStage([{ ...one, visible: true }], name.toLowerCase()));
  if (!widget) throw new Error(`The layout "${called}" has no "${name}". It has: ${now.widgets.map(({ type, id }) => `${type} ${id}`).join(" · ")}`);
  await client.request("overlayLayout.place", { layout, widgets: [{ id: widget.id, visible: false }] });
  await world.time.settle();
});
When("my overlay isn't open in OBS", async (world: World) => {
  await world.overlay.goesBlank();
  expect(world.overlay.onAir()).toEqual([]);
});
Then("OBS saves a replay", async (world: World) => {
  await world.time.settle();
  expect(world.obs.askedSince().filter(({ requestType }) => requestType === "SaveReplayBuffer")).toHaveLength(1);
});

/** What plays full screen now, and for whose rule. */
const playing = async (world: World) => (await (await world.client()).request("queues.getState", {})).lanes.find(({ id }) => id === "effects")!.running;
const onStream = (world: World) => world.overlay.shows().filter(({ type }) => type === "replay");
/** The two rules run at the same moment, so either's can be first. */
const played = new WeakMap<World, string[]>();
const playsOne = (world: World): Promise<void> =>
  world.time.sees(
    async () => {
      const rules = (await playing(world)).map(({ ruleName }) => ruleName);
      expect(rules).toHaveLength(1);
      expect(played.get(world) ?? []).not.toContain(rules[0]);
      expect(onStream(world)).toHaveLength(1);
      played.set(world, [...(played.get(world) ?? []), ...rules]);
    },
    250,
    5_000,
  );
Core.Then("the replay of one of the two plays on stream", playsOne);
Core.Then("the replay of the other plays on stream", playsOne);
Page.Then("{who}'s follow alert plays in front of the replay", async (world: World, who: Person) => {
  const all = await world.realOverlay.words("Alerts");
  expect(all.map(({ words }) => words).join(" ")).toContain(who.name);
  expect(onStream(world)).toHaveLength(1);
  expect(await world.realOverlay.alertsAreInFront()).toBe(true);
});
/** What the page is given to play each time: the bytes OBS saved. */
Core.Then("it is a recording of its own", async (world: World) => {
  const all = await Promise.all(world.overlay.replays.map(async (address) => (await fetch(address)).text()));
  expect(all.length).toBeGreaterThan(1);
  expect(all.every((one) => one.startsWith("a recording, number "))).toBe(true);
  expect(new Set(all).size).toBe(all.length);
});
Page.Then("the replay OBS just saved fills the screen on stream", async (world: World) => {
  await world.time.sees(() => expect(onStream(world)).toHaveLength(1), 250, 5_000);
  expect(world.overlay.replays).toHaveLength(1);
  // It is wiped in from the left first.
  await world.time.advance(1_000);
  const { width, height } = SCREEN;
  expect((await world.realOverlay.looksLike("video")).map(({ box }) => box)).toEqual([{ left: 0, top: 0, right: width, bottom: height }]);
});
Page.Then('its "Replay" tag says {string}', (world: World, words: string) =>
  world.time.sees(
    async () => {
      const [tag] = await world.realOverlay.looksLike(".card");
      expect(
        tag?.parts
          .map((part) => part.words)
          .join("")
          .replace(/\s+/g, " "),
      ).toBe(`Replay${words}`);
    },
    250,
    5_000,
  ),
);
Page.Then("viewers see my game", async (world: World) => {
  expect(onStream(world)).toEqual([]);
  expect(await world.realOverlay.looksLike("video")).toEqual([]);
});
When("the replay ends", async (world: World) => {
  expect(onStream(world)).toHaveLength(1);
  const { length } = world.overlay.replays;
  await world.time.sees(() => expect(onStream(world).length === 0 || world.overlay.replays.length > length).toBe(true), 250, 60_000);
  await world.time.advance(500);
});
buttonWhile(
  "Skip",
  async (world) => (await playing(world)).length > 0,
  async (world) => (await world.client()).request("queues.skip", { lane: "effects" }),
);

// ------------------------------------------------------------ the step's own switches

const isReplay = (step: ActionNode): boolean => step.type === "action" && step.action === "obs.replay";
const stepsOf = (rule: Rule): ActionNode[] => (rule.actions.type === "sequence" ? rule.actions.steps : [rule.actions]);
const change = async (world: World, name: string, params: Record<string, unknown>): Promise<unknown> => {
  const rule = await world.rules.now(name);
  const steps = stepsOf(rule).map((step) => (step.type === "action" && isReplay(step) ? { ...step, params: { ...step.params, ...params } } : step));
  return (await world.client()).request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps } } });
};
const SOUND = "With its sound (music is lowered while it plays)";
const SWITCHES: Record<string, string> = { "Play it on stream": "play", [SOUND]: "sound" };
When("I turn/turned {switch} {string} for the rule {string}", async (world: World, on: boolean, words: string, name: string) => {
  const key = SWITCHES[words];
  if (key === undefined) throw new Error(`Say what "${words}" is of a rule's step, in steps/obs/replay.ts`);
  await world.does(() => change(world, name, { [key]: on }));
});
const mine = async (world: World): Promise<Rule> => {
  const rule = (await world.rules.all()).find((one) => stepsOf(one).some(isReplay));
  if (!rule) throw new Error("No rule of mine plays a replay");
  return rule;
};
setting(SOUND, {
  get: async (world) => (stepsOf(await mine(world)).some((step) => step.type === "action" && step.params.sound === true) ? "on" : "off"),
  set: async (world, to) => change(world, (await mine(world)).name, { sound: to === "on" }),
});

/** Of the music: the replay is heard as well. */
const loudness = async (world: World): Promise<number[]> =>
  (await heardNow(world, "viewers")).filter(({ name }) => name === world.music.viewersHear().song).map(({ loud }) => loud);
Core.Then("the music is lowered", async (world: World) => {
  await world.time.sees(() => expect(onStream(world)).toHaveLength(1), 100, 3_000);
  await world.time.advance(1_000);
  const [loud, ...more] = await loudness(world);
  expect(more).toEqual([]);
  expect(loud).toBeGreaterThan(0);
  expect(loud).toBeLessThan(45);
});
