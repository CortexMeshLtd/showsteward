/** The overlay's own page in OBS: when it can't load or stops, when a newer ShowSteward brings a newer one, and when the port has changed. */
import { expect } from "vitest";
import { openObsSocket } from "../../../../packages/core/src/overlay-server/testing.js";
import { builtInAnimation } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { beforeWhen, Given, ownWay, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { putsThere } from "../shared/on-stream.js";

// ------------------------------------------------------------ it isn't there

Given("the overlay in OBS couldn't load, as ShowSteward was closed", async (world: World) => {
  await world.closeShowSteward();
  world.overlay.losesPages();
});
Given("the overlay in OBS never gets ready", (world: World) => {
  world.overlay.neverReady = true;
});
When("the overlay in OBS stops answering", async (world: World) => {
  world.overlay.losesPages();
  await world.time.settle();
});
When("OBS stops loading web pages", (world: World) => world.overlay.goesBlank());
/** Whatever a page says of where it is from, ShowSteward has no other way to know that it is its own. */
When("the overlay in OBS gives its address as {string}", async (world: World, from: string) => {
  const [page] = world.overlay.onAir();
  if (!page) throw new Error("No overlay is on air");
  world.overlay.neverReady = true;
  world.overlay.losesPages();
  let isRefused = false;
  const nothing = (): void => undefined;
  openObsSocket(page.address, { open: nothing, message: nothing, close: () => void (isRefused = true) }, undefined, from === "none" ? null : from);
  await world.time.sees(() => expect(isRefused).toBe(true));
});

const asked = (world: World): number =>
  world.obs.asked.filter(({ requestType, requestData }) => {
    if (requestType !== "PressInputPropertiesButton" || requestData?.propertyName !== "refreshnocache") return false;
    const input = world.obs.it.inputs.find(({ uuid }) => uuid === requestData.inputUuid);
    return /\/overlay\b/.test(String(input?.settings?.url));
  }).length;
/** Before I had done anything. */
const askedBefore = new WeakMap<World, number>();
beforeWhen(/^OBS was asked to load the overlay again/, (world) => {
  if (!askedBefore.has(world)) askedBefore.set(world, asked(world));
  return Promise.resolve();
});
Then("OBS was asked to load the overlay again {int} time(s)", async (world: World, times: number) => {
  await world.time.settle();
  expect(asked(world) - askedBefore.get(world)!).toBe(times);
});

// ------------------------------------------------------------ a newer ShowSteward

/** Its page begins like this: world.ts. */
Given("the overlay in OBS is from the ShowSteward before this one", async (world: World) => {
  if (!world.realOverlay.folder) throw new Error("Only the real page loads itself again: give the scenario @real-overlay");
  await world.time.settle();
});
/** How long a page waits before it connects again. */
const CONNECTS_MS = 500;
When("the overlay hears of the new ShowSteward", async (world: World) => {
  await world.realOverlay.isUpdated();
  await world.time.settle();
  await world.time.advance(CONNECTS_MS);
  await world.time.settle();
  if (!world.realOverlay.isConnected) throw new Error("The overlay hasn't connected again");
});

const FOLLOW = "a follow alert with 5 seconds to go";
putsThere(FOLLOW, async (world) => {
  await (await world.client()).request("alerts.test", { id: STARTER_ALERT_IDS.follow });
  await world.time.sees(() =>
    expect(
      world.overlay
        .onAir()
        .flatMap((page) => page.shows())
        .some(({ play }) => play?.lane === "alerts"),
    ).toBe(true),
  );
  const play = world.overlay.plays.at(-1)!;
  // So long are left once it is connected again.
  const left = play.from + (play.durationMs ?? builtInAnimation(play.animation)!.durationMs) - world.time.now() - 5_000 - CONNECTS_MS;
  expect(left).toBeGreaterThan(0);
  await world.time.advance(left);
  world.overlay.alsoCalled.set(play.id, [FOLLOW]);
});
const STAYS = "an animation that stays until I hide it";
putsThere(STAYS, async (world) => {
  // ShowSteward's own countdown: it stays for as long as an ad plays, or until I hide it.
  await world.does((client) => client.request("remote.run", { action: "effects.play", input: { target: "ad-playing" } }));
  await world.time.sees(() => expect(world.overlay.plays.length).toBeGreaterThan(0));
  world.overlay.alsoCalled.set(world.overlay.plays.at(-1)!.id, [STAYS]);
  // It has come in, and stands there.
  await world.time.advance(builtInAnimation("ad-playing")!.durationMs);
});

/** By the page that has loaded itself again: the one that stands in for it knows nothing of that. */
ownWay("Then", "on stream, {string} {is} showing", async (world: World, name: string, is: boolean) => {
  if (!is || (name !== FOLLOW && name !== STAYS)) return false;
  // At rest it has done all it was told: what isn't there now doesn't come by itself.
  await world.time.settle();
  const words = await world.realOverlay.wordsNow(name);
  if (!words.some(({ comes }) => !comes)) throw new Error(`No words of ${name} can be seen on the overlay's own page`);
  return true;
});

// ------------------------------------------------------------ another port

When("ShowSteward restarts on another port", async (world: World) => {
  await world.closeShowSteward();
  // Any that is free: the system's own are never the one it had.
  world.options.overlayPort = 0;
  await world.startShowSteward();
});
Then("the address of {string} has the new port", async (world: World, source: string) => {
  const { overlay } = await (await world.client()).request("app.getStatus", {});
  expect(overlay?.port).not.toBe(world.overlayPort);
  await world.time.sees(() => expect(new URL(String(world.obs.source(source).settings?.url)).port).toBe(String(overlay?.port)));
});

// ------------------------------------------------------------ less motion

Given('"Animation effects" is off in Windows', (world: World) => {
  world.realOverlay.lessMotion = true;
});
/** Less than this, nobody sees it move. */
const SEEN_TO_MOVE_MS = 50;
Then("on stream, {string} moves", async (world: World, name: string) => {
  const [, who, kind] = /^(.+)'s (.+) alert$/.exec(name) ?? [];
  if (who)
    await world.time.sees(() => {
      const it = world.overlay.shows().find(({ play }) => play?.card?.alert === kind && play?.card?.values.user === who);
      if (!it) throw new Error(`${name} isn't on stream. What is:\n  ${world.overlay.inWords()}`);
      world.overlay.alsoCalled.set(it.play!.id, [name]);
    });
  await world.time.sees(
    async () => {
      if (!(await world.realOverlay.moving(name)).some((ms) => ms > SEEN_TO_MOVE_MS)) throw new Error(`Nothing of "${name}" moves on stream`);
    },
    100,
    2_000,
  );
});
When("my overlay opens", (world: World) => world.overlay.opens());
