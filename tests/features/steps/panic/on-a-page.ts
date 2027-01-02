/** The panic button and its bar on the dashboard, and its key on my phone's deck: held, let slip, and how they look. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { canBeAsked } from "../../run/asked.js";
import { PAGE_ROUTES } from "../../run/routes.js";
import { centre, type Box, type Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import { permissionAsAsked } from "../../run/twitch-world.js";
import type { World } from "../../run/world.js";
import type { TwitchFeature } from "../../../../packages/protocol/src/index.js";
import { PANIC_ROUTE, panicStepOf, stepWords } from "../../../../apps/desktop/src/renderer/panic/panic-format.js";
import { panicNow, settingsOf } from "../shared/panic.js";

const { Given, When, Then } = at("screen");

const here = (world: World): Screen => world.windows.front();
/** The bar, on the dashboard: it opens for whoever hasn't it open. */
const theBar = async (world: World): Promise<{ screen: Screen; bar: Locator }> => {
  const screen = here(world) === world.windows.at("dashboard") ? here(world) : await world.windows.show("dashboard");
  return { screen, bar: screen.page.locator("#panic-bar") };
};

// ------------------------------------------------------------ held for a second

const HOLDING = "Keep holding";
/** Where the button was before it was held, and each time it said "Keep holding". */
const held = new WeakMap<World, { before: Box; during: Box[] }>();
const buttonOf = (screen: Screen): Locator => screen.page.locator("#panic-button, .pkey");

When("I start holding {string}", (world: World, name: string) => here(world).hold(name, true));
/** On a touch screen. */
When("I start holding {string} with my finger", async (world: World, _name: string) => {
  const screen = here(world);
  await screen.finger(centre(await screen.box(buttonOf(screen))));
});
/** On my phone the finger stays on it until I let go. */
When("I hold {string} for {int} second(s)", async (world: World, name: string, seconds: number) => {
  const screen = here(world);
  const button = buttonOf(screen);
  const seen = { before: await screen.box(button), during: [] as Box[] };
  held.set(world, seen);
  const over = world.time.now() + seconds * 1_000;
  await screen.hold(name, true);
  // All through it: until the last moment before the second is over.
  for (let left = 1; left > 0;) {
    await screen.says(HOLDING, button);
    seen.during.push(await screen.box(button));
    left = Math.min(over - 50 - world.time.now(), 110);
    if (left > 0) await world.time.advance(left);
  }
  await screen.says(HOLDING, button);
  expect(["off", "undone"], "panic, before the second is over").toContain((await panicNow(world)).phase);
  await world.time.advance(100);
  if (!world.deckPage.isShown) await screen.hold(name, false);
  await isDone(world);
});
/** Each step has had its go. */
const isDone = (world: World): Promise<void> => world.time.sees(async () => expect((await panicNow(world)).phase).toBe("on"), 100, 60_000);
When("I hold the key {string} for {int} second(s)", async (world: World, key: string, seconds: number) => {
  const { keyboard } = here(world).page;
  await keyboard.down(key);
  await world.time.advance(seconds * 1_000);
  await keyboard.up(key);
  await isDone(world);
});
Then("{string} never moved or changed width while it said {string}", (world: World, _name: string, words: string) => {
  expect(words).toBe(HOLDING);
  const { before, during } = held.get(world)!;
  expect(during.length).toBeGreaterThan(3);
  for (const box of during) expect(box).toEqual(before);
});

const comesToTheFront = (screen: Screen): Promise<void> =>
  screen.page.evaluate(() => {
    const it = globalThis as unknown as { dispatchEvent(event: unknown): void; Event: new (type: string) => unknown };
    it.dispatchEvent(new it.Event("blur"));
  });
/** Beside the button, and on nothing. */
const off = (box: Box) => ({ x: box.x - 60, y: box.y + box.height + 120 });
const SLIPS: Record<string, (screen: Screen, box: Box) => Promise<void>> = {
  "the mouse sliding off it": (screen, box) => screen.page.mouse.move(off(box).x, off(box).y, { steps: 5 }),
  "the key Esc": (screen) => screen.key("Esc"),
  "another window coming to the front": comesToTheFront,
  // Up, or down from the top of a window.
  "my finger sliding off it": (screen, box) => screen.finger({ x: centre(box).x, y: box.y > 200 ? box.y - 120 : off(box).y }),
  "a second finger, with the first still down": (screen, box) => screen.finger(centre(box), { x: centre(box).x, y: box.y - 200 }),
};
When("the hold is broken off by {string}", async (world: World, what: string) => {
  const screen = here(world);
  const slips = SLIPS[what];
  if (!slips) throw new Error(`Say how "${what}" ends a hold, in steps/panic/on-a-page.ts`);
  await slips(screen, await screen.box(buttonOf(screen)));
  // Long enough for it to have gone off all the same, and what it is told is still there: a finger has taken half a second to move.
  await world.time.advance(screen.isTouched ? 100 : 600);
  if (screen.isTouched) await screen.finger();
  else await screen.page.mouse.up();
  await world.time.settle();
});

// ------------------------------------------------------------ where it is

/** Everything in a row that is seen, from the left. */
const inRow = (row: Locator): Promise<{ id: string; line: boolean; left: number; right: number; wide: number }[]> =>
  row.locator("button, .tsep, .chip").evaluateAll((all) =>
    (all as unknown as { id: string; className: string; getBoundingClientRect(): { left: number; right: number; width: number } }[])
      .map((el) => ({ id: el.id, line: el.className === "tsep", at: el.getBoundingClientRect() }))
      .filter(({ at: { width } }) => width > 0)
      .map(({ id, line, at: { left, right, width } }) => ({ id, line, left, right, wide: width })),
  );
Then("{string} is the last button in the top bar, after a thin divider", async (world: World, name: string) => {
  const row = (await inRow(here(world).page.locator("#topbar"))).sort((one, other) => one.left - other.left);
  const [before, divider, last] = row.slice(-3);
  await here(world).says(name, here(world).page.locator(`#${last!.id}`));
  expect(last!.id).toBe("panic-button");
  expect(divider!.line, "the divider before it").toBe(true);
  expect(divider!.wide).toBeLessThanOrEqual(2);
  expect(divider!.left).toBeGreaterThanOrEqual(before!.right);
});
const ROW = ".compact-status";
Then("{string} is at the end of the first row", async (world: World, name: string) => {
  const { page } = here(world);
  const row = await inRow(page.locator(ROW));
  await here(world).says(name, page.locator(`${ROW} #panic-button`));
  expect(Math.max(...row.map(({ right }) => right))).toBe(row.find(({ id }) => id === "panic-button")!.right);
});

// ------------------------------------------------------------ the bar

When("I press {string} on the panic bar", async (world: World, name: string) => (await theBar(world)).screen.press(name, "the panic bar"));
const barSays = async (world: World, all: readonly string[]): Promise<void> => {
  const { screen, bar } = await theBar(world);
  for (const words of all) await screen.says(words, bar);
};
Then("the panic bar says {string}", (world: World, words: string) => barSays(world, [words]));
Then("the panic bar doesn't say {string}", async (world: World, words: string) => {
  const { screen, bar } = await theBar(world);
  await screen.saysNot(words, bar);
});
Then("the panic bar says:", (world: World, { rows }: Under) =>
  barSays(
    world,
    rows.map(({ words = "" }) => words),
  ),
);
Then("the panic bar closes", async (world: World) => {
  const { bar } = await theBar(world);
  await world.time.settle();
  expect(await bar.count()).toBe(0);
});

/** Of the picture it begins with, and behind all of it. */
const coloursOf = (bar: Locator): Promise<[number, number, number][]> =>
  bar.evaluate((el) => {
    const { getComputedStyle, document } = globalThis as unknown as {
      getComputedStyle: (el: unknown) => { color: string; backgroundColor: string };
      document: { createElement: (tag: "canvas") => { getContext: (kind: "2d") => Canvas } };
    };
    interface Canvas {
      fillStyle: string;
      fillRect(x: number, y: number, wide: number, high: number): void;
      getImageData(x: number, y: number, wide: number, high: number): { data: ArrayLike<number> };
    }
    // However a colour is written, a picture has it as red, green and blue.
    const seen = (colour: string): [number, number, number] => {
      const picture = document.createElement("canvas").getContext("2d");
      picture.fillStyle = colour;
      picture.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = Array.from(picture.getImageData(0, 0, 1, 1).data);
      return [red, green, blue];
    };
    const it = el as unknown as { querySelector(what: string): unknown };
    return [seen(getComputedStyle(it.querySelector(".head svg")).color), seen(getComputedStyle(el).backgroundColor)];
  });
const isColoured = async (world: World, colour: "red" | "green"): Promise<void> => {
  const { bar } = await theBar(world);
  for (const [red, green, blue] of await coloursOf(bar)) {
    const most = colour === "red" ? red > 1.2 * green && red > 1.2 * blue : green > 1.1 * red && green > blue;
    expect({ colour: most ? colour : `${red}, ${green}, ${blue}` }).toEqual({ colour });
  }
};
Then("the panic bar is red", (world: World) => isColoured(world, "red"));
Then("the panic bar is green", (world: World) => isColoured(world, "green"));
Then("under the first row a red card says:", async (world: World, { rows }: Under) => {
  const { screen, bar } = await theBar(world);
  const row = await screen.box(screen.page.locator(ROW));
  expect((await screen.box(bar)).y).toBeGreaterThanOrEqual(row.y + row.height);
  await isColoured(world, "red");
  for (const { words = "" } of rows) await screen.says(words, bar);
  // Short, as there is little room: it begins with the first of these.
  const seen = bar.locator("b").filter({ visible: true }).first();
  expect(await screen.words(seen)).toBe(rows[0]!.words);
});

/** What it did, on the bar. */
const table = (world: World): Locator => here(world).page.getByRole("table", { name: "What the panic button did" });
Then("the list has these rows, each on one line with {string}:", async (world: World, button: string, { rows }: Under) => {
  for (const { "what it did": did = "", note = "", "what Undo does": back = "" } of rows) {
    const row = table(world)
      .getByRole("row")
      .filter({ has: here(world).page.getByRole("button", { name: `${button}: ${did}`, exact: true }) });
    await expect.soft(row.count(), did).resolves.toBe(1);
    const [what = "", puts = ""] = (await row.getByRole("cell").allInnerTexts()).map((words) => words.replace(/\s+/g, " ").trim());
    expect({ did: what, puts }).toEqual({ did: note ? `${did} ${note}` : did, puts: back });
    // Its words, and its button, one beside the other.
    const middles = await row
      .getByRole("cell")
      .or(row.getByRole("button"))
      .evaluateAll((all) =>
        (all as unknown as { getBoundingClientRect(): { top: number; height: number } }[]).map((el) => {
          const { top, height } = el.getBoundingClientRect();
          return top + height / 2;
        }),
      );
    expect(Math.max(...middles) - Math.min(...middles), `how far apart "${did}" and what goes with it are`).toBeLessThan(8);
  }
});
Then("the list is at most {int} pixels wide", async (world: World, wide: number) =>
  expect((await here(world).box(table(world))).width).toBeLessThanOrEqual(wide),
);

Then("I am told that the panic button has hidden the overlay, and to press {string} on the panic bar", (world: World, button: string) =>
  here(world).told(`The panic button has hidden the overlay, so nothing on it can be seen or heard. Press ${button} on the panic bar, then try again.`),
);
Given("the compact strip is open", async (world: World) => void (await world.windows.strip(true)));
Given("there is no scene {string} in OBS", async (world: World, name: string) => {
  if (!world.obs.spokenOf) await world.obs.opens();
  expect(world.obs.it.scenes.map((scene) => scene.name)).not.toContain(name);
});

canBeAsked<{ features: TwitchFeature[] }>("Ask Twitch for a permission", "twitch.signIn", {
  with: ({ features }) => ({ Permission: features.map(permissionAsAsked).join(" · ") }),
});
canBeAsked<{ route?: string }>("Open the Studio", "open studio", {
  with: async ({ route = "" }, world) => {
    const page = Object.entries(PAGE_ROUTES).find(([, its]) => its === route.split("/")[0])?.[0];
    const step = route.startsWith(PANIC_ROUTE) ? panicStepOf(route) : null;
    const { steps } = await settingsOf(await world.client());
    return { Page: page, At: step === null ? undefined : stepWords(steps.find(({ id }) => id === step)!).title };
  },
});

// ------------------------------------------------------------ on my phone

/** What its panic key was like on each page of the deck. */
const keys = new WeakMap<World, { page: string; says: string; key: Box; tabs: Box; window: number; red: boolean }[]>();
When("I open each of its pages", async (world: World) => {
  const { screen } = world.deckPage;
  const tabs = screen.page.getByRole("navigation", { name: "Deck pages" });
  const seen = [];
  for (const tab of await tabs.getByRole("button").all()) {
    await tab.click();
    await world.moment();
    const key = screen.page.locator(".pkey");
    const [red = 0, green = 0, blue = 0] = (
      await key.evaluate((el) => (globalThis as unknown as { getComputedStyle(el: unknown): { color: string } }).getComputedStyle(el).color)
    )
      .match(/[\d.]+/g)!
      .map(Number);
    seen.push({
      page: await screen.page.locator("main").getAttribute("data-page").then(String),
      says: await key.innerText(),
      key: await screen.box(key),
      tabs: await screen.box(tabs),
      window: screen.page.viewportSize()!.width,
      red: red > 1.2 * green && red > 1.2 * blue,
    });
  }
  keys.set(world, seen);
});
Then("a wide red {string} key is above the tabs on each one", (world: World, words: string) => {
  const seen = keys.get(world)!;
  expect(new Set(seen.map(({ page }) => page)).size, "how many pages it has").toBeGreaterThan(1);
  for (const { page, says, key, tabs, window, red } of seen)
    expect({ page, says: says.trim(), red, wide: key.width > 0.9 * window, above: key.y + key.height <= tabs.y }).toEqual({
      page,
      says: words,
      red: true,
      wide: true,
      above: true,
    });
});
/** At the top of every page: not what a screen reader is told once. */
const theCard = (world: World): Locator => world.deckPage.screen.page.locator("[data-panic-card]");
Then("my phone shows what panic did: {string}", async (world: World, words: string) => {
  // It is told twice a second at the most.
  await world.time.advance(1_000);
  await world.deckPage.screen.says(words, theCard(world));
});
Then("my phone shows nothing of panic but its key", async (world: World) => {
  expect(await theCard(world).count()).toBe(0);
  await world.deckPage.screen.says("Hold for panic", buttonOf(world.deckPage.screen));
});
interface Buzzes {
  navigator: object;
  buzzed?: number;
}
/** An iPhone can't: its browser has no such thing. */
Given("my phone can buzz", (world: World) =>
  world.deckPage.screen.page.evaluate(() => {
    const page = globalThis as unknown as Buzzes;
    page.buzzed = 0;
    Object.defineProperty(page.navigator, "vibrate", { value: () => ((page.buzzed = (page.buzzed ?? 0) + 1), true) });
  }),
);
Then("my phone buzzes {int} time(s)", async (world: World, times: number) =>
  expect(await world.deckPage.screen.page.evaluate(() => (globalThis as unknown as Buzzes).buzzed)).toBe(times),
);
When("I turn {switch} the web deck", (world: World, on: boolean) => world.does((client) => client.request("remote.setLan", { enabled: on })));
Then("the whole screen says {string}", async (world: World, words: string) => {
  const { screen } = world.deckPage;
  await screen.says(words, screen.page.getByRole("heading", { name: words }));
  expect(await buttonOf(screen).count(), "the panic key is still there").toBe(0);
  expect(await screen.deckButtons()).toEqual([]);
});
