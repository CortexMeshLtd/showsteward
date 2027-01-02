/** ShowSteward itself: its windows opening by themselves, its icon by the clock, and its closing with Windows. */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { at, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

// ------------------------------------------------------------ its windows

Core.Given("every ShowSteward window is closed", (world: World) => world.program.close("dashboard", "studio"));
Core.When("I close the dashboard", (world: World) => world.program.close("dashboard"));
for (const [name, words] of [
  ["dashboard", "the dashboard"],
  ["studio", "the Studio"],
] as const) {
  // "The dashboard is open", in steps/shared/notices.ts, is only what ShowSteward is told: here the window program opens it.
  Core.Given(`I have ${words} open`, async (world: World) => {
    await world.program.open(name);
    await world.program.rests();
  });
  Core.Then(`${words} opens`, async (world: World) => {
    expect(await world.program.isOpen(name)).toBe(true);
    expect(world.program.opened).toEqual([name]);
  });
  Core.Then(`${words} is open`, async (world: World) => expect(await world.program.isOpen(name)).toBe(true));
  Core.Then(`${words} isn't open`, async (world: World) => {
    expect(await world.program.isOpen(name)).toBe(false);
    expect(world.program.opened).not.toContain(name);
  });
}
Core.Then("no other window opens", async (world: World) => {
  // So that one that is opening has.
  await world.program.rests();
  expect(world.program.opened).toEqual([]);
});
/** Not even one that is open already: I may be in the middle of a game. */
Core.Then("no window opens or comes forward", async (world: World) => {
  // So that one that is opening has.
  await world.program.isOpen("dashboard");
  expect(world.program.asked).toEqual([]);
});
Core.When("ShowSteward starts with Windows", (world: World) => world.startShowSteward());

// ------------------------------------------------------------ its icon

Then("ShowSteward's tray icon is running", async (world: World) => {
  await world.time.settle();
  expect(world.tray.isRunning).toBe(true);
});
Then("ShowSteward's tray icon isn't running", async (world: World) => {
  await world.time.settle();
  expect(world.tray.isRunning).toBe(false);
});
When("the tray icon stops", async (world: World) => {
  await world.core();
  await world.tray.stops();
});
/** The last of them just now. */
When("the tray icon stops {int} times in {time}", async (world: World, times: number, ms: number) => {
  await world.core();
  for (let i = 0; i < times; i++) {
    // The first of them is still within that time for a moment after the last.
    if (i > 0) await world.time.advance(ms / times);
    await world.tray.stops();
  }
});

// ------------------------------------------------------------ what it serves to OBS

const media = async (world: World): Promise<string> => path.join(await world.dir(), "data", "media");
Core.Given("the overlay server starts", () => undefined);
/** The folder its pages' files come from can't be made: a file has its name. */
Core.Given("the overlay server can't start", async (world: World) => {
  await world.core();
  await world.closeShowSteward();
  await rm(await media(world), { recursive: true, force: true });
  await mkdir(path.dirname(await media(world)), { recursive: true });
  await writeFile(await media(world), "");
  // OBS finds nothing there to show, now and when ShowSteward starts again.
  world.overlay.isSetUp = false;
  await world.startShowSteward();
});
