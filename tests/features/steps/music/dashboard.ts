/** Music on the dashboard: its panel, whatever its width, and its line on the compact strip. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { MUSIC } from "../../run/obs-world.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");

const dashboard = (world: World): Promise<Screen> => world.windows.show("dashboard");

// ------------------------------------------------------------ the panel

Given("I have {string} open in the {panel} panel", async (world: World, tab: string, panel: string) => {
  const screen = await dashboard(world);
  await (await screen.button(tab, await screen.thing(panel))).click();
  await world.moment();
});

Given('"ShowSteward Music" isn\'t in OBS', async (world: World) => {
  await world.obs.opens();
  expect(world.obs.it.inputs.map(({ name }) => name)).not.toContain(MUSIC);
});

/** What each is called on the page, for a screen reader and in words. */
const PARTS: Record<string, string[]> = {
  "its position": ["Place in the track"],
  "Pause and Next": ["Pause", "Next"],
  "both volumes": ["Stream", "Listen"],
  "the whole player": ["Shuffle", "Previous", "Pause", "Next", "Repeat", "Place in the track", "Stream", "Listen"],
};
const partsOf = async (world: World, what: string): Promise<string[]> =>
  what === "the track" ? [(await world.music.state()).track!.title] : (PARTS[what] ?? [what]);
/** Each row's things are there, whole, in the part of the panel that the row says. */
Then("the {panel} panel has:", async (world: World, name: string, { rows }: Under) => {
  const screen = await dashboard(world);
  const panel = await screen.thing(name);
  const places: Record<string, Locator> = { "in the panel": panel, "in its header": screen.headOf(panel) };
  for (const { what = "", where = "" } of rows) {
    const place = places[where];
    if (!place) throw new Error(`No code says where "${where}" is`);
    expect({ what, where, missing: await screen.missingFrom(await partsOf(world, what), place) }).toEqual({ what, where, missing: [] });
  }
});

// ------------------------------------------------------------ the compact strip

Then("the compact strip has:", async (world: World, { rows }: Under) => {
  const screen = await dashboard(world);
  const { width } = screen.page.viewportSize()!;
  const all = await Promise.all(rows.map(async ({ what = "", where = "" }) => ({ what, where, box: await screen.place(what) })));
  // On one line: each has the middle of the first between its top and its bottom.
  const middle = all[0]!.box.y + all[0]!.box.height / 2;
  const alone = await screen.place("Send a message");
  for (const { what, box } of all) {
    expect({ what, onOneLine: box.y < middle && box.y + box.height > middle, below: box.y >= alone.y + alone.height }).toEqual({
      what,
      onOneLine: true,
      below: true,
    });
  }
  const left = Math.min(...all.map(({ box }) => box.x));
  const right = Math.max(...all.map(({ box }) => box.x + box.width));
  const where = new Set(all.map((one) => one.where));
  if (where.size !== 1) throw new Error("The compact strip has its music in one line");
  // The counters have the left of their line, and the music's own line begins at its left.
  if (where.has("at the right end of the counters' line")) expect({ left: left > width / 2, right: right > width - 30 }).toEqual({ left: true, right: true });
  else if (where.has("in the music's line")) expect({ left: left < width / 4, right: right > width - 60 }).toEqual({ left: true, right: true });
  else throw new Error(`No code says where "${[...where].join()}" is`);
});

Then("{string} plays on from where it was", async (world: World, song: string) => {
  // Not from where it is held: nothing that viewers have heard since has jumped.
  await world.time.advance(1_000);
  const from = world.windows.front().heldAt - 1;
  const { viewers } = world.music;
  const then = viewers.hears(from);
  const now = viewers.hears();
  expect({ then: then.song, now: now.song }).toEqual({ then: song, now: song });
  expect(now.position - then.position).toBeCloseTo((now.at - from) / 1_000, 1);
});

// ------------------------------------------------------------ the queue

When("I move {string} above {string}", async (world: World, song: string, other: string) => {
  const screen = world.windows.front();
  await screen.hold(song, true);
  await screen.letGoAbove(other);
});
When("I press the key {string} on {string}", (world: World, keys: string, name: string) => world.windows.front().keyOn(keys, name));
When("I save the queue as the playlist {string}", async (world: World, name: string) => {
  const screen = world.windows.front();
  await screen.press("Save as playlist");
  await screen.type(name, "Name");
  await screen.press("Save playlist");
});
