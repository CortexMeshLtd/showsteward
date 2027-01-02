/** The Overlay layouts page: its tabs, the picture my widgets are arranged in, the settings of one, and the list of them. */
import type { ElementHandle, Locator } from "@playwright/test";
import { expect } from "vitest";
import { at, ownWay, type Under } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";
import { kindNames } from "../../run/overlay-page.js";
import { ADDABLE_WIDGET_TYPES, ownThemeLook } from "../../../../packages/protocol/src/index.js";
import { SAFE_INSET } from "../../../../apps/desktop/src/renderer/overlays/layout-format.js";
import { THEMES_BY_GAME } from "../../../../packages/protocol/src/overlay-themes.js";
import { themeDrawn } from "../../../../packages/player/src/looks/drawings.js";
import { plainTheme } from "../../../../packages/player/src/widgets/look.js";
import { workspaceCalled } from "../shared/games.js";
import { layoutNamed, removes } from "../shared/layouts.js";
import { themeCalled } from "../shared/themes.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const page = (world: World) => here(world).page;
/** Letters that mean something to a regular expression, as they are. */
const plain = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ------------------------------------------------------------ which layouts, and which of them

const tab = (world: World, name: string): Locator =>
  page(world)
    .getByRole("tablist", { name: "Layouts" })
    .getByRole("tab", { name: new RegExp(`^${plain(name)}(?: Showing in OBS now)?$`) });
export const opensLayout = async (world: World, name: string): Promise<void> => {
  // On a page of another group's, the tab is there already.
  if (!world.windows.isOpen() || (await page(world).getByRole("tablist", { name: "Layouts" }).count()) === 0) await world.windows.goTo("Overlay layouts");
  await tab(world, name).click();
  await world.moment();
  await isOpen(world, name);
};
async function isOpen(world: World, name: string): Promise<void> {
  const chosen = await page(world).getByRole("tablist", { name: "Layouts" }).getByRole("tab", { selected: true }).allInnerTexts();
  expect({ "the layout that is open": chosen.map((one) => one.split("\n")[0]!.trim()) }).toEqual({ "the layout that is open": [name] });
}
ownWay("Given", "I have the layout {string} open", async (world: World, name: string) => {
  await world.overlay.layoutCalled(name);
  await opensLayout(world, name);
});
// By its tab, as a person goes from one to another.
ownWay("When", "I open the layout {string}", opensLayout);
Then("the layout {string} is open", isOpen);
const opensWorkspace = async (world: World, name: string): Promise<void> => {
  await world.windows.goTo("Overlay layouts");
  const list = workspaces(world);
  await list.click();
  await world.moment();
  await page(world)
    .getByRole("menuitemradio", { name: new RegExp(`^${plain(name)}\\b`) })
    .first()
    .click();
  await world.moment();
};
Given("I have the workspace {string} open", opensWorkspace);
When("I open the workspace {string}", opensWorkspace);
/** A game's own layouts have its name, unless the story gave them another. */
When("I open the layouts of the game {string}", async (world: World, name: string) => {
  const { groups, games } = await (await world.client()).request("gameLayouts.get", {});
  const { group } = games.find((one) => one.name === name)!;
  await opensWorkspace(world, groups.find(({ id }) => id === group)!.name);
});
Then("{string} is first, under {string}, with the built-in themes below it by kind of game", async (world: World, mine: string, heading: string) => {
  const groups = await page(world)
    .locator(".ol-seen optgroup")
    .evaluateAll((all) =>
      (all as unknown as { label: string; querySelectorAll: (s: string) => Iterable<{ label: string }> }[]).map((one) => ({
        label: one.label,
        themes: [...one.querySelectorAll("option")].map(({ label }) => label.replace(/ \((on stream|its own)\)$/, "")),
      })),
    );
  expect(groups).toEqual([
    { label: heading, themes: [mine] },
    ...THEMES_BY_GAME.map(({ name, themes }) => ({ label: name, themes: themes.map((one) => one.name) })),
  ]);
});
Then("the green dot is on {string}", async (world: World, name: string) => {
  const all = page(world).getByRole("tablist", { name: "Layouts" }).getByRole("tab");
  const lit = await all.filter({ has: page(world).getByTitle("Showing in OBS now") }).allInnerTexts();
  expect(lit.map((one) => one.split("\n")[0]!.trim())).toEqual([name]);
});
Then("the layout tabs are on one row", async (world: World) => {
  const tops = await page(world)
    .getByRole("tablist", { name: "Layouts" })
    .getByRole("tab")
    .evaluateAll((all) => (all as unknown as { getBoundingClientRect(): { top: number } }[]).map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
});

// ------------------------------------------------------------ the picture

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}
export const stage = (world: World): Locator => page(world).locator(".ol-stage");
const boxes = (world: World): Locator => page(world).locator(".ol-stage > .ol-ph");
/** "Chat: 48, 486, 900 by 540 pixels", whatever it is a counter or a goal of. */
const boxOf = (world: World, name: string): Locator =>
  page(world)
    .locator(".ol-stage")
    .getByRole("button", { name: new RegExp(`^${plain(name)}: -?\\d+, -?\\d+, `) });
export const only = async (world: World, name: string): Promise<Locator> => {
  const box = boxOf(world, name);
  if ((await box.count()) === 1) return box;
  const all = await boxes(world).evaluateAll((every) =>
    (every as unknown as { getAttribute(name: string): string }[]).map((el) => el.getAttribute("aria-label").replace(/: -?\d+, .*$/, "")),
  );
  throw new Error(`There are ${await box.count()} of "${name}" in the preview. It has: ${all.join(" · ") || "nothing"}`);
};
/** Where that is on the screen, and how many pixels of my stream one there is. */
export async function picture(world: World): Promise<{ at: Place; scale: number; scaleDown: number }> {
  // Inside the line round it: a widget's place is counted from there.
  const box = await stage(world).evaluate((el) => {
    const it = el as unknown as { clientLeft: number; clientTop: number; getBoundingClientRect(): Place };
    const { x, y, width, height } = it.getBoundingClientRect();
    return { x: x + it.clientLeft, y: y + it.clientTop, width: width - 2 * it.clientLeft, height: height - 2 * it.clientTop };
  });
  const { canvas } = await onPage(world);
  // The line round it takes as much from its height as from its width, so the two aren't quite the same.
  return { at: box, scale: canvas.width / box.width, scaleDown: canvas.height / box.height };
}
export async function onPage(world: World): Promise<{ canvas: { width: number; height: number } }> {
  const { layouts } = await (await world.client()).request("overlayLayouts.get", {});
  return (await (await world.client()).request("overlayLayout.get", { layout: layouts[0]!.id })).layout;
}
/** Where a widget is seen, in the pixels of my stream. */
export async function seenAt(world: World, name: string): Promise<Place> {
  const { at: whole, scale, scaleDown } = await picture(world);
  const box = (await (await only(world, name)).boundingBox())!;
  return { x: (box.x - whole.x) * scale, y: (box.y - whole.y) * scaleDown, width: box.width * scale, height: box.height * scaleDown };
}
/** Whether the overlay itself has drawn it there, under the box that it is moved by. */
const isDrawn = async (world: World, name: string): Promise<boolean> => {
  const box = boxOf(world, name);
  if ((await box.count()) !== 1) return false;
  const id = await box.getAttribute("data-widget");
  return page(world).evaluate((slot) => {
    interface El {
      shadowRoot: { querySelector(selector: string): { parentElement: El } | null } | null;
      getBoundingClientRect(): { width: number; height: number };
      checkVisibility(): boolean;
    }
    const player = (globalThis as unknown as { document: { querySelector(selector: string): El | null } }).document.querySelector(".ol-stage .op-player");
    const it = player?.shadowRoot?.querySelector(`slot[name="${slot}"]`)?.parentElement;
    return it !== undefined && it.checkVisibility() && it.getBoundingClientRect().width > 0;
  }, `w-${id}`);
};
ownWay("Then", "the preview shows {string}", async (world: World, words: string) => {
  // A widget by its name; any other words are looked for in what is drawn.
  if ((await boxOf(world, words).count()) === 0) return false;
  await world.time.sees(async () => expect({ [words]: await isDrawn(world, words) }).toEqual({ [words]: true }));
});
ownWay("Then", "the preview doesn't show {string}", async (world: World, words: string) => {
  if ((await stage(world).count()) === 0) return false;
  expect({ "in the preview": await boxOf(world, words).count() }).toEqual({ "in the preview": 0 });
  // Nor, where that is no widget's name, in the words that are drawn there.
  const [kind = ""] = words.split(":");
  return ADDABLE_WIDGET_TYPES.some((type) => kindNames(type).includes(kind)) ? undefined : false;
});

/** Where the mouse finds it, and nothing that is in front of it. */
const choosesIn = async (world: World, name: string): Promise<void> => {
  if (name === "the drawn game") {
    const { at: whole } = await picture(world);
    const spot = await freeSpot(world, whole);
    await page(world).mouse.click(spot.x, spot.y);
  } else await (await only(world, name)).click();
  await world.moment();
};
/** A place in the picture with nothing of mine in it. */
async function freeSpot(world: World, whole: Place): Promise<{ x: number; y: number }> {
  for (let down = 0.05; down < 1; down += 0.05)
    for (let across = 0.05; across < 1; across += 0.05) {
      const spot = { x: whole.x + whole.width * across, y: whole.y + whole.height * down };
      const isFree = await page(world).evaluate(
        ({ x, y }) =>
          (globalThis as unknown as { document: { elementFromPoint(x: number, y: number): { matches(selector: string): boolean } | null } }).document
            .elementFromPoint(x, y)
            ?.matches(".ol-stage") === true,
        spot,
      );
      if (isFree) return spot;
    }
  throw new Error("There is no place in the picture without a widget");
}
When("I choose {string} in the preview", choosesIn);
When("I point at {string} in the preview", async (world: World, name: string) => {
  await (await only(world, name)).hover();
  await world.moment();
});

/** So wide that the picture is half as large as on stream: a mouse goes whole pixels, and lands on any even place then. */
async function makesItHalf(world: World): Promise<void> {
  // A story that says how large my window is has it so.
  if (world.story.some((words) => words.startsWith("the Studio is "))) return;
  const { canvas } = await onPage(world);
  const wide = async (): Promise<number> => (await picture(world)).at.width;
  if ((await wide()) === canvas.width / 2) return;
  // High enough that only the width counts, and then as much wider as it falls short.
  await here(world).size(1_600, 1_200);
  await here(world).size(Math.round(1_600 + canvas.width / 2 - (await wide())), 1_200);
  expect(await wide(), "how wide the picture is").toBe(canvas.width / 2);
}
/** Moves the mouse there in a few steps, as a hand does; `down`: with its button held. */
async function dragsBy(world: World, held: Locator, across: number, down: number, letsGo = true): Promise<void> {
  await makesItHalf(world);
  const { scale } = await picture(world);
  await held.scrollIntoViewIfNeeded();
  const box = (await held.boundingBox())!;
  // A mouse is at whole pixels.
  const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  const { mouse } = page(world);
  await mouse.move(from.x, from.y);
  await mouse.down();
  for (const part of [0.25, 0.6, 1]) await mouse.move(from.x + (across / scale) * part, from.y + (down / scale) * part);
  if (letsGo) await mouse.up();
  await world.moment();
}
const dragsTo = async (world: World, name: string, x: number, y: number, letsGo = true): Promise<void> => {
  // Where it is can only be read to the pixel once the picture is that large.
  await makesItHalf(world);
  const now = await seenAt(world, name);
  await dragsBy(world, await only(world, name), x - now.x, y - now.y, letsGo);
};
When("I drag {string} to Across {int}, Down {int}", (world: World, name: string, x: number, y: number) => dragsTo(world, name, x, y));
When("I drag the bottom right corner of {string} {int} to the right and {int} down", async (world: World, name: string, across: number, down: number) => {
  await choosesIn(world, name);
  await dragsBy(world, (await only(world, name)).locator(".ol-handle"), across, down);
});

/** The part of the picture that no television cuts off, whether the line round it is showing or not. */
async function safeEdge(world: World): Promise<{ left: number }> {
  const { width } = (await onPage(world)).canvas;
  return { left: width * SAFE_INSET };
}
When("I drag {string} to {int} pixels from the left safe edge", async (world: World, name: string, by: number) => {
  const { y } = await seenAt(world, name);
  await dragsTo(world, name, (await safeEdge(world)).left + by, y);
});
Then("{string} is {int} pixels from the left safe edge", async (world: World, name: string, by: number) => {
  const { x } = await seenAt(world, name);
  expect(Math.abs(x - (await safeEdge(world)).left - by), `${name} is at ${x}`).toBeLessThan(1);
});
/** A few pixels away from it, which is near enough for it to be drawn there. */
const NEAR = 5;
const CLOSE_TO: { words: RegExp; to: (world: World, its: Place, ...said: string[]) => Promise<{ x: number; y: number }> }[] = [
  {
    words: /^the left safe edge, with its top at (\d+)$/,
    to: async (world, _its, top) => ({ x: (await safeEdge(world)).left + NEAR, y: Number(top) }),
  },
  {
    words: /^the middle from side to side, with its top at (\d+)$/,
    to: async (world, its, top) => ({ x: ((await onPage(world)).canvas.width - its.width) / 2 + NEAR, y: Number(top) }),
  },
  {
    words: /^the exact middle of the picture$/,
    async to(world, its) {
      const { width, height } = (await onPage(world)).canvas;
      return { x: (width - its.width) / 2 + NEAR, y: (height - its.height) / 2 + NEAR };
    },
  },
  {
    words: /^the top of (.+), with its left side at (\d+)$/,
    to: async (world, _its, other, left) => ({ x: Number(left), y: (await seenAt(world, other)).y + NEAR }),
  },
  {
    words: /^the left safe edge, with its top by (.+)'s top$/,
    to: async (world, _its, other) => ({ x: (await safeEdge(world)).left + NEAR, y: (await seenAt(world, other)).y + NEAR }),
  },
];
When("I drag {string} close to {string}, and hold it there", async (world: World, name: string, what: string) => {
  for (const { words, to } of CLOSE_TO) {
    const said = words.exec(what);
    if (!said) continue;
    const { x, y } = await to(world, await seenAt(world, name), ...said.slice(1));
    return dragsTo(world, name, x, y, false);
  }
  throw new Error(`Say where "${what}" is, in steps/overlays/layout-page.ts`);
});
const letGoAt = new WeakMap<World, Place>();
Then("a dashed box moves with the mouse", async (world: World) => {
  const moving = page(world).locator(".ol-stage > .ol-ph.moving");
  expect(await moving.count()).toBe(1);
  expect(
    await moving.evaluate((el) => (globalThis as unknown as { getComputedStyle(el: unknown): { outlineStyle: string } }).getComputedStyle(el).outlineStyle),
  ).toBe("dashed");
});
const guides = (world: World): Locator => page(world).locator(".ol-guide-v, .ol-guide-h");
Then("a blue guide line is showing", async (world: World) => expect(await guides(world).count()).toBeGreaterThan(0));
Then("no guide line is showing", async (world: World) => expect(await guides(world).count()).toBe(0));
ownWay("When", "I let go of {string}", async (world: World, name: string) => {
  if ((await stage(world).count()) === 0) return false;
  letGoAt.set(world, await seenAt(world, name));
  await page(world).mouse.up();
  await world.moment();
});
Then("{string} stays where I let go of it, with no jump", async (world: World, name: string) => {
  const before = letGoAt.get(world)!;
  const now = await seenAt(world, name);
  for (const side of ["x", "y"] as const) expect(Math.abs(now[side] - before[side]), `it was at ${before[side]}, and is at ${now[side]}`).toBeLessThan(1);
  // And it is kept there, and not only drawn there.
  const said = (await (await only(world, name)).getAttribute("aria-label"))!.match(/-?\d+/g)!.map(Number);
  const { layouts } = await (await world.client()).request("overlayLayouts.get", {});
  const { widgets } = await (await world.client()).request("overlayWidgets.list", { layout: layouts[0]!.id });
  const id = await (await only(world, name)).getAttribute("data-widget");
  expect(widgets.find((one) => one.id === id)).toMatchObject({ x: said[0], y: said[1] });
});
When("I hold down the key {string}", async (world: World, key: string) => {
  await page(world).keyboard.down(key);
});

Then("{string} is in the middle of the preview", async (world: World, name: string) => {
  const { x, y, width, height } = await seenAt(world, name);
  const { canvas } = await onPage(world);
  expect(Math.abs(x + width / 2 - canvas.width / 2), "from side to side").toBeLessThan(2);
  expect(Math.abs(y + height / 2 - canvas.height / 2), "up and down").toBeLessThan(2);
});
Then("{string} and {string} don't overlap in the preview", async (world: World, one: string, other: string) => {
  const [a, b] = [await seenAt(world, one), await seenAt(world, other)];
  const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  expect(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)}`).toBe(true);
});
/** Those with a line round them or their name beside them, whichever of the two. */
const marked = (world: World): Promise<string[]> =>
  boxes(world).evaluateAll((all) => {
    interface El {
      getAttribute(name: string): string;
      querySelector(selector: string): El | null;
    }
    const styleOf = (el: unknown): { outlineStyle: string; display: string } =>
      (globalThis as unknown as { getComputedStyle(this: void, el: unknown): { outlineStyle: string; display: string } }).getComputedStyle(el);
    return (all as unknown as El[])
      .map((el) => ({
        name: el.getAttribute("aria-label").replace(/: -?\d+, .*$/, ""),
        line: styleOf(el).outlineStyle !== "none",
        says: styleOf(el.querySelector(".ol-name")!).display !== "none",
      }))
      .filter(({ line, says }) => line || says)
      .map(({ name, line, says }) => `${name}${line ? "" : ", without an outline"}${says ? "" : ", without its name"}`);
  });
Then("only {string} has an outline and its name in the preview", async (world: World, name: string) => expect(await marked(world)).toEqual([name]));
Then("{string} has a corner to size it by", async (world: World, name: string) =>
  expect(await (await only(world, name)).locator(".ol-handle").isVisible()).toBe(true),
);
Then("no widget is chosen", async (world: World) => {
  expect(await marked(world)).toEqual([]);
  expect(await page(world).locator(".ol-list [role=option][aria-selected=true]").count()).toBe(0);
});
/** By the colours the overlay in it has: those of its alerts, which every theme has its own of. */
Then("the preview is drawn in the theme {string}", async (world: World, name: string) => {
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  const mine = themes.find((one) => one.name === name);
  const { parts } = themeDrawn(mine ? { ...plainTheme(undefined), own: ownThemeLook(mine) } : plainTheme(await themeCalled(world, name)));
  const { alerts } = parts;
  const wanted = { card: alerts.colour, words: alerts.text, accent: alerts.accent };
  await world.time.sees(
    async () => {
      const drawn = await page(world).evaluate(() => {
        type Styled = { style: { getPropertyValue(name: string): string } } | null | undefined;
        interface El {
          shadowRoot: { querySelector(selector: string): Styled } | null;
          querySelector(selector: string): { contentDocument: { documentElement: Styled } | null } | null;
        }
        const { document } = globalThis as unknown as {
          document: { querySelector(selector: string): El | null; querySelectorAll(selector: string): Iterable<El> };
        };
        const player = document.querySelector(".ol-stage .op-player");
        // The small pictures in a dialog are drawn a widget at a time, each with only the colours it asks for: none has the accent.
        const small = [...document.querySelectorAll("dialog .stage .ss-drawn")].map(
          (one) => one.shadowRoot?.querySelector("html") ?? one.querySelector("iframe")?.contentDocument?.documentElement,
        );
        return (player ? [player.shadowRoot?.querySelector(".ss-stage")] : small).map((one) => ({
          card: one?.style.getPropertyValue("--ss-card"),
          words: one?.style.getPropertyValue(player ? "--ss-card-fg" : "--ss-card-text"),
          accent: one?.style.getPropertyValue("--ss-accent-2") ?? "",
          small: !player,
        }));
      });
      if (!drawn.some((one) => one.card === wanted.card && one.words === wanted.words && (one.small || one.accent === wanted.accent)))
        throw new Error(`It is drawn with ${JSON.stringify(drawn)}, and not ${JSON.stringify(wanted)}`);
    },
    100,
    5_000,
  );
});

// ------------------------------------------------------------ the settings of the one I chose

export const settings = (world: World): Locator => page(world).locator("section.ol-props");
/** The widget they are of: the first of their headings. */
export const settingsOf = async (world: World): Promise<string | undefined> => (await settings(world).getByRole("heading", { level: 2 }).allInnerTexts())[0];
Then("the settings of {string} are open", (world: World, name: string) =>
  world.time.sees(async () => expect({ "the settings that are open": await settingsOf(world) }).toEqual({ "the settings that are open": name }), 100, 2_000),
);
Then("the keyboard is in the settings of {string}", async (world: World, name: string) => {
  expect(await settingsOf(world)).toBe(name);
  expect(await settings(world).locator(":focus").count(), `the keyboard is on: ${await here(world).focus()}`).toBe(1);
});
const PLACES = ["Across", "Down", "Width", "Height"];
/** What else is in that part. */
const IN_PLACE = new Set(["Forward", "Back", "Reset position", "Lock in place", "Anchor"]);
/** They are in a part that a person opens to read them. The keyboard stays on what it was on: a look moves nothing. */
const opensPlace = async (world: World): Promise<void> => {
  const fold = page(world).locator("button.ol-fold");
  if ((await fold.count()) === 1 && (await fold.getAttribute("aria-expanded")) === "false")
    await fold.evaluate((el) => {
      interface Focus {
        focus(): void;
      }
      const { document } = globalThis as unknown as { document: { activeElement: Focus | null } };
      const was = document.activeElement;
      (el as unknown as { click(): void }).click();
      was?.focus();
    });
};
/** The drop-down beside the page's name: the workspace whose layouts these are. Its menu has "Your layouts" over it. */
const workspaces = (world: World): Locator => page(world).locator("button.gl-pick");
const YOURS = "Your layouts";
const opensWorkspaces = async (world: World): Promise<void> => {
  await workspaces(world).click();
  await world.moment();
};
ownWay("When", "I open {string}", (world: World, name: string) => (name === YOURS ? opensWorkspaces(world) : Promise.resolve(false)));
ownWay("When", "I press/pressed {string} on {string}", async (world: World, name: string, on: string) => {
  if (on !== YOURS) return false;
  await page(world).locator(".ol-groups").getByRole("button", { name }).last().click();
  await world.moment();
});
ownWay("When", "I choose/chose {string} in the menu of {string}", async (world: World, choice: string, of: string) => {
  if (of !== YOURS) return false;
  await opensWorkspaces(world);
  await here(world).press(choice);
});
ownWay("Then", "the keyboard is on {string}", async (world: World, name: string) => {
  if (name !== YOURS) return false;
  expect(await workspaces(world).and(page(world).locator(":focus")).count(), `the keyboard is on: ${await here(world).focus()}`).toBe(1);
});
const says = async (world: World, name: string, words: string): Promise<unknown> => {
  if (name === YOURS)
    return world.time.sees(async () => expect({ [name]: (await workspaces(world).innerText()).trim() }).toEqual({ [name]: words }), 100, 2_000);
  const choice = page(world)
    .locator("[role^=menuitem]")
    .filter({ visible: true })
    .filter({ has: page(world).getByText(name, { exact: true }) });
  // What a choice is about is under it, and read with it.
  const about = async (): Promise<string> => {
    const id = await choice.getAttribute("aria-describedby");
    return id === null ? "" : page(world).locator(`[id="${id}"]`).innerText();
  };
  if ((await choice.count()) === 1)
    return expect({ [name]: `${await choice.innerText()}\n${await about()}` }).toEqual({ [name]: expect.stringContaining(words) as string });
  if ((await stage(world).count()) === 0) return false;
  // The eye and the lock of its row say so to whoever points at them.
  if (/^(?:Hidden|Locked)\. /.test(words)) {
    // It may be there already, and has pressed it: what is said beside it comes up as the mouse comes in.
    await page(world).mouse.move(0, 0);
    await (await row(world, name)).getByRole("button", { name: words.startsWith("Hidden") ? /^Show / : /^Lock / }).hover();
    return world.time.sees(async () => expect({ [name]: await here(world).tip() }).toEqual({ [name]: words }), 100, 2_000);
  }
  if (!PLACES.includes(name)) return false;
  await opensPlace(world);
  const box = page(world).getByRole("textbox", { name: `${name}, pixels` });
  await world.time.sees(async () => expect({ [name]: await box.inputValue() }).toEqual({ [name]: words }), 100, 2_000);
};
ownWay("Then", "{string} says {string}", says);
ownWay("Then", "these say:", async (world: World, { rows }: Under) => {
  if ((await stage(world).count()) === 0) return false;
  for (const { what = "", says: words = "" } of rows) if ((await says(world, what, words)) === false) await here(world).saysOf(what, words);
});
ownWay("When", "I type/typed {string} in {string}", async (world: World, words: string, box: string) => {
  if (!PLACES.includes(box) || (await stage(world).count()) === 0) return false;
  await opensPlace(world);
  await page(world)
    .getByRole("textbox", { name: `${box}, pixels` })
    .fill(words);
  await world.moment();
});
Then("{string} is closed", async (world: World, name: string) => expect(await here(world).isUnfolded(name)).toBe(false));
When("I scroll to the end of the settings", async (world: World) => {
  await settings(world).evaluate((el) => (el as unknown as { scrollTo(x: number, y: number): void; scrollHeight: number }).scrollTo(0, 1e6));
  await settings(world)
    .locator(".ol-props-foot")
    .evaluate((el) => (el as unknown as { scrollIntoView(how: object): void }).scrollIntoView({ block: "end" }));
  await world.moment();
});

// ------------------------------------------------------------ adding, and the list of them

When("I add the widget {string}", async (world: World, name: string) => {
  await here(world).press("Add widget");
  const menu = page(world).getByRole("menu", { name: "Add a widget" });
  await menu
    .getByRole("menuitem", { name: new RegExp(`^${plain(name)}(?!\\w)`) })
    .first()
    .click();
  await world.moment();
});
const row = async (world: World, name: string): Promise<Locator> => {
  const all = page(world).locator(".ol-list").getByRole("option");
  const it = all.filter({ has: page(world).locator(".ol-item-name").getByText(name, { exact: true }) });
  if ((await it.count()) !== 1) throw new Error(`There are ${await it.count()} of "${name}" in the list. It has: ${(await all.allInnerTexts()).join(" · ")}`);
  return it;
};
/** In a narrow window it is behind "All widgets". */
const showsList = async (world: World): Promise<void> => {
  const all = page(world).getByRole("button", { name: "All widgets" });
  if (!(await page(world).locator(".ol-list-col").isVisible()) && (await all.count()) === 1) await all.click();
};
ownWay("When", "I choose/chose {string}", async (world: World, name: string) => {
  // What is asked, and what a menu offers, come before what is behind them.
  if ((await page(world).locator("dialog:modal, [role=menu]:visible").count()) > 0) return false;
  // The settings of one are open where the list was.
  if ((await stage(world).count()) === 1 && (await boxOf(world, name).count()) === 1) await showsList(world);
  const options = page(world).locator(".ol-list").getByRole("option");
  const inList = options.filter({ has: page(world).locator(".ol-item-name").getByText(name, { exact: true }) });
  if ((await inList.count()) !== 1) return false;
  await showsList(world);
  await (await row(world, name)).click();
  await world.moment();
});
When("I press the eye on {string}", async (world: World, name: string) => {
  await showsList(world);
  await (await row(world, name)).getByRole("button", { name: `Show ${name} in this layout` }).click();
  await world.moment();
});
/** With Tab to the list, which is one stop. Whoever is in it already goes out and comes in again. */
async function tabsToList(world: World): Promise<void> {
  const { keyboard } = page(world);
  const isInList = (): Promise<boolean> =>
    page(world)
      .locator(".ol-list [role=option]:focus")
      .count()
      .then((count) => count > 0);
  if (await isInList()) await keyboard.press("Shift+Tab");
  for (let steps = 0; steps < 200 && !(await isInList()); steps++) await keyboard.press("Tab");
  await world.moment();
}
ownWay("When", "I go to {string} with the keyboard", async (world: World, name: string) => {
  if (name !== "In this layout") return false;
  await showsList(world);
  await tabsToList(world);
});
When("I go to the row of {string} with the keyboard", async (world: World, name: string) => {
  await showsList(world);
  const it = await row(world, name);
  const { keyboard } = page(world);
  const isOn = (): Promise<boolean> => it.evaluate((el) => el === (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement);
  // And from there with the arrows.
  await tabsToList(world);
  await keyboard.press("Home");
  for (let steps = 0; steps < 60 && !(await isOn()); steps++) await keyboard.press("ArrowDown");
  if (!(await isOn())) throw new Error(`The keyboard never got to "${name}". It is on: ${await here(world).focus()}`);
  await world.moment();
});
When("I move {string} above {string}", async (world: World, name: string, other: string) => {
  await showsList(world);
  await (await row(world, name)).dragTo(await row(world, other));
  await world.moment();
});
Then("{string} has a lock beside its name", async (world: World, name: string) => {
  expect(await (await only(world, name)).locator(".ol-name svg, .ol-name .i").count(), `locks on ${name} in the preview`).toBeGreaterThan(0);
  const locks = (await row(world, name)).getByRole("button", { name: `Lock ${name} in place` });
  if (await locks.isVisible()) expect(await locks.getAttribute("aria-pressed")).toBe("true");
});
Then("{string} is grey", async (world: World, name: string) => {
  await showsList(world);
  const grey = await (await row(world, name)).locator(".ol-item-name").evaluate((el) => {
    const one = el as unknown as { closest(selector: string): object | null; parentElement: { closest(selector: string): object | null } };
    const styleOf = (el: unknown): { opacity: string; color: string } =>
      (globalThis as unknown as { getComputedStyle(this: void, el: unknown): { opacity: string; color: string } }).getComputedStyle(el);
    const usual = (globalThis as unknown as { document: { querySelector(selector: string): object | null } }).document.querySelector(
      ".ol-item:not(.ol-hidden) .ol-item-name",
    );
    return { faint: Number(styleOf(one).opacity) < 1, colour: styleOf(one).color, usual: usual ? styleOf(usual).color : "" };
  });
  expect(grey.faint || grey.colour !== grey.usual, JSON.stringify(grey)).toBe(true);
});
/** The widgets that have a place of their own, and under them those that fill the picture. */
const PARTS: Record<string, string> = {
  "In this layout": ".ol-list > [role=option]",
  "Fills the whole canvas": ".ol-list-whole [role=option]",
  Widgets: ".ol-list [role=option]:not(.ol-effects)",
};
const inPart = async (world: World, name: string): Promise<string[] | null> => {
  const part = PARTS[name];
  if (part === undefined || (await stage(world).count()) === 0) return null;
  await showsList(world);
  return page(world).locator(part).locator(".ol-item-name .t").allInnerTexts();
};
ownWay("Then", "{string} {is} in the list {string}", async (world: World, name: string, is: boolean, list: string) => {
  const names = await inPart(world, list);
  if (names === null) return false;
  expect({ [name]: names.includes(name), among: names.length > 0 }).toEqual({ [name]: is, among: true });
});

// ------------------------------------------------------------ the scenes, and names

/** The scenes to tick, in the question about where a layout shows. Null while it isn't asked. */
async function scenesToTick(world: World): Promise<string[] | null> {
  const scenes = page(world)
    .getByRole("dialog")
    .getByRole("group", { name: /^Scenes that show / });
  return (await scenes.count()) === 1 ? (await scenes.locator(".ol-tick-row b").allInnerTexts()).map((one) => one.trim()) : null;
}
ownWay("Then", "the list has:", async (world: World, { rows }: Under) => {
  const scenes = await scenesToTick(world);
  return scenes ? expect(scenes).toEqual(rows.map(({ scene }) => scene)) : false;
});
ownWay("Then", "{string} {is} in the list", async (world: World, name: string, is: boolean) => {
  const scenes = await scenesToTick(world);
  return scenes ? expect({ name, in: scenes.includes(name), scenes }).toEqual({ name, in: is, scenes }) : false;
});
ownWay("Then", "the list {string} has:", async (world: World, name: string, { rows }: Under) => {
  // On the row over a layout: the names of its scenes, one beside the other.
  const shows = page(world).getByRole("group", { name: /^Where .* shows$/ });
  if (name === "Shows on" && (await shows.count()) === 1)
    return expect((await shows.locator(".chip").allInnerTexts()).map((one) => one.trim())).toEqual(rows.map(({ scene }) => scene));
  const menu = page(world)
    .getByRole("menu")
    .filter({ visible: true })
    .filter({ has: page(world).getByText(name, { exact: true }) });
  if ((await menu.count()) === 1) {
    const all = await menu.locator("[role^=menuitem]").allInnerTexts();
    return expect(all.map((one) => one.trim().split("\n")[0])).toEqual(rows.map((row) => Object.values(row)[0]));
  }
  if (name === "Layouts" && rows.every((row) => "layout" in row)) return expect(await layoutsOver(world)).toMatchObject(rows);
  const names = await inPart(world, name);
  if (names === null) return false;
  expect(names).toEqual(rows.map(({ widget }) => widget));
});
/** The layouts of the workspace that is open, by their tabs; the scenes of each, once it is open. */
async function layoutsOver(world: World): Promise<Record<string, string>[]> {
  const tabs = page(world).getByRole("tablist", { name: "Layouts" }).getByRole("tab");
  const all = [];
  for (const words of await tabs.allInnerTexts()) {
    const layout = words.split("\n")[0]!.trim();
    await opensLayout(world, layout);
    const chips = await page(world)
      .getByRole("group", { name: /^Where .* shows$/ })
      .locator(".chip")
      .allInnerTexts();
    const lit = await tabs
      .filter({ hasText: layout })
      .filter({ has: page(world).getByTitle("Showing in OBS now") })
      .count();
    all.push({ layout, scenes: chips.map((one) => one.trim()).join(", ") || "none", "green dot": lit > 0 ? "yes" : "no" });
  }
  return all;
}
const nameBox = (world: World, box: string): Locator => page(world).locator("dialog:modal").getByRole("textbox", { name: box });
When("I type a name of {int} letters in {string}", async (world: World, many: number, box: string) => {
  await nameBox(world, box).fill("");
  // Letter by letter, as the box itself stops at the last it takes.
  await nameBox(world, box).pressSequentially("abcdefghij".repeat(Math.ceil(many / 10)).slice(0, many));
  await world.moment();
});
Then("{string} has {int} letters", async (world: World, box: string, many: number) => expect((await nameBox(world, box).inputValue()).length).toBe(many));
Then("the count under {string} says {string}", async (world: World, box: string, says: string) => {
  const field = page(world)
    .locator("dialog:modal .field")
    .filter({ has: page(world).getByRole("textbox", { name: box }) });
  const [count = ""] = /\d+ of \d+/.exec(await field.innerText()) ?? [];
  expect(count).toBe(says);
});
interface El {
  innerText: string;
  parentElement: El;
  shadowRoot: { querySelector(selector: string): El | null; children: Iterable<El> } | null;
  querySelectorAll(selector: string): Iterable<El>;
  matches(selector: string): boolean;
  getBoundingClientRect(): { x: number; y: number; width: number; height: number };
}
export interface Drawn {
  words: string;
  box: { x: number; y: number; width: number; height: number };
}
/** One widget of the overlay in the picture, as it is on the screen now. */
export async function drawnOf(world: World, name: string): Promise<Drawn> {
  const id = await (await only(world, name)).getAttribute("data-widget");
  const found = await page(world).evaluateHandle((slot) => {
    const player = (globalThis as unknown as { document: { querySelector(selector: string): El | null } }).document.querySelector(".ol-stage .op-player");
    return player?.shadowRoot?.querySelector(`slot[name="${slot}"]`)?.parentElement ?? null;
  }, `w-${id}`);
  const it = found.asElement() as ElementHandle<unknown> | null;
  if (!it) throw new Error(`The overlay in the preview has no "${name}"`);
  const { words, box } = await it.evaluate((el) => {
    // A built-in theme's HTML for it is in a part of its own, which the words of the whole leave out.
    const wordsIn = (one: El): string =>
      [
        one.innerText,
        ...[...one.querySelectorAll("*")].flatMap(({ shadowRoot }) => [...(shadowRoot?.children ?? [])].filter((part) => !part.matches("style")).map(wordsIn)),
      ].join(" ");
    const one = el as El;
    const { x, y, width, height } = one.getBoundingClientRect();
    return { words: wordsIn(one), box: { x, y, width, height } };
  });
  // My own HTML for it is in a page of its own.
  const pages = await Promise.all((await it.$$("iframe")).map((frame) => frame.contentFrame()));
  const inside = await Promise.all(
    pages.map(async (one) => one?.evaluate(() => (globalThis as unknown as { document: { body: El } }).document.body.innerText)),
  );
  return { words: [words, ...inside].join(" ").replace(/\s+/g, " ").trim(), box };
}
/** By its settings: the picture has made-up amounts. */
Then("the goal bars say:", async (world: World, { rows }: Under) => {
  // Each layout is looked at, and then what was open is open again.
  const [was = ""] = await page(world).getByRole("tablist", { name: "Layouts" }).getByRole("tab", { selected: true }).allInnerTexts();
  const chosen = await settingsOf(world);
  for (const { layout = "", says: words = "" } of rows) {
    await opensLayout(world, layout);
    await choosesIn(world, "Goal bar");
    const box = settings(world).getByLabel(/^So far/);
    const money = settings(world).getByLabel(/^Money/);
    await world.time.sees(
      async () => {
        const format = new Intl.NumberFormat("en-GB", {
          style: "currency",
          currency: await money.inputValue(),
          currencyDisplay: "narrowSymbol",
          minimumFractionDigits: 0,
        });
        expect({ [layout]: format.format(Number(await box.inputValue())) }).toEqual({ [layout]: words });
      },
      100,
      2_000,
    );
  }
  await opensLayout(world, was.split("\n")[0]!.trim());
  if (chosen !== undefined) await choosesIn(world, chosen);
});
/** The buttons over the picture that stay in: whoever hears the page hears whether they are. */
ownWay("When", "I turn/turned {switch} {string}", async (world: World, on: boolean, name: string) => {
  if (IN_PLACE.has(name)) await opensPlace(world);
  const toggle = page(world)
    .locator("button[aria-pressed]")
    .and(page(world).getByRole("button", { name, exact: true }));
  if ((await toggle.count()) !== 1) return false;
  if ((await toggle.getAttribute("aria-pressed")) !== String(on)) await toggle.click();
  await world.moment();
  expect({ [name]: await toggle.getAttribute("aria-pressed") }).toEqual({ [name]: String(on) });
});
ownWay("Then", "{string} is {switch}", async (world: World, name: string) => {
  if (IN_PLACE.has(name)) await opensPlace(world);
  return false;
});
ownWay("Then", "{string} is set to {string}", async (world: World, name: string, to: string) => {
  if (name !== "Anchor") return false;
  await opensPlace(world);
  // Nine squares without words: each has its name for whoever hears the page, and beside the mouse.
  const chosen = settings(world).getByRole("radiogroup", { name }).getByRole("radio", { checked: true });
  expect({ [name]: await chosen.getAttribute("aria-label") }).toEqual({ [name]: to });
});
ownWay("When", "I remove the widget {string} from the layout {string}", async (world: World, widget: string, name: string) => {
  if (!world.windows.isOpen() || (await workspaces(world).count()) === 0) return false;
  // Of the workspace that is open: others may have a layout of that name.
  const { id } = await workspaceCalled(world, (await workspaces(world).innerText()).trim());
  await removes(world, widget, (await layoutNamed(world, name, id)).id);
});
ownWay("When", "I choose/chose {string} for {string}", async (world: World, _choice: string, name: string) => {
  if (IN_PLACE.has(name)) await opensPlace(world);
  return false;
});
/** Which counter to add: a question with its choices in a row each. */
ownWay("Then", "I can choose these for {string}:", async (world: World, name: string, { rows }: Under) => {
  const question = page(world).getByRole("dialog", { name });
  if ((await question.getByRole("radio").count()) === 0) return false;
  expect((await question.locator("label:has(input[type=radio]) .grow").allInnerTexts()).map((one) => one.trim())).toEqual(rows.map(({ choice }) => choice));
});
ownWay("Then", "the page says {string}", async (world: World, words: string) => {
  if (/^Layer \d/.test(words)) await opensPlace(world);
  // Said beside the mouse, of what it points at.
  return (await here(world).tip()).includes(words) ? undefined : false;
});
ownWay("When", "I press/pressed {string}", async (world: World, name: string) => {
  if (IN_PLACE.has(name)) await opensPlace(world);
  // It is among a layout's scenes and its address, which the page opens first.
  if (name === "Choose scenes…" && !(await here(world).offers(name))) await here(world).press("Scenes and address…");
  return false;
});
