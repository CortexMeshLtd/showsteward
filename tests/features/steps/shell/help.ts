/** The Help panel: its problems with their steps, where it opens, and what its check looks at. */
import { expect } from "vitest";

import { MUSIC } from "../../run/obs-world.js";
import { alsoIs } from "../shared/connection-cards.js";
import { obsCloses } from "../shared/stream.js";
import { at, Then } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";

const here = (world: World): Screen => world.windows.front();

/** Everything My alerts, Music and Chat are checked by works, before one of them doesn't. */
async function everythingWorks(world: World): Promise<void> {
  await world.onTwitch.isSignedIn();
  await world.overlay.ready();
}
Object.assign(alsoIs, {
  // It never was switched on.
  "Web deck, not set up": async (world: World) => {
    const { lan } = await (await world.client()).request("remote.get", {});
    expect(lan.enabled).toBe(false);
  },
  ", ": everythingWorks,
  "OBS, closed while live": async (world: World) => {
    await everythingWorks(world);
    // While I am live: a closed OBS is no fault before.
    await world.goLive();
    await obsCloses(world);
  },
  "ShowSteward Music, missing from OBS": async (world: World) => {
    await everythingWorks(world);
    await world.music.have([{ title: "Deep Slate" }]);
    await world.music.inEveryScene();
    // I delete it there.
    for (const { name, items } of world.obs.it.scenes)
      if (items.some(({ sourceName }) => sourceName === MUSIC)) await world.obs.does((obs) => obs.removeSceneItem(name, MUSIC));
  },
});

Then('"Help" is under the top bar', async (world: World) => {
  const [help, bar] = await here(world).helpAndTopBar();
  expect(help.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
});
Then('"Help" is "as wide as the window"', async (world: World) => {
  const [help] = await here(world).helpAndTopBar();
  expect({ from: help.x, width: help.width }).toEqual({ from: 0, width: here(world).page.viewportSize()!.width });
});
Then('"Help" is "at the right, with the page beside it"', async (world: World) => {
  const [help, bar] = await here(world).helpAndTopBar();
  expect(help.x).toBeGreaterThan(bar.x + 100);
  expect(Math.abs(help.x + help.width - (bar.x + bar.width))).toBeLessThanOrEqual(1);
});

at("screen").Given("the keyboard is on {string}", (world: World, name: string) => world.windows.front().goWithKeyboard(name));
