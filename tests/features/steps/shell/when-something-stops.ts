/** ShowSteward's background service stopping, freezing or starting slowly, and its windows crashing or hanging (run/window-program.ts). */
import { expect } from "vitest";
import { extraWindowKey } from "../../../../apps/desktop/src/window/extra-windows.js";
import type { AppWindowId } from "../../../../apps/desktop/src/window/main-window.js";
import { alsoOnDashboard } from "../../run/dashboard-words.js";
import { windowCalled } from "../../run/my-windows.js";
import { at, justBefore, shape } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { CONNECTION_LOOK } from "../../../../apps/desktop/src/renderer/status/format.js";

const Core = at("core");

/** ShowSteward finds out that its service has gone, and has started it again, well within this. */
const SOON = 5_000;

// ------------------------------------------------------------ its background service

/** The last of them just now. */
async function stops(world: World, times: number, within: number): Promise<void> {
  const { program } = world;
  for (let i = 0; i < times; i++) {
    if (i > 0) await program.passes(within / times);
    await program.serviceStops();
    await program.passes(SOON);
    if (i < times - 1 && !world.isRunning) throw new Error(`It wasn't started again after it had stopped ${i + 1} times`);
  }
}
Core.When("ShowSteward's background service stops", (world: World) => stops(world, 1, 0));
Core.When("ShowSteward's background service stops {int} times in {time}", stops);
Core.When("ShowSteward's background service doesn't answer for {time}", async (world: World, ms: number) => {
  // Whatever watches over it is there before it freezes.
  await world.program.passes(0);
  world.service.freezes();
  await world.program.passes(ms);
  world.service.answersAgain();
});
/** The line to it is still there, so no window can say yet that it is lost. */
at("screen").When("ShowSteward's background service takes in what it is asked, and doesn't answer", (world: World) => world.service.freezes());
/** What it was asked just before is only answered once both are awake. */
justBefore(/^my PC goes to sleep$/, async (world) => {
  if (!world.program.isRunning) return;
  world.service.freezes();
  await world.program.passes(3_000);
});
Core.When("ShowSteward's background service is still starting after {time}", async (world: World, ms: number) => {
  world.service.instead.set("app.heartbeat", () => ({ pid: process.pid, started: false }));
  // It is looked at every few seconds.
  await world.program.passes(ms + SOON);
});
Core.Then("the background service starts again", async (world: World) => {
  await world.program.passes(SOON);
  expect(world.program.startedAgain).toBeGreaterThan(0);
  expect(world.isRunning).toBe(true);
});
Core.Then("the background service isn't started again", async (world: World) => {
  world.service.answersAgain();
  await world.program.passes(2 * SOON);
  expect(world.program.startedAgain).toBe(0);
  expect(world.isRunning).toBe(true);
});
/** Over the page, for as long as its window can't reach the service. */
alsoOnDashboard(async (world) =>
  (world.program.isRunning ? [await world.program.connection()] : []).map((now) => (now === "connected" ? null : CONNECTION_LOOK[now].title)),
);

// ------------------------------------------------------------ its windows

shape("appWindow", /the dashboard|the Studio|the window "[^"]+"/, (words) => words);
async function called(world: World, words: string): Promise<AppWindowId> {
  if (words === "the dashboard") return "dashboard";
  if (words === "the Studio") return "studio";
  return extraWindowKey((await windowCalled(world, words.slice('the window "'.length, -1))).id);
}
Core.When("{appWindow} crashes {int} time(s) in {time}", async (world: World, words: string, times: number, within: number) => {
  const id = await called(world, words);
  for (let i = 0; i < times; i++) {
    if (i > 0) {
      if (world.program.pageOf(id).isEmpty) throw new Error(`It wasn't opened again after it had crashed ${i} times`);
      await world.time.advance(within / times);
    }
    await world.program.crashes(id);
  }
});
/** Electron says so, and it is given a few seconds to answer. */
Core.When("{appWindow} doesn't answer for {time}", async (world: World, words: string, ms: number) => {
  world.program.hangs(await called(world, words), true);
  await world.time.advance(ms);
});
Core.When("{appWindow} answers by itself", async (world: World, words: string) => {
  world.program.hangs(await called(world, words), false);
  await world.time.settle();
});
/** Its page was never loaded again, so what I was writing in it is there. */
Core.Then("{appWindow} is as I left it", async (world: World, words: string) => {
  await world.time.settle();
  expect(world.program.pageOf(await called(world, words))).toEqual({ again: 0, isEmpty: false });
});
Core.Then("{appWindow} opens again by itself", async (world: World, words: string) => {
  const { again, isEmpty } = world.program.pageOf(await called(world, words));
  expect(again).toBeGreaterThan(0);
  expect(isEmpty).toBe(false);
});

// ------------------------------------------------------------ on my screen
