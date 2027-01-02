/** ShowSteward Mix in OBS, my own sources that it stands in for, and the program that mixes: how each stops, and is there again. */
import { expect } from "vitest";
import { musicWarnings } from "../../../../apps/desktop/src/renderer/dashboard/music-format.js";
import { press } from "../../run/by-name.js";
import { MIX } from "../../run/mixer-world.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { alertsIn, said } from "../shared/alerts.js";
import { mixerIs, mixerNow } from "../shared/mixer.js";

/** The dashboard asks whether the music is to be in a scene I add. */
alsoAsked(async (world) =>
  musicWarnings(await (await world.client()).request("music.getRouting", {}), await world.music.state())
    .filter(({ code }) => code === "music-new-scene")
    .map(({ title }) => ({ asks: title, answers: {} })),
);

/** Something I do there, and ShowSteward has had the time to see it. */
const does = async (world: World, action: (obs: World["obs"]["it"]) => unknown): Promise<void> => {
  await world.obs.does(action);
  await world.time.advance(3_000);
};

// ------------------------------------------------------------ my own sources

Given("the mixer stands in for these in OBS:", async (world: World, { rows }: Under) => {
  if (!world.mixer.isThere) await mixerIs(world, true);
  await world.time.sees(() => {
    for (const { source = "" } of rows) expect({ [source]: world.obs.source(source).muted }).toEqual({ [source]: true });
  });
});
Given("OBS refuses to unmute {string}", (world: World, name: string) => {
  const { uuid } = world.obs.source(name);
  world.obs.unsaid = ({ requestType, requestData = {} }) =>
    requestType === "SetInputMute" &&
    requestData.inputMuted === false &&
    [requestData.inputName, requestData.inputUuid].some((one) => one === name || one === uuid);
});
Given("the scene collection {string} has its own microphone {string}", (world: World, collection: string, name: string) => {
  const scenes = world.obs.it.scenes.map((scene) => scene.name);
  world.obs.hasCollection(collection, scenes, [{ name, uuid: `${name} in ${collection}`, kind: "wasapi_input_capture", muted: false, active: true }]);
});
Then("the source {string} is muted in OBS before the mixer is heard", async (world: World, name: string) => {
  await world.time.sees(() => expect(world.mixer.mutedAsHeard, "what was muted in OBS as the mixer was heard").not.toBeNull());
  expect([...world.mixer.mutedAsHeard!]).toContain(name);
});
Then("the source {string} isn't muted in OBS before the mixer stops", async (world: World, name: string) => {
  await world.time.settle();
  expect(world.mixer.mutedAsStopped, "what was muted in OBS as the mixer stopped").not.toBeNull();
  expect([...world.mixer.mutedAsStopped!]).not.toContain(name);
});

/** It is in every other one, and I said "Not in this scene" of this. */
Given("I keep the music out of the scene {string}", async (world: World, scene: string) => {
  await world.obs.opens();
  await world.obs.hasScene(scene);
  await world.music.isIn(world.obs.it.scenes.flatMap(({ name }) => (name === scene ? [] : [name])));
  await world.puts((client) => client.request("music.leaveOutScene", { scene }));
});

/** What was put in to try it is out again. */
const scenes = ({ obs }: World): unknown =>
  obs.it.scenes.map(({ name, items }) => ({ name, sources: items.map(({ sourceName, enabled }) => ({ sourceName, enabled })) }));
const scenesBefore = new WeakMap<World, unknown>();
beforeWhen(/^my scenes in OBS are as they were$/, (world) => {
  scenesBefore.set(world, scenes(world));
  return Promise.resolve();
});
Then("my scenes in OBS are as they were", async (world: World) => {
  await world.time.advance(5_000);
  expect(scenes(world)).toEqual(scenesBefore.get(world));
  expect(world.obs.it.inputs.filter(({ muted }) => muted)).toEqual([]);
});
aStep(/^(Mute|Unmute) "([^"]+)"$/, (_world, does, input) => actionStep("obs.set-muted", { input, muted: does === "Mute" }));

// ------------------------------------------------------------ the mix's own source

const scenesWithIt = ({ obs }: World): string[] =>
  obs.it.scenes.filter(({ items }) => items.some(({ sourceName }) => sourceName === MIX)).map(({ name }) => name);
const isInAll = (world: World): Promise<void> =>
  world.time.sees(() => expect(scenesWithIt(world)).toEqual(world.obs.it.scenes.map(({ name }) => name)), 250, 5_000);
Then("ShowSteward Mix is in every scene", isInAll);
Then("ShowSteward Mix is in {string}", (world: World, scene: string) => world.time.sees(() => expect(scenesWithIt(world)).toContain(scene), 250, 5_000));
Then("ShowSteward Mix is in none of my scenes", async (world: World) => {
  await world.time.advance(3_000);
  expect(scenesWithIt(world)).toEqual([]);
});
const deletes = (world: World, scenes: readonly string[]): Promise<void> => {
  expect(scenesWithIt(world)).toEqual(expect.arrayContaining([...scenes]));
  return does(world, (obs) => {
    for (const scene of scenes) obs.removeSceneItem(scene, MIX);
  });
};
When("I delete ShowSteward Mix from {string} in OBS", (world: World, scene: string) => deletes(world, [scene]));
When("I delete ShowSteward Mix from every scene in OBS", (world: World) => deletes(world, scenesWithIt(world)));
Then("these are in {string}:", (world: World, scene: string, { rows }: Under) =>
  world.time.sees(
    () => expect(world.obs.scene(scene).items.map(({ sourceName }) => sourceName)).toEqual(expect.arrayContaining(rows.map(({ source }) => source))),
    250,
    5_000,
  ),
);
Then("nothing changes in the scene {string}", async (world: World, scene: string) => {
  await world.time.advance(3_000);
  const before = world.obs.asTheyWere.find(({ name }) => name === scene);
  expect(world.obs.scene(scene).items).toEqual(before?.items);
});
When("I mute ShowSteward Mix in OBS", (world: World) => does(world, (obs) => obs.setMuted(MIX, true)));
/** As far down as OBS's slider goes. */
When("I turn ShowSteward Mix all the way down in OBS", (world: World) => does(world, (obs) => obs.setVolume(MIX, -100)));
When("ShowSteward Mix can be heard again in OBS", (world: World) =>
  does(world, (obs) => {
    const { muted, volumeMul = 1 } = world.obs.source(MIX);
    if (muted) obs.setMuted(MIX, false);
    if (volumeMul < 1) obs.setVolume(MIX, 0);
  }),
);
const why = async (world: World): Promise<string | null> => (await mixerNow(world)).why;
Then("the mixer says:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect(await why(world)).toBe(rows.map(({ words }) => words).join("\n"));
});
Then("the mixer says nothing", async (world: World) => {
  await world.time.settle();
  expect(await why(world)).toBeNull();
});

// ------------------------------------------------------------ OBS's browser

Given("OBS never loads ShowSteward Mix", async (world: World) => {
  await world.mixer.comes();
  world.mixer.neverLoads();
});
When("OBS loads ShowSteward Mix", async (world: World) => {
  await world.time.sees(() => expect(world.mixer.source(), "ShowSteward Mix in OBS").not.toBeNull(), 100, 10_000);
  world.mixer.loads();
  await world.time.sees(() => expect(world.mixer.now()?.pages() ?? 0, "its page").toBeGreaterThan(0), 100, 5_000);
  await world.moment();
});
When("OBS unloads ShowSteward Mix", async (world: World) => {
  expect(world.mixer.now()?.pages()).toBeGreaterThan(0);
  world.mixer.unloads();
  await world.time.settle();
});
/** The button in the source's own settings: "Refresh cache of current page". */
Then("ShowSteward asks OBS to load ShowSteward Mix again", (world: World) =>
  world.time.sees(() => expect(world.mixer.source()?.pressed ?? []).toContain("refreshnocache"), 250, 5_000),
);
Then("the mixer is silent", async (world: World) => {
  await world.time.settle();
  // It runs, and nothing leaves it.
  expect(world.mixer.now(), "the program that mixes").not.toBeNull();
  expect(world.mixer.reachesViewers() && world.mixer.told()?.channels.some(({ heard }) => heard)).toBe(false);
});

// ------------------------------------------------------------ the program that mixes

Given("I use ShowSteward on a Mac", (world: World) => world.mixer.comes("darwin"));
When("the mixer's own program ends", async (world: World) => {
  world.mixer.ends();
  await world.time.settle();
});
When("the mixer's own program ends and can't start again", async (world: World) => {
  world.mixer.ends({ forGood: true });
  await world.time.settle();
});
When("the mixer's own program starts again", async (world: World) => {
  world.mixer.startsAgain();
  // ShowSteward finds it, and OBS loads its page from it.
  await world.time.sees(() => expect(world.mixer.now()?.pages() ?? 0, "its page in OBS").toBeGreaterThan(0), 100, 15_000);
  await world.time.advance(1_000);
});
When("I press {string}, and it works", async (world: World, words: string) => {
  world.mixer.startsAgain();
  await press(world, words);
  if ((await mixerNow(world)).running !== "running") throw new Error(`It doesn't work: ${world.answered.join(" · ") || "it says nothing"}`);
  await world.time.advance(1_000);
});
When("I press {string} {int} times, and it doesn't work", async (world: World, words: string, times: number) => {
  for (let i = 0; i < times; i++) {
    await press(world, words);
    expect((await mixerNow(world)).running).toBe("stopped");
  }
});

// ------------------------------------------------------------ my alerts

/** The one before it has to be over first. */
const ITS_TURN = 15_000;
/** One alert at a time: whatever sounds beside it is a sound of mine. */
Then("viewers hear the {alert} alert only once", async (world: World, alert: string) => {
  await world.time.sees(
    () => {
      const now = world.overlay.shows().flatMap(({ play }) => (play?.lane === "alerts" ? [play.card?.alert] : []));
      expect({ alerts: now, sounds: world.overlay.sounds().length }, `on stream: ${world.overlay.inWords()}, and since then: ${said(alertsIn(world))}`).toEqual(
        { alerts: [alert], sounds: 1 },
      );
    },
    100,
    ITS_TURN,
  );
});
