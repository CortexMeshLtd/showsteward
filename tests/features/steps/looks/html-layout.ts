/** Where the parts of the page a look or its HTML is changed on are, in a window of any size, and what lies side by side on it. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { lookPlaceType, type LookType } from "../../../../packages/protocol/src/index.js";
import { themeRouteOf } from "../../../../apps/desktop/src/renderer/overlays/look-routes.js";
import { previewed } from "../../run/look-previews.js";
import { BUILT_IN, htmlCalled } from "../../run/own-html.js";
import type { DrawnWith } from "../../run/overlay-page.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const page = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ where its parts are

const named = (screen: Screen, name: string): Locator => screen.page.locator(`section[aria-label="${name}"]`);
/** The three parts of the page of HTML, which take turns where there is no room for them all. */
const PARTS: Readonly<Record<string, (screen: Screen) => Locator>> = {
  Preview: (screen) => screen.page.locator(".wl-prev"),
  Code: (screen) => named(screen, "The code"),
  "Values and checks": (screen) => screen.page.locator(".wl-info"),
};
page.Then("only {string} is in view", async (world: World, name: string) => {
  if (!(name in PARTS)) throw new Error(`The page of HTML has: ${Object.keys(PARTS).join(" · ")}`);
  const seen = [];
  for (const [part, find] of Object.entries(PARTS)) if (await find(here(world)).isVisible()) seen.push(part);
  expect(seen).toEqual([name]);
});

/** What else is on the page, by a scenario's words for it. */
const OTHER: Readonly<Record<string, (screen: Screen) => Locator>> = {
  "the settings": (screen) => screen.page.locator(".th-set"),
  "the code": (screen) => named(screen, "The code"),
  "the list of versions": (screen) => screen.page.getByRole("listbox", { name: "Versions" }),
};
/** The picture itself: the first there is, where two are compared. */
const picture = (screen: Screen): Locator => screen.page.locator(".wl-close, .te-stage, .al-stage").filter({ visible: true }).first();
/** A sound's small alert is in a corner of the picture of my stream. */
async function inCorner(screen: Screen, words: string): Promise<void> {
  const [, down, across] = /^at the (top|bottom)(?: (left|right))?$/.exec(words)!;
  const stage = screen.page.locator(".sn-stage").filter({ visible: true }).last();
  const [all, it] = [await screen.box(stage), await screen.box(stage.locator(".sn-look, .sn-sal, .ss-sound-alert").filter({ visible: true }))];
  const middle = { x: (it.x + it.width / 2 - all.x) / all.width, y: (it.y + it.height / 2 - all.y) / all.height };
  const place = [middle.y < 0.4 ? "top" : middle.y > 0.6 ? "bottom" : "middle", middle.x < 0.4 ? "left" : middle.x > 0.6 ? "right" : ""];
  expect(place, "where the small alert is").toEqual([down, across ?? ""]);
}
page.Then("the preview is {string}", async (world: World, where: string) => {
  const screen = here(world);
  if (where.startsWith("at the ")) return inCorner(screen, where);
  const now = await screen.box(picture(screen));
  const { width, height } = screen.page.viewportSize()!;
  if (where === "in view first") {
    // Before the other two, which take turns with it; the smallest window has room for the most of it.
    expect(now.y + now.height / 2, "the middle of the preview").toBeLessThan(height);
    for (const name of ["Code", "Values and checks"]) expect(await PARTS[name]!(screen).isVisible(), name).toBe(false);
    return;
  }
  if (where === "in view") {
    const all = now.x >= 0 && now.y >= 0 && now.x + now.width <= width + 1 && now.y + now.height <= height + 1;
    expect({ all, now }, "all of the preview can be seen").toMatchObject({ all: true });
    return;
  }
  const [, how, what] = /^(beside|over) (.+)$/.exec(where) ?? [];
  if (!what || !(what in OTHER)) throw new Error(`Say what "${where}" is, in steps/looks/html-layout.ts`);
  const other = await screen.box(OTHER[what]!(screen));
  const beside = now.y < other.y + other.height && other.y < now.y + now.height && (now.x + now.width <= other.x + 1 || other.x + other.width <= now.x + 1);
  const over = now.y + now.height <= other.y + 1;
  expect({ beside, over }, JSON.stringify({ preview: now, [what]: other })).toEqual({ beside: how === "beside", over: how === "over" });
});

// ------------------------------------------------------------ two of them side by side

/** Which kind the page is about. */
const kindHere = async (world: World, screen: Screen): Promise<LookType> => {
  const open = themeRouteOf(new URL(screen.page.url()).hash);
  // Or HTML an assistant suggests, in a question over any page.
  const [suggested] = (await (await world.client()).request("lookSuggestions.list", {})).waiting;
  if (!open?.at && suggested) return suggested.type;
  if (!open?.at) throw new Error("No widget or alert is open in the theme editor");
  return lookPlaceType(open.at);
};
/** What the picture in each column is drawn with: only what can be seen is drawn, so it is the one left when the others are out of sight. */
async function inColumns(world: World, columns: Locator): Promise<{ html: string; css: string; mine: boolean }[]> {
  const all: { html: string; css: string; mine: boolean }[] = [];
  const count = await columns.count();
  const others = async (nth: number, display: string): Promise<void> => {
    for (let one = 0; one < count; one++)
      if (one !== nth) await columns.nth(one).evaluate((it, to) => void ((it as unknown as { style: { display: string } }).style.display = to), display);
  };
  const drawn = (): DrawnWith[] => previewed(world).flatMap(({ drawnWith }) => drawnWith ?? []);
  // The page behind a question has pictures of its own: those that are left with every column out of sight.
  await others(-1, "none");
  const elsewhere = await columns.page().locator(".wl-stage").filter({ visible: true }).count();
  let behind: DrawnWith[] = [];
  // With none in sight at all, the last ones are left as they were.
  if (elsewhere > 0) await world.time.sees(() => expect((behind = drawn()), "pictures drawn beside the columns").toHaveLength(elsewhere), 100, 5_000);
  await others(-1, "");
  const inFront = (): DrawnWith[] => {
    const left = [...behind];
    return drawn().filter((one) => {
      const at = left.findIndex((it) => it.html === one.html && it.css === one.css && it.look === one.look);
      if (at >= 0) left.splice(at, 1);
      return at < 0;
    });
  };
  for (let nth = 0; nth < count; nth++) {
    // All of them first: one that comes back into sight is drawn again a moment later.
    await world.time.sees(() => expect(inFront(), "pictures drawn").toHaveLength(count), 100, 5_000);
    await others(nth, "none");
    await world.time.sees(
      () => {
        const one = inFront();
        expect(one, "pictures in one column").toHaveLength(1);
        const [{ html, css, look }] = one as [DrawnWith];
        all[nth] = { html, css, mine: look !== null };
      },
      100,
      5_000,
    );
    await others(nth, "");
  }
  return all;
}
page.Then("these are drawn side by side:", async (world: World, { rows }: Under) => {
  const screen = here(world);
  const kind = await kindHere(world, screen);
  // Two versions, or two of the cards to start from: one with nothing drawn on it isn't one of these.
  const columns = screen.page.locator(".wl-cmp > .col, .look-cmp > .col, .te-start-card:has(.te-start-stage)");
  await world.time.sees(
    async () => {
      // "On stream now: version 5": which one that is, too.
      const heads = (await columns.locator("h3, .te-start-stage + .row b").allInnerTexts()).map((words) =>
        words
          .trim()
          .toLowerCase()
          .replace(/^(on stream now): version \d+$/, "$1"),
      );
      expect(heads).toEqual(rows.map(({ what = "" }) => what.toLowerCase()));
    },
    100,
    5_000,
  );
  const wanted = await Promise.all(
    rows.map(async ({ HTML: name = "" }) => {
      if (name === BUILT_IN) return { mine: false };
      const { html, css } = await htmlCalled(world, name, kind);
      return { html, css, mine: true };
    }),
  );
  expect(await inColumns(world, columns)).toMatchObject(wanted);
  const [one, other] = [await screen.box(columns.nth(0)), await screen.box(columns.nth(1))];
  expect(one.y < other.y + other.height && other.y < one.y + one.height, "side by side").toBe(true);
});

page.Then("the page shows only the lines that change", async (world: World) => {
  const lines = here(world).page.locator(".wl-diff .wl-d, .look-diff .d");
  const code = (await here(world).page.locator(".look-diff").count()) > 0 ? "Code" : "Show the lines of";
  let changed = 0;
  for (const kind of ["HTML", "CSS"]) {
    await here(world).set(code, kind);
    const classes = await lines.evaluateAll((all) => all.map((one) => String((one as unknown as { className: string }).className)));
    // Each line that comes or goes, and at most two on each side of it to find the place by.
    const changes = classes.flatMap((name, nth) => (/\b(?:add|del)\b/.test(name) ? [nth] : []));
    const far = classes.filter((name, nth) => /^d$|is-same/.test(name.trim()) && !changes.some((at) => Math.abs(at - nth) <= 2));
    expect(far, `lines of the ${kind} that don't change`).toEqual([]);
    changed += changes.length;
  }
  expect(changed, "lines that change").toBeGreaterThan(0);
});

page.Then("the page has the colours and text that every widget shares", async (world: World) => {
  const screen = here(world);
  const settings = screen.page.getByRole("region", { name: "Widgets settings" });
  await screen.says("They share one style", screen.page.locator(".th-note"));
  for (const name of ["Accent", "Font"])
    expect((await screen.box(screen.page.locator(".th-set").getByText(name, { exact: true }).first())).height).toBeGreaterThan(0);
  expect(await settings.count(), "the settings of all widgets").toBe(1);
});
