/** What the dashboard says of Twitch and OBS: the pill at the top, the cards under it, and why one of them is out of reach. */
import { expect } from "vitest";
import { button } from "../../run/by-name.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, shape, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { connectsBot } from "./twitch-sign-in.js";

const Page = at("screen");
const dashboard = (world: World): Promise<Screen> => world.windows.show("dashboard");

// ------------------------------------------------------------ how they are

shape("colour", /green|amber|red|grey/, String);
const OBS_IS: Record<string, (world: World) => Promise<unknown>> = {
  connected: (world) => world.obs.opens(),
  closed: async (world) => {
    // It has been open before.
    await world.obs.opens();
    await world.obs.closes();
    await world.time.advance(1_000);
  },
  // Setup isn't finished either.
  "never set up": async (world) => {
    world.options.setup = true;
    await (await world.client()).request("setup.setStatus", { status: "later" });
  },
  'closed, with "Connect when ShowSteward starts" off': async (world) => (await world.client()).request("obs.configure", { enabled: false }),
  "not answering": async (world) => {
    await world.obs.opens();
    await world.obs.losesTouch();
    // At first it looks closed: ShowSteward knows better once it has looked again.
    const client = await world.client();
    await world.time.sees(async () => expect((await client.request("obs.getState", {})).problem?.code).toBe("server-off"), 500, 60_000);
  },
};
const BOT = "comedybot";
const TWITCH_IS: Record<string, (world: World) => Promise<unknown>> = {
  connected: async (world) => expect(await world.onTwitch.signedInAs()).toBe(world.onTwitch.me.name),
  "signed out by Twitch": (world) => world.onTwitch.endsSignIn(),
  // For long enough that it is said.
  "not reached": async (world) => {
    await world.onTwitch.isAway();
    await tries(world, 2);
  },
};
const BOT_IS: Record<string, (world: World) => Promise<unknown>> = {
  connected: (world) => connectsBot(world, BOT),
  "signed out by Twitch": async (world) => {
    await connectsBot(world, BOT);
    await world.onTwitch.endsSignIn("bot");
  },
};
button("Carry on", async (world) => {
  const client = await world.client();
  const { version } = await client.request("obs.getState", {});
  const { value } = await client.request("settings.get", { area: "guidance" });
  return client.request("settings.set", { area: "guidance", value: { ...(value as object), carryOnWithObs: parseInt(version!.obs) } });
});
const connection = async (world: World) => (await world.client()).request("twitch.getConnection", {});
/** So many times it has tried since the connection went. */
const tries = (world: World, count: number): Promise<void> =>
  world.time.sees(async () => expect((await connection(world)).attempts).toBeGreaterThanOrEqual(count), 500, 60_000);
/** Tried again and again, until the next is as far off as this. */
async function nextTryIn(world: World, ms: number): Promise<void> {
  await world.onTwitch.isAway();
  const left = async (): Promise<number> => ((await connection(world)).nextAttemptAt ?? 0) - world.time.now();
  await world.time.sees(async () => expect(await left()).toBeGreaterThanOrEqual(ms), 500, 120_000);
  // It counts down while a window opens.
  if (world.story.some((text) => /the dashboard/.test(text))) await world.windows.show("dashboard");
  await world.time.advance((await left()) - ms - 200);
}

const MUSIC = "ShowSteward Music in OBS";
const MUSIC_IS: Record<string, (world: World) => Promise<unknown>> = { "in every scene": (world) => world.music.isIn("all") };
/** The bot is said before Twitch is out of reach, and OBS's scenes before OBS closes: first which there are, then what is in every one. */
const ORDER = ["my bot account", "the overlay", MUSIC, "OBS", "Twitch"];
/** What else a story can say of them, by "what, is": an area adds its own. */
export const alsoIs: Record<string, (world: World) => Promise<unknown>> = {};
Given("my connections are:", async (world: World, { rows }: Under) => {
  const also = rows.map(({ what = "", is = "" }) => alsoIs[`${what}, ${is}`]);
  if (also.every((one) => one !== undefined)) {
    for (const one of also) await one(world);
    return;
  }
  const known = (what: string): number => ORDER.findIndex((one) => what.startsWith(one));
  const strange = rows.filter(({ what = "" }) => known(what) < 0);
  if (strange.length > 0) throw new Error(`Say what ${strange.map(({ what }) => what).join(", ")} is, in steps/shared/connection-cards.ts`);
  const how = (all: Record<string, (world: World) => Promise<unknown>>, is: string): Promise<unknown> => {
    if (!all[is]) throw new Error(`One is ${Object.keys(all).join(", ")}, and never "${is}"`);
    return all[is](world);
  };
  for (const { what = "", is = "" } of [...rows].sort((a, b) => known(a.what!) - known(b.what!))) {
    const [, scene] = /^the overlay in "(.+)", the scene on air$/.exec(what) ?? [];
    const inSoLong = /^not reached, next try in (\d+) seconds$/.exec(is)?.[1];
    if (scene) await overlayIs(world, scene, is);
    else if (what === MUSIC) await how(MUSIC_IS, is);
    else if (what === "OBS") await how(OBS_IS, is);
    else if (what === "my bot account") await how(BOT_IS, is);
    else if (inSoLong) await nextTryIn(world, Number(inSoLong) * 1_000);
    else await how(TWITCH_IS, is);
  }
});
async function overlayIs(world: World, scene: string, is: string): Promise<void> {
  await world.obs.scenes([{ scene, sources: [] }]);
  await world.overlay.isIn([{ scene, layout: "Main" }]);
  if (is === "there") return;
  if (is !== "taken out") throw new Error(`The overlay is there or taken out, and never "${is}"`);
  await takenOut(world, scene);
}
const takenOut = async (world: World, scene: string): Promise<void> => {
  await world.obs.does((obs) => {
    const mine = world.obs.scene(scene).items.find(({ sourceName }) => sourceName.startsWith("ShowSteward Overlay"));
    if (!mine) throw new Error(`The scene "${scene}" has no overlay to take out`);
    obs.removeSceneItem(scene, mine.sourceName);
  });
  // ShowSteward looks at OBS again once it has been still for a moment.
  await world.time.advance(3_000);
};

Given("the overlay was taken out of the scene {string}", async (world: World, scene: string) => {
  await world.obs.hasScene(scene);
  await world.overlay.isIn([{ scene, layout: "Main" }]);
  await takenOut(world, scene);
});
Given("I was signed out of Twitch", (world: World) => world.onTwitch.endsSignIn());

// ------------------------------------------------------------ what happens to them

shape("tries", /1 try|\d+ tries/, (said) => parseInt(said));
When("the connection to Twitch is lost, and {tries} don't/doesn't get it back", async (world: World, count: number) => {
  await world.onTwitch.isAway();
  await tries(world, count);
});

// ------------------------------------------------------------ on the dashboard

/** It is open, and its remote control says nothing. */
Given("OBS doesn't answer", (world: World) => OBS_IS["not answering"]!(world));

/** It could be reached again, and ShowSteward hasn't tried yet. */
When("Twitch is there again, before ShowSteward tries it", (world: World) => void (world.twitch.offline = world.events.offline = false));
When("OBS is there again, before ShowSteward tries it", (world: World) => world.obs.isThereAgain());
Then("Twitch is connected at once", async (world: World) => {
  await world.time.settle();
  expect((await connection(world)).state).toBe("connected");
});
Page.Then("what still works is {string}", async (world: World, words: string) => expect(await (await dashboard(world)).stillWorks()).toBe(words));
Page.When("I press the pill at the top", async (world: World) => (await dashboard(world)).pressPill());
Page.Then("the keyboard is on the pill", async (world: World) => expect(await (await dashboard(world)).focus()).toMatch(/^Connections: /));
Page.Then("the pill at the top says {string} in {colour}", async (world: World, words: string, colour: string) => {
  const screen = await dashboard(world);
  await world.time.settle();
  expect(await screen.pill()).toEqual({ words, colour });
});
