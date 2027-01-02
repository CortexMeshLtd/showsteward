/** How the Overlay layouts page looks: what the overlay in its picture has drawn, how the page uses its room, and where the keyboard stops. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { SAMPLE_CHAT } from "../../../../packages/protocol/src/index.js";
import { at, beforeWhen, type Under } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";
import { alertCalled } from "../shared/alerts.js";
import { layoutNamed } from "../shared/layouts.js";
import { hasOnly, widgetsOf } from "../shared/widgets.js";
import { drawnOf, only, picture, settings, settingsOf, stage, type Drawn } from "./layout-page.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const page = (world: World) => here(world).page;

// ------------------------------------------------------------ what the overlay in the picture has drawn

/** It is drawn where its box is, and as large. */
async function isInItsPlace(world: World, name: string): Promise<Drawn> {
  const drawn = await drawnOf(world, name);
  const box = (await (await only(world, name)).boundingBox())!;
  for (const side of ["x", "y", "width", "height"] as const)
    expect(Math.abs(drawn.box[side] - box[side]), `${name}'s ${side}: drawn at ${drawn.box[side]}, in a box at ${box[side]}`).toBeLessThan(1.5);
  return drawn;
}
Then("the preview shows Chat with made-up lines and an alert, as large as on stream, over a drawn game", async (world: World) => {
  await world.time.sees(
    async () => {
      const { words } = await isInItsPlace(world, "Chat");
      const line = SAMPLE_CHAT.find((one) => words.toLowerCase().includes(one.name.toLowerCase()));
      expect(line, `someone made up says something in: ${words}`).toBeDefined();
      expect((await isInItsPlace(world, "Alerts")).words, "the words of an alert").not.toBe("");
    },
    250,
    3_000,
  );
  // Drawn for a stream of its size, and made smaller as a whole: a line of chat takes as much of the picture as on stream.
  const { at: whole, scale } = await picture(world);
  const large = await page(world).evaluate(() => {
    const { document, getComputedStyle: styleOf } = globalThis as unknown as {
      document: { querySelector(selector: string): { shadowRoot: { querySelector(selector: string): unknown } | null } | null };
      getComputedStyle: (el: unknown) => { transform: string };
    };
    return styleOf(document.querySelector(".ol-stage .op-player")?.shadowRoot?.querySelector(".ss-stage")).transform;
  });
  expect(Number(/matrix\(([\d.]+)/.exec(large)?.[1]), large).toBeCloseTo(1 / scale, 2);
  expect(whole.width).toBeGreaterThan(0);
  const game = await stage(world).evaluate(
    (el) => (globalThis as unknown as { getComputedStyle(this: void, el: unknown): { backgroundImage: string } }).getComputedStyle(el).backgroundImage,
  );
  expect(game).not.toBe("none");
});
/** What can be read in each, whatever the names and numbers in it are. */
const MADE_UP: Record<string, RegExp> = {
  "a poll with votes": /\d+ ?%|\d+ votes?/i,
  "a prediction with points in it": /\d+ ?%|\d.*points/i,
  "a hype train part way": /hype train|level \d/i,
  "a goal part way": /\d.*\d/,
  "a giveaway with names in it": /\d+ (?:in|entries|entered|people)|giveaway/i,
};
Then("the preview shows these, in their places and at their sizes:", async (world: World, { rows }: Under) => {
  for (const { widget = "", shows = "" } of rows) {
    const words = MADE_UP[shows];
    if (!words) throw new Error(`Say what "${shows}" looks like, in steps/overlays/layout-looks.ts`);
    await world.time.sees(async () => expect((await isInItsPlace(world, widget)).words, widget).toMatch(words), 250, 3_000);
  }
});
/**
 * Which part of the picture is another, for whoever has to find out why; null when it is the same to the eye. A corner that is
 * drawn once more can come out a shade or three of 255 lighter, a whole edge of it at a time. What moves differs by far more.
 */
const SHADES = 4;
const whereTheyDiffer = (world: World, before: Buffer, now: Buffer): Promise<string | null> =>
  page(world).evaluate(
    async ([shades, ...all]) => {
      interface Drawing {
        drawImage(picture: unknown, x: number, y: number): void;
        getImageData(x: number, y: number, width: number, height: number): { data: Uint8ClampedArray };
      }
      const { createImageBitmap, OffscreenCanvas } = globalThis as unknown as {
        createImageBitmap(this: void, of: Blob): Promise<{ width: number; height: number }>;
        OffscreenCanvas: new (width: number, height: number) => { getContext(kind: "2d"): Drawing };
      };
      const read = async (text: string) => {
        const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(text), (one) => one.charCodeAt(0))], { type: "image/png" }));
        const drawing = new OffscreenCanvas(picture.width, picture.height).getContext("2d");
        drawing.drawImage(picture, 0, 0);
        return { data: drawing.getImageData(0, 0, picture.width, picture.height).data, wide: picture.width, high: picture.height };
      };
      const [one, other] = [await read(all[0]), await read(all[1])];
      if (one.wide !== other.wide || one.high !== other.high) return `${one.wide} by ${one.high} before, and ${other.wide} by ${other.high} now`;
      const across: number[] = [];
      const down: number[] = [];
      let most = 0;
      for (let y = 0; y < one.high; y++)
        for (let x = 0; x < one.wide; x++) {
          const at = 4 * (y * one.wide + x);
          const by = Math.max(...[0, 1, 2].map((part) => Math.abs(one.data[at + part]! - other.data[at + part]!)));
          most = Math.max(most, by);
          if (by > shades) {
            across.push(x);
            down.push(y);
          }
        }
      const least = (from: number[]) => from.reduce((a, b) => Math.min(a, b), Infinity);
      const last = (from: number[]) => from.reduce((a, b) => Math.max(a, b), 0);
      if (across.length === 0) return null;
      return `${across.length} pixels, from ${least(across)}, ${least(down)} to ${last(across)}, ${last(down)} of ${one.wide} by ${one.high}, by ${most} of 255 at most`;
    },
    [SHADES, before.toString("base64"), now.toString("base64")] as const,
  );
/** The picture as it was when what I did last began. */
const looked = new WeakMap<World, Buffer>();
beforeWhen(/^nothing in the preview has moved$/, async (world) => {
  if (world.windows.isOpen() && (await stage(world).count()) > 0) looked.set(world, await stage(world).screenshot());
});
Then("nothing in the preview has moved", async (world: World) => {
  const before = looked.get(world);
  if (!before) throw new Error("The preview wasn't there before what I did last");
  const now = await stage(world).screenshot();
  const other = await whereTheyDiffer(world, before, now);
  if (other) throw new Error(`It isn't the same picture: ${other}`);
});

Given("these alerts are on:", async (world: World, { rows }: Under) => {
  const client = await world.client();
  const on = new Set(rows.map(({ alert = "" }) => alertCalled(alert) as string));
  for (const { id, type, enabled } of (await client.request("alerts.list", {})).alerts)
    if (enabled !== on.has(type)) await client.request("alerts.setEnabled", { id, enabled: on.has(type) });
});
When("I turn off all my alerts", async (world: World) => {
  const client = await world.client();
  for (const { id, enabled } of (await client.request("alerts.list", {})).alerts)
    if (enabled) await world.does(() => client.request("alerts.setEnabled", { id, enabled: false }));
});
/** What the picture's alert says for each of my alerts, by the names made up for it. */
async function alertsToPlay(world: World): Promise<{ kind: string | null; user: string; name: string }[]> {
  const client = await world.client();
  const [chosen = ""] = await page(world).getByRole("tablist", { name: "Layouts" }).getByRole("tab", { selected: true }).allInnerTexts();
  const { id } = await layoutNamed(world, chosen.split("\n")[0]!.trim());
  const { alerts } = await client.request("layoutDemo.drawing", { layout: id, theme: null });
  return alerts.map(({ name, sample }) => ({ kind: sample.alert, user: sample.values.user ?? "", name }));
}
Then("these alerts play in the preview, in their places, one after the other:", async (world: World, { rows }: Under) => {
  const all = await alertsToPlay(world);
  expect(all.map(({ kind }) => kind)).toEqual(rows.map(({ alert = "" }) => alertCalled(alert)));
  for (const { user, name } of all)
    // Each may take as long as the longest there is.
    await world.time.sees(async () => expect((await isInItsPlace(world, "Alerts")).words.toLowerCase(), name).toContain(user.toLowerCase()), 250, 30_000);
});
Then("one alert stands still in the preview", async (world: World) => {
  const [first] = await alertsToPlay(world);
  await world.time.sees(async () => expect((await drawnOf(world, "Alerts")).words.toLowerCase()).toContain(first!.user.toLowerCase()), 250, 3_000);
  const before = await stage(world).screenshot();
  await world.time.advance(10_000);
  const now = await stage(world).screenshot();
  const other = await whereTheyDiffer(world, before, now);
  if (other) throw new Error(`It isn't the same picture 10 seconds later: ${other}`);
});

// ------------------------------------------------------------ a full layout

Given("I have the layout {string}, with {int} widgets, these among them:", async (world: World, name: string, many: number, { rows }: Under) => {
  const layout = await world.overlay.layoutCalled(name);
  await hasOnly(world, layout, rows);
  // The others are out of the way of those: small, and along the bottom.
  // Effects has no place on it, and isn't counted.
  const counted = (await widgetsOf(world, layout)).filter((w) => !(w.type === "animation-stage" && w.props.lane === "effects"));
  for (let n = counted.length; n < many; n++)
    await world.puts((client) =>
      client.request("overlayLayout.add", { layout, widget: { type: "text-label", x: 40 + 150 * (n % 12), y: 980, width: 120, height: 60 } }),
    );
});
/** Whether the mouse was in it, at each place it stopped. */
const under = new WeakMap<World, boolean[]>();
When("I drag {string} across the picture", async (world: World, name: string) => {
  const it = await only(world, name);
  const box = (await it.boundingBox())!;
  const { at: whole } = await picture(world);
  const { mouse } = page(world);
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const seen: boolean[] = [];
  under.set(world, seen);
  await mouse.move(from.x, from.y);
  await mouse.down();
  for (let part = 1; part <= 8; part++) {
    const now = { x: from.x + ((whole.x + whole.width * 0.25 - from.x) * part) / 8, y: from.y + ((whole.y + whole.height * 0.6 - from.y) * part) / 8 };
    await mouse.move(now.x, now.y);
    await world.moment();
    const at = (await it.boundingBox())!;
    seen.push(now.x >= at.x && now.x <= at.x + at.width && now.y >= at.y && now.y <= at.y + at.height);
  }
  const to = (await it.boundingBox())!;
  expect(Math.hypot(to.x - box.x, to.y - box.y), "how far it went").toBeGreaterThan(whole.width / 8);
  await mouse.up();
  await world.moment();
});
Then("{string} is under the mouse all the way", (world: World) => expect(under.get(world)).toEqual(Array.from({ length: 8 }, () => true)));

// ------------------------------------------------------------ the room the page has

const boxOf = async (it: Locator): Promise<{ x: number; y: number; width: number; height: number }> => (await it.boundingBox())!;
const LAID_OUT: Record<string, (world: World, is: string) => Promise<string>> = {
  async "The preview"(world, is) {
    const { width } = await boxOf(stage(world));
    const least = Number(/^at least (\d+) pixels wide$/.exec(is)?.[1]);
    return width >= least ? is : `${Math.round(width)} pixels wide`;
  },
  async "The settings of Chat"(world) {
    expect(await settingsOf(world)).toBe("Chat");
    const [its, whole] = [await boxOf(settings(world)), await boxOf(stage(world))];
    return its.x >= whole.x + whole.width ? "on the right" : its.y >= whole.y + whole.height ? "under the preview" : `at ${its.x}, ${its.y}`;
  },
  async "The list of widgets"(world) {
    const list = page(world).locator(".ol-list-col");
    if (await list.isVisible()) {
      const [its, one] = [await boxOf(list), await boxOf(settings(world))];
      const beside = (its.x >= one.x + one.width || one.x >= its.x + its.width) && its.y < one.y + one.height && one.y < its.y + its.height;
      return beside ? "beside the settings" : `at ${its.x}, ${its.y}`;
    }
    return (await page(world).getByRole("button", { name: "All widgets" }).isVisible()) ? 'behind "All widgets"' : "nowhere";
  },
  async "The sidebar"(world) {
    return (await page(world).getByRole("navigation", { name: "Studio" }).isVisible()) ? "still there" : "not there";
  },
};
Then("the page is laid out like this:", async (world: World, { rows }: Under) => {
  const now = [];
  for (const { what = "", is = "" } of rows) {
    const read = LAID_OUT[what];
    if (!read) throw new Error(`Say where "${what}" is, in steps/overlays/layout-looks.ts`);
    now.push({ what, is: await read(world, is) });
  }
  expect(now).toEqual(rows);
});
const onlyIcons = async (world: World, names: string[]): Promise<{ y: number; height: number }[]> => {
  const all = [];
  for (const name of names) {
    const it = page(world)
      .getByRole("button", { name: new RegExp(`^${name}`) })
      .first();
    expect({ name, reads: (await it.innerText()).trim() }).toEqual({ name, reads: "" });
    expect(await it.locator("svg").first().isVisible(), `${name}'s icon`).toBe(true);
    all.push(await boxOf(it));
  }
  return all;
};
Then("{string} and {string} show only their icons", async (world: World, one: string, other: string) => void (await onlyIcons(world, [one, other])));
Then("these are only icons, in a row one line high:", async (world: World, { rows }: Under) => {
  const all = await onlyIcons(
    world,
    rows.map(({ what = "" }) => what),
  );
  const [first] = all;
  for (const { y, height } of all) expect(Math.abs(y + height / 2 - first!.y - first!.height / 2)).toBeLessThan(first!.height / 2);
  // All that is in that row with them, too.
  const high = await page(world)
    .getByRole("button", { name: new RegExp(`^${rows[0]!.what}`) })
    .first()
    .evaluate((el) => (el as unknown as { closest(selector: string): { clientHeight: number } }).closest("[role=toolbar], .row, header, div").clientHeight);
  expect(high, "how high the row is").toBeLessThan(first!.height * 2);
});

// ------------------------------------------------------------ the keyboard

Then("the keyboard is on a widget in the preview", async (world: World) =>
  expect(await page(world).locator(".ol-stage > .ol-ph:focus").count(), `the keyboard is on: ${await here(world).focus()}`).toBe(1),
);
const stops = new WeakMap<World, string[]>();
/** The part of the page the keyboard is in; null outside it, as in the sidebar. */
const partNow = (world: World): Promise<string | null> =>
  page(world).evaluate(() => {
    interface El {
      closest(selector: string): El | null;
      querySelector(selector: string): El | null;
      innerText: string;
      getAttribute(name: string): string | null;
    }
    const on = (globalThis as unknown as { document: { activeElement: El } }).document.activeElement;
    if (on.closest(".ol-toolbar")) return "the toolbar";
    if (on.closest(".ol-tabs")) return "the layout tabs";
    if (on.closest(".ol-stage")) return "the widgets in the preview";
    if (on.closest(".ol-props")) return `the settings of ${on.closest(".ol-props")!.querySelector("h2")?.innerText ?? "nothing"}`;
    if (on.closest(".ol-list")) return "the list";
    if (on.closest(".ol-seen")) return "Seen in";
    return on.closest(".ol-ed") ? on.innerText.trim() || on.getAttribute("aria-label") : null;
  });
When("I press Tab from the top of the page to its end", async (world: World) => {
  await page(world).evaluate(() => (globalThis as unknown as { document: { activeElement: { blur(): void } } }).document.activeElement.blur());
  const seen: string[] = [];
  let isIn = false;
  for (let presses = 0; presses < 200; presses++) {
    await page(world).keyboard.press("Tab");
    const part = await partNow(world);
    if (part === null && isIn) break;
    if (part === null) continue;
    isIn = true;
    if (part === "the list" || seen.at(-1) !== part) seen.push(part);
  }
  stops.set(world, seen);
  await world.moment();
});
Then("the keyboard stops at these, in this order:", (world: World, { rows }: Under) =>
  expect(stops.get(world)!.map((stop) => (stop === "the list" ? "the list, once" : stop))).toEqual(rows.map(({ stop }) => stop)),
);

// ------------------------------------------------------------ what there is

Given("I have these layouts:", async (world: World, { rows }: Under) => {
  for (const { name = "" } of rows) await world.overlay.layoutCalled(name);
});
/** Where they were at the start of the first thing I did. */
const places = new WeakMap<World, unknown>();
const placesNow = async (world: World): Promise<unknown> => {
  const client = await world.client();
  const { layouts } = await client.request("overlayLayouts.get", {});
  const all = await Promise.all(layouts.map(({ id }) => widgetsOf(world, id)));
  return all.flat().map(({ id, x, y, width, height }) => ({ id, x, y, width, height }));
};
beforeWhen(/^every widget is where it was$/, async (world) => {
  if (!places.has(world)) places.set(world, await placesNow(world));
});
Then("every widget is where it was", async (world: World) => {
  await world.time.settle();
  expect(await placesNow(world)).toEqual(places.get(world));
});
