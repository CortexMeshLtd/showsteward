/** My own windows, beside the dashboard (run/my-windows.ts): what is in them, and when they open and close. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { extraWindowKey } from "../../../../apps/desktop/src/window/extra-windows.js";
import { place } from "../../run/by-name.js";
import { aim, dragEdge, holdPanel, letGo, panelBox, panelCell, type Side } from "../../run/dashboard-page.js";
import { PANELS } from "../../run/panels.js";
import { haveWindows, makeWindow, myWindows, panelsIn, wasOpen, windowCalled } from "../../run/my-windows.js";
import type { Screen } from "../../run/screen.js";
import { at, beforeWhen, Given, Then, shape, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const Page = at("screen");

Given("I have the extra window {string}, with the panels {string}", makeWindow);
const keyOf = async (world: World, name: string): Promise<ReturnType<typeof extraWindowKey>> => extraWindowKey((await windowCalled(world, name)).id);

/** It is there with the dashboard. */
Core.Given("I have the window {string} open", async (world: World, name: string) => {
  await world.program.open("dashboard");
  await world.program.rests();
  expect(world.program.isThere(await keyOf(world, name))).toBe(true);
});
Core.When("I close the window {string}", async (world: World, name: string) => {
  const key = await keyOf(world, name);
  // It opens with the dashboard.
  if (!world.program.isRunning) await world.program.open("dashboard");
  await world.program.rests();
  if (!world.program.isThere(key)) throw new Error(`The window "${name}" isn't open`);
  await world.program.close(key);
});
Core.Then("the window {string} opens", async (world: World, name: string) => {
  await world.program.rests();
  const key = await keyOf(world, name);
  expect(world.program.isThere(key)).toBe(true);
  expect(world.program.opened.filter((id) => id === key)).toHaveLength(1);
});
Core.Then("the window {string} isn't open", async (world: World, name: string) => {
  await world.program.rests();
  const key = await keyOf(world, name);
  expect(world.program.isThere(key)).toBe(false);
  expect(world.program.opened).not.toContain(key);
});
Core.Then("the window {string} comes to the front", async (world: World, name: string) => expect(world.program.asked).toEqual([await keyOf(world, name)]));
place("Windows", async (world, name) => {
  if (world.onPages) {
    const dashboard = await world.windows.show("dashboard");
    await dashboard.press("Windows");
    return dashboard.press(name);
  }
  const { id } = await windowCalled(world, name);
  await world.program.presses(id);
});

const before = new WeakMap<World, Map<string, unknown>>();
beforeWhen(/^the extra window "(.+)" is as I left it$/, async (world, name) => {
  const all = before.get(world) ?? new Map<string, unknown>();
  before.set(world, all);
  if (!all.has(name)) all.set(name, await windowCalled(world, name));
});
Then("the extra window {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  expect(await windowCalled(world, name)).toEqual(before.get(world)?.get(name));
});

// ------------------------------------------------------------ on my screen

/** One that is open, by its name. */
const screenOf = async (world: World, name: string): Promise<Screen> => {
  await world.moment();
  const screen = world.windows.at(await keyOf(world, name));
  if (!screen) throw new Error(`The window "${name}" isn't open`);
  return screen;
};
Page.Given("I have no extra windows", async (world: World) => expect(await myWindows(world)).toEqual([]));
Page.Given("I have these extra windows:", async (world: World, { rows }: Under) => {
  for (const { window = "", panels = "" } of rows) await makeWindow(world, window, panels);
});
Page.When("I have {int} extra windows", haveWindows);
Page.Given("the window {string} isn't open", (world: World, name: string) => wasOpen(world, name, false));
Page.When("I open the window {string}", async (world: World, name: string) => void (await world.windows.showMine((await windowCalled(world, name)).id)));
Page.When("the window {string} is {int} by {int}", async (world: World, name: string, width: number, height: number) => {
  const key = await keyOf(world, name);
  world.windows.sizes.set(key, { width, height });
  await world.windows.at(key)?.size(width, height);
});
for (const how of ["opens", "is open"]) Page.Then(`the window {string} ${how}`, async (world: World, name: string) => void (await screenOf(world, name)));
for (const how of ["closes", "isn't open"])
  Page.Then(`the window {string} ${how}`, async (world: World, name: string) => {
    await world.moment();
    expect(await world.windows.titles()).not.toContain(`${name} · ShowSteward`);
  });
Page.Then("the window {string} says {string}", async (world: World, name: string, words: string) => (await screenOf(world, name)).says(words));
Page.Then("the title bar says {string}", async (world: World, words: string) => {
  await world.moment();
  expect(await world.windows.front().page.locator("#view-title").innerText()).toBe(words);
});
/** Ready to be typed over. */
Page.Then("all of {string} is selected", async (world: World, words: string) => {
  const selected = await world.windows.front().page.evaluate(() => {
    const on = (globalThis as unknown as { document: { activeElement: { value?: string; selectionStart: number; selectionEnd: number } | null } }).document
      .activeElement;
    return on?.value?.slice(on.selectionStart, on.selectionEnd) ?? null;
  });
  expect(selected).toBe(words);
});
/** All of it: what is under each name, and what is said beside it. It is open. */
Page.Then('the menu "Windows" has:', async (world: World, { rows }: Under) => {
  const lines = await world.windows
    .front()
    .page.getByRole("menu", { name: "Your windows" })
    .getByRole("menuitem")
    .evaluateAll((all) =>
      (all as unknown as { querySelector(selector: string): { innerText: string } | null }[]).map((item) => {
        const words = (selector: string): string => item.querySelector(selector)?.innerText.trim() ?? "";
        return { choice: words("b"), "under it": words("small"), "beside it": words(".hint") };
      }),
    );
  expect(lines).toEqual(rows);
});
/** Words may end in "…" there, with all of them in their tip. */
Page.Then("nothing sticks out of the window", async (world: World) => expect(await world.windows.front().sticksOut()).toEqual([]));
Page.Then("my extra windows are:", async (world: World, { rows }: Under) => {
  await world.moment();
  expect((await myWindows(world)).map((one) => ({ window: one.name, panels: panelsIn(one).join(", ") }))).toEqual(rows);
});
Page.Then("the window {string} has, in this order:", async (world: World, name: string, { rows }: Under) => {
  const heads = (await screenOf(world, name)).page.locator(".dash-cell .panel-head h2").filter({ visible: true });
  expect((await heads.allInnerTexts()).map((words) => words.trim())).toEqual(rows.map(({ panel }) => panel));
  expect(panelsIn(await windowCalled(world, name))).toEqual(rows.map(({ panel }) => panel));
});
Page.Then("these are in view:", async (world: World, { rows }: Under) => {
  const out = [];
  for (const { what = "" } of rows) if (!(await world.windows.front().isInView(what))) out.push(what);
  expect(out).toEqual([]);
});

// ------------------------------------------------------------ what is in one, beside the dashboard

/** One panel's worth of the page, by what each part is called in a story. */
const PARTS: Record<string, (screen: Screen) => Locator> = {
  "the rehearsal's stripes": ({ page }) => page.locator("#rehearsal-stripe"),
  "the rehearsal's buttons": ({ page }) => page.locator("#rehearsal-controls"),
  "the rehearsal's summary": ({ page }) => page.locator("dialog.reh-summary"),
  Panic: ({ page }) => page.getByRole("button", { name: /^Panic/ }),
  "the warning about my microphone": ({ page }) => page.getByText("Your microphone is muted in OBS"),
  "the bar at the left": ({ page }) => page.getByRole("navigation", { name: "Main" }),
};
/** "dashboard", or 'window "Side"'. */
const screenCalled = (world: World, heading: string): Promise<Screen> => {
  const [, name] = /^window "(.+)"$/.exec(heading) ?? [];
  const dashboard = world.windows.at("dashboard");
  if (name !== undefined) return screenOf(world, name);
  if (heading !== "dashboard" || !dashboard) throw new Error(`"${heading}" is no window that is open`);
  return Promise.resolve(dashboard);
};
Page.Then("these are where:", async (world: World, { rows }: Under) => {
  await world.moment();
  for (const { what = "", ...where } of rows) {
    const part = PARTS[what];
    if (!part) throw new Error(`Say what "${what}" is, in steps/shell/my-windows.ts`);
    const now: Record<string, string> = {};
    for (const heading of Object.keys(where))
      now[heading] =
        (await part(await screenCalled(world, heading))
          .filter({ visible: true })
          .count()) > 0
          ? "yes"
          : "no";
    expect({ what, ...now }).toEqual({ what, ...where });
  }
});
/** By what is behind everything on it, and by the words on that. */
const looksOf = async ({ page }: Screen): Promise<"light" | "dark"> => {
  const { back, words } = await page.evaluate(() => {
    const it = globalThis as unknown as { document: { body: unknown }; getComputedStyle: (el: unknown) => { color: string; backgroundColor: string } };
    const { color, backgroundColor } = it.getComputedStyle(it.document.body);
    return { back: backgroundColor, words: color };
  });
  const light = (colour: string): number => (colour.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((all, part) => all + Number(part), 0);
  return light(back) > light(words) ? "light" : "dark";
};
for (const look of ["light", "dark"])
  Page.Then(`both windows are ${look}`, async (world: World) => {
    await world.moment();
    const [mine, ...more] = await myWindows(world);
    expect(more).toEqual([]);
    expect([await looksOf(world.windows.at("dashboard")!), await looksOf(await screenOf(world, mine!.name))]).toEqual([look, look]);
  });
/** In the window I have just made, which is the one in front. */
Page.When("I add the panels {string} there", async (world: World, names: string) => {
  const mine = world.windows.front();
  for (const name of names.split(/, | and /)) {
    await mine.press("Add panel");
    await mine.press(name);
  }
});
const inBoth = async (world: World): Promise<Screen[]> => {
  const [mine, ...more] = await myWindows(world);
  expect(more).toEqual([]);
  return [world.windows.at("dashboard")!, await screenOf(world, mine!.name)];
};
Page.When("I add 1 to {string} in the window {string}", async (world: World, counter: string, name: string) => {
  await (await screenOf(world, name)).press(`Add 1 to ${counter}`);
  await world.moment();
});
Page.Then("both windows say {string} is at {int}", async (world: World, counter: string, value: number) => {
  for (const { page } of await inBoth(world)) {
    const row = page.getByRole("list", { name: "Counters" }).getByRole("listitem").filter({ hasText: counter });
    expect((await row.innerText()).replace(/\s+/g, " ")).toMatch(new RegExp(`(^| )${value}( |$)`));
  }
});
Page.Then("both windows list {string} {int} time(s)", async (world: World, words: string, times: number) => {
  await world.moment();
  for (const screen of await inBoth(world)) {
    const said = await panelCell(screen, "Activity").innerText();
    expect(said.replace(/\s+/g, " ").split(words)).toHaveLength(times + 1);
  }
});
/** What opens over a window. */
const OPENS: Record<string, string> = { "the menu": "[role=menu]", "Kettle_Kat's card": ".drawer", "the question": "dialog:modal:has-text('Ban Kettle_Kat?')" };
Page.Then("in the window {string} these open there:", async (world: World, name: string, { rows }: Under) => {
  const { id } = await windowCalled(world, name);
  const mine = await world.windows.showMine(id);
  const dashboard = world.windows.at("dashboard")!;
  const shows = (screen: Screen, what: string): Promise<number> => screen.page.locator(what).filter({ visible: true }).count();
  for (const { button = "", on = "", opens = "" } of rows) {
    const what = OPENS[opens];
    if (!what) throw new Error(`Say what "${opens}" is, in steps/shell/my-windows.ts`);
    const panel = mine.page.locator(".dash-cell").filter({ has: mine.page.locator(".panel-head").getByRole("heading", { name: on, exact: true }) });
    const [, whose] = /^(\w+)'s message$/.exec(on) ?? [];
    if (button === "…") await panel.locator("button.dash-options").click();
    else if (whose) {
      await mine.page.locator(".chat-line.has-menu").filter({ hasText: whose }).click();
      await mine.page.getByRole("menuitem", { name: button, exact: true }).click();
    } else if (OPENS[on]) await mine.page.locator(OPENS[on]).getByRole("button", { name: button, exact: true }).click();
    else throw new Error(`Say where "${on}" is, in steps/shell/my-windows.ts`);
    await world.moment();
    expect({ opens, there: await shows(mine, what), onTheDashboard: await shows(dashboard, what) }).toEqual({ opens, there: 1, onTheDashboard: 0 });
    if (opens === "the menu") await mine.key("Esc");
  }
});
/** ShowSteward says nothing of it in the first minutes of a stream. */
Page.When("my microphone is muted", async (world: World) => {
  if (!world.obs.it.running) await world.obs.opens();
  await world.obs.does((obs) => obs.setMuted("Mic/Aux", true));
  await world.time.advance(150_000);
});

const dashboardNow = async (world: World): Promise<unknown> => {
  const { value } = await (await world.client()).request("settings.get", { area: "dashboard-layout" });
  const { windows: _mine, ...own } = value as Record<string, unknown>;
  return own;
};
const dashboardWas = new WeakMap<World, unknown>();
beforeWhen(/^my dashboard is as I left it$/, async (world) => {
  if (dashboardWas.has(world)) return;
  // The first time, it chooses a layout for its shape as it opens.
  await world.windows.show("dashboard");
  await world.moment();
  dashboardWas.set(world, await dashboardNow(world));
});
Page.Then("my dashboard is as I left it", async (world: World) => {
  await world.moment();
  expect(await dashboardNow(world)).toEqual(dashboardWas.get(world));
});
/** In "Add panel", which is open. */
Page.Then("every panel but {string} is in the list", async (world: World, names: string) => {
  const but = names.split(/, | and /);
  const lines = await world.windows.front().menuLines();
  expect([...lines].sort()).toEqual(
    Object.keys(PANELS)
      .filter((name) => !but.includes(name))
      .sort(),
  );
});

// ------------------------------------------------------------ arranging its panels, as on the dashboard

shape("side", /left|right|top|bottom/, (side) => side as Side);
Page.When("I drag the panel {string} to the {side} of {string}", async (world: World, name: string, side: Side, of: string) => {
  const front = world.windows.front();
  await holdPanel(front, name, side, of);
  expect(await aim(front)).toEqual({ lit: [`${side} of ${of}`], box: [name] });
  await letGo(front);
});
const edges = new WeakMap<World, number>();
Page.When("I drag the edge between {string} and {string} to the left", async (world: World, one: string, other: string) => {
  const front = world.windows.front();
  const { width: was } = await panelBox(front, one);
  await dragEdge(front, one, other, -60);
  const { width } = await panelBox(front, one);
  expect(was - width).toBeGreaterThan(20);
  edges.set(world, width);
});
Page.Then("the edge between {string} and {string} is where I left it", async (world: World, one: string, _other: string) => {
  await world.moment();
  expect(Math.abs((await panelBox(world.windows.front(), one)).width - edges.get(world)!)).toBeLessThanOrEqual(2);
});
Page.When("I press the key {string} on the grip of {string}", async (world: World, key: string, name: string) => {
  const front = world.windows.front();
  await panelCell(front, name).locator(".dash-grip").focus();
  await front.key(key);
});
/** Side by side, from one edge of what can be seen to the other: a gap between them and none left over. */
Page.Then("{string} and {string} fill the width of the window", async (world: World, one: string, other: string) => {
  const front = world.windows.front();
  const [left, right] = [await panelBox(front, one), await panelBox(front, other)];
  const { width } = front.page.viewportSize()!;
  const [before, between, after] = [left.x, right.x - left.x - left.width, width - right.x - right.width];
  expect({ before, between, after }).toEqual({ before: 10, between: 10, after: 10 });
});
