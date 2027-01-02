/** Where ShowSteward's windows open, and what they do when a monitor goes or changes (run/desk.ts). */
import { expect } from "vitest";
import { button } from "../../run/by-name.js";
import type { DeskWindow, MonitorName } from "../../run/desk.js";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import type { Rect } from "../../../../apps/desktop/src/window/bounds.js";

const Core = at("core");

/** "my second monitor, 1400 by 900", "half on each monitor, 1200 by 800", "the top right corner of my main monitor, 700 by 400". */
function placeCalled(world: World, words: string): Rect {
  const found = /^(?:(half on each) monitor|(?:the (top right|bottom left) corner of )?(?:my )?(main|second) monitor), (\d+) by (\d+)$/.exec(words);
  if (!found) throw new Error(`Say where "${words}" is, in steps/shell/desk.ts`);
  const [, half, corner, name] = found;
  const [width, height] = [Number(found[4]), Number(found[5])];
  const { desk } = world;
  if (half) {
    const { bounds } = desk.monitorCalled("main");
    return { x: bounds.x + bounds.width - width / 2, y: 100, width, height };
  }
  const { bounds, workArea } = desk.monitorCalled(name as MonitorName);
  if (corner === "top right") return { x: workArea.x + workArea.width - width - IN, y: workArea.y + IN, width, height };
  if (corner === "bottom left") return { x: workArea.x + IN, y: workArea.y + workArea.height - height - IN, width, height };
  return { x: bounds.x + 180, y: bounds.y + 120, width, height };
}
/** How far from the edges of the screen a corner is. */
const IN = 16;
/** I have let go of it, and gone on with something else. */
const AFTER = 5_000;

const WINDOWS: Record<string, DeskWindow> = { "the dashboard": "dashboard", "the Studio": "studio" };

Given("I have a main monitor and a second one", (world: World) => world.desk.hasTwo());
Core.Given("I have never opened the dashboard before", async (world: World) => {
  const { value } = await (await world.client()).request("settings.get", { area: "windows" });
  expect((value as { places: object }).places).toEqual({});
});

/** What I did with it after I put it there. */
const LEFT: Record<string, (world: World, name: DeskWindow) => unknown> = {
  "not maximised": () => undefined,
  maximised: (world, name) => world.desk.at(name).maximize(),
  "full screen": (world, name) => world.desk.at(name).setFullScreen(true),
  "maximised, then minimised": async (world, name) => {
    world.desk.at(name).maximize();
    await world.time.advance(AFTER);
    world.desk.at(name).minimize();
  },
  "not maximised, then minimised": (world, name) => world.desk.at(name).minimize(),
  "with that monitor at another scale": () => undefined,
};
async function left(world: World, name: DeskWindow, place: string, how = "not maximised"): Promise<void> {
  if (!LEFT[how]) throw new Error(`Say how a window is left "${how}", in steps/shell/desk.ts`);
  if (how === "with that monitor at another scale") await world.desk.secondIs({ scale: 1.25 });
  await world.desk.opens(name);
  world.desk.at(name).drag(placeCalled(world, place));
  await world.time.advance(AFTER);
  await LEFT[how](world, name);
  await world.time.advance(AFTER);
  await world.desk.shut(name);
}
const isAt = (world: World, name: DeskWindow, place: string, how = "not maximised"): void => {
  const win = world.desk.at(name);
  expect({ maximised: win.isMaximized(), "full screen": win.isFullScreen(), minimised: win.isMinimized() }).toEqual({
    maximised: how === "maximised",
    "full screen": how === "full screen",
    minimised: false,
  });
  expect(win.getNormalBounds()).toEqual(placeCalled(world, place));
};
for (const [words, name] of Object.entries(WINDOWS)) {
  Core.Given(`I left ${words} at {string}`, (world: World, place: string) => left(world, name, place));
  Core.Given(`I left ${words} at {string}, {string}`, (world: World, place: string, how: string) => left(world, name, place, how));
  Core.When(`I open ${words}`, async (world: World) => {
    if (world.desk.isSpokenOf) await world.desk.opens(name);
    else if (world.program.isRunning) await world.program.open(name);
    if (world.updates.isSpokenOf) (await world.updates.controller()).look("window-opened");
  });
  Core.Then(`${words} is at {string}`, (world: World, place: string) => isAt(world, name, place));
  Core.Then(`${words} is at {string}, {string}`, (world: World, place: string, how: string) => isAt(world, name, place, how));
  Core.Then(`${words} is {int} by {int}`, (world: World, width: number, height: number) =>
    expect(world.desk.at(name).getBounds()).toMatchObject({ width, height }),
  );
  Core.When(`I move ${words} to {string}`, (world: World, place: string) => world.desk.at(name).drag(placeCalled(world, place)));
  Core.When(`I minimise ${words}`, (world: World) => world.desk.at(name).minimize());
  Core.When(`I bring ${words} up again`, async (world: World) => {
    world.desk.at(name).restore();
    await world.moment();
  });
}
Core.When("I close the Studio", (world: World) => world.desk.shut("studio"));
Core.Then("the dashboard is in the middle of my main monitor", (world: World) => {
  const { x, y, width, height } = world.desk.at("dashboard").getBounds();
  const { workArea } = world.desk.monitorCalled("main");
  expect({ left: x - workArea.x, above: y - workArea.y }).toEqual({
    left: workArea.x + workArea.width - x - width,
    above: workArea.y + workArea.height - y - height,
  });
});
const whollyOn = (world: World, name: DeskWindow, on: MonitorName): void => {
  const { x, y, width, height } = world.desk.at(name).getBounds();
  const { workArea } = world.desk.monitorCalled(on);
  const over = {
    left: workArea.x - x,
    above: workArea.y - y,
    right: x + width - workArea.x - workArea.width,
    below: y + height - workArea.y - workArea.height,
  };
  expect(Object.entries(over).filter(([, by]) => by > 0)).toEqual([]);
};
for (const on of ["main", "second"] as const) {
  Core.Then(`the Studio is wholly on my ${on} monitor`, (world: World) => whollyOn(world, "studio", on));
  Core.Then(`the compact strip is wholly on my ${on} monitor`, (world: World) => whollyOn(world, "dashboard", on));
}

const mine = (name: string): void => {
  if (name !== "my second monitor") throw new Error(`Say what "${name}" is, in steps/shell/desk.ts`);
};
Core.When("I unplug {string}", (world: World, name: string) => (mine(name), world.desk.unplug()));
Core.When("I plug in {string}", (world: World, name: string) => (mine(name), world.desk.plugIn()));
Core.When("my second monitor is turned to portrait", (world: World) => world.desk.secondIs({ turned: true }));
Core.When("my second monitor is turned to landscape", (world: World) => world.desk.secondIs({ turned: false }));
Core.When("my second monitor's scale is {int}%", (world: World, percent: number) => world.desk.secondIs({ scale: percent / 100 }));
Core.When("my second monitor is changed to {string}", (world: World, size: string) => {
  const [width = 0, height = 0] = size.split(" by ").map(Number);
  return world.desk.secondIs({ size: { width, height } });
});

// ------------------------------------------------------------ the compact strip

Core.Given("I left the compact strip at {string}", async (world: World, place: string) => {
  await world.desk.strip(true);
  world.desk.at("dashboard").drag(placeCalled(world, place));
  await world.time.advance(AFTER);
  await world.desk.shut("dashboard");
});
Core.Given("the compact strip is open", async (world: World) => {
  await world.desk.opens("dashboard");
  await world.desk.strip(true);
});
Core.When("I close the compact strip", async (world: World) => {
  expect(await world.desk.isStrip()).toBe(true);
  await world.desk.shut("dashboard");
});
Core.Then("the compact strip is at {string}", async (world: World, place: string) => {
  expect(await world.desk.isStrip()).toBe(true);
  isAt(world, "dashboard", place);
  expect(world.desk.at("dashboard").inFront, "in front of other windows").toBe(true);
});
Core.Then("the dashboard isn't in front of other windows", async (world: World) => {
  expect(await world.desk.isStrip()).toBe(false);
  expect(world.desk.at("dashboard").inFront).toBe(false);
});
button("Back to full dashboard", (world) => world.desk.strip(false));
button("Compact on …", (world) => world.desk.strip(true));
