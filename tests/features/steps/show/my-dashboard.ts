/** Laying out my dashboard: the panels where they are drawn, moved and sized by mouse and keyboard, and the bar at the top. */
import { expect } from "vitest";
import { addPanel, removePanel, shownLayout, withShown } from "../../../../apps/desktop/src/renderer/dashboard/layout-model.js";
import { DEFAULT_SIZES, minimumSize } from "../../../../apps/desktop/src/window/main-window.js";
import {
  DASHBOARD_PANELS,
  defaultLayout,
  layoutPanels,
  parseDashboardLayouts,
  tidyLayout,
  type DashboardLayout,
  type DashboardLayouts,
  type LayoutNode,
} from "../../../../packages/protocol/src/index.js";
import {
  aim,
  columns,
  dragEdge,
  dropZones,
  foldedInBar,
  foldOf,
  heads,
  holdPanel,
  isKeyboardIn,
  letGo,
  linesInView,
  outlines,
  panelBox,
  panelCell,
  placed,
  THE_BOARD,
  topBar,
  windowTitle,
  type Side,
  inHeader,
} from "../../run/dashboard-page.js";
import type { Screen } from "../../run/screen.js";
import { at, shape, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { PANELS } from "../shared/dashboard.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
shape("side", /left|right|top|bottom/, (side) => side as Side);

// ------------------------------------------------------------ a layout that is there before I come

const AREA = "dashboard-layout";
const saved = async (world: World): Promise<DashboardLayouts> =>
  parseDashboardLayouts((await (await world.client()).request("settings.get", { area: AREA })).value);
const save = async (world: World, value: DashboardLayouts): Promise<void> => {
  await (await world.client()).request("settings.set", { area: AREA, value });
  if (world.windows.isOpen()) await world.moment();
};
const edits = async (world: World): Promise<void> => {
  const dashboard = await world.windows.show("dashboard");
  if (!(await dashboard.sees("Editing layout"))) await dashboard.press("Edit layout");
};

Given("I am editing the {string} layout as it started", async (world: World, name: string) => {
  const kind = name.toLowerCase();
  if (kind !== "landscape" && kind !== "portrait") throw new Error(`"${name}" is no layout that ShowSteward starts with`);
  await save(world, { ...(await saved(world)), chosen: kind, picked: true, [kind]: defaultLayout(kind) });
  await edits(world);
});

/** The columns of a table as they stand side by side, or one above the other: a panel over two columns or rows has its name in both. */
const COLUMNS = ["one column", "left", "middle", "right"];
const inColumns = (rows: Record<string, string>[]): string[][] => {
  const names = COLUMNS.filter((name) => name in rows[0]!);
  if (names.length !== Object.keys(rows[0]!).length) throw new Error(`A dashboard has these columns: ${COLUMNS.join(", ")}`);
  return names.map((column) => rows.map((row) => row[column]!));
};
function treeOf(grid: string[][]): LayoutNode {
  const [first = []] = grid;
  if (grid.every((column) => column.every((name) => name === first[0]))) {
    const id = PANELS[first[0]!];
    if (!id) throw new Error(`The dashboard has no "${first[0]}" panel`);
    return { kind: "panel", id, size: 1, collapsed: false };
  }
  const cut = (all: string[][]): string[][][] | null => {
    for (let i = 1; i < all.length; i++)
      if (!all.slice(0, i).some((line) => line.some((name) => all.slice(i).flat().includes(name)))) return [all.slice(0, i), all.slice(i)];
    return null;
  };
  const beside = cut(grid);
  if (beside) return { kind: "split", direction: "row", size: 1, children: beside.map(treeOf) };
  const turned = (all: string[][]): string[][] => all[0]!.map((_, i) => all.map((line) => line[i]!));
  const above = cut(turned(grid));
  if (!above) throw new Error("These panels can't stand like that");
  return { kind: "split", direction: "column", size: 1, children: above.map((part) => treeOf(turned(part))) };
}
const isLaidOut = async (world: World, { rows }: Under): Promise<void> =>
  save(world, { ...(await saved(world)), chosen: "mine", picked: true, mine: { root: tidyLayout(treeOf(inColumns(rows))) } });
Given("my dashboard has:", isLaidOut);
Given("I am editing my layout, with:", async (world: World, under: Under) => {
  await isLaidOut(world, under);
  await edits(world);
});
const withAll = (layout: DashboardLayout, but: readonly string[] = []): DashboardLayout =>
  DASHBOARD_PANELS.filter((id) => !but.includes(id)).reduce(
    (now, id) => (layoutPanels(now.root).some((one) => one.id === id) ? now : addPanel(now, id, { board: DEFAULT_SIZES.dashboard.width, last: 0 })),
    layout,
  );
const hasEvery = async (world: World, but: readonly string[] = []): Promise<void> => {
  const now = await saved(world);
  await save(world, { ...withShown({ ...now, picked: true }, withAll(shownLayout(now), but)) });
  expect(layoutPanels(shownLayout(await saved(world)).root)).toHaveLength(DASHBOARD_PANELS.length - but.length);
};
Given("every panel is on my dashboard", (world: World) => hasEvery(world));
Given("every panel but {string} is on my dashboard", (world: World, name: string) => hasEvery(world, [PANELS[name]!]));
Given("the {panel} panel isn't on my dashboard", async (world: World, name: string) => {
  const now = await saved(world);
  await save(world, withShown({ ...now, picked: true }, removePanel(shownLayout(now), PANELS[name]!)));
});
Given("I am on the dashboard", (world: World) => world.windows.strip(false));

// ------------------------------------------------------------ where the panels are

/** Each panel once in a column, however many rows of the table it goes over. */
const once = (column: string[]): string[] => column.filter((name, i) => name !== column[i - 1]);
Then("my dashboard has:", async (world: World, { rows }: Under) => {
  await world.moment();
  expect(await columns(here(world))).toEqual(inColumns(rows).map(once));
});
Then("every panel's header has a grip, its name and a {string} menu", async (world: World, _dots: string) => {
  const all = await heads(here(world));
  expect(all.length).toBeGreaterThan(0);
  expect(all.map(({ name, grip, menu }) => ({ name, grip, menu }))).toEqual(all.map(({ name }) => ({ name: name || "no name", grip: true, menu: true })));
});
Then("the panels say, with a button:", async (world: World, { rows }: Under) => {
  for (const { panel = "", says = "", button = "" } of rows) {
    const cell = panelCell(here(world), panel);
    await here(world).says(says, cell);
    expect({ panel, button, can: await here(world).canPress(button, cell) }).toEqual({ panel, button, can: true });
  }
});
Then("every panel has a dashed outline", async (world: World) => {
  const all = await outlines(here(world));
  expect(all.length).toBeGreaterThan(0);
  expect(new Set(all)).toEqual(new Set(["dashed"]));
});
Then("{string} is only its header", async (world: World, name: string) => expect(await foldOf(here(world), name)).toBe("header"));
Then("{string} shows its list", async (world: World, name: string) => expect(await foldOf(here(world), name)).toBe("whole"));
/** Beside the strip there is nothing but it. */
Then("{string} takes the room it had", async (world: World, name: string) => {
  const all = await placed(here(world));
  const left = Math.min(...all.map(({ x }) => x));
  const right = Math.max(...all.map(({ x, width }) => x + width));
  const strip = all.find((one) => one.name !== name)!;
  const { width } = await panelBox(here(world), name);
  expect(right - left - width - strip.width).toBeLessThan(24);
});
/** Such rows as there are when many people did something. */
Then("the Activity panel shows at least {int} lines", async (world: World, lines: number) => {
  // One line each: a follow has a button beside it, and is a little taller.
  for (let i = 1; i <= 12; i++) await world.changeChannel({ title: `Part ${i} of the build` });
  await world.moment();
  expect(await linesInView(here(world), "Activity")).toBeGreaterThanOrEqual(lines);
});

Then("the Counters panel shows at least {int} of my counters", async (world: World, count: number) => {
  expect(await linesInView(here(world), "Counters")).toBeGreaterThanOrEqual(count);
});
Then("no panel needs the dashboard to be scrolled", async (world: World) => {
  const on = here(world);
  const { width, height } = on.page.viewportSize()!;
  const out = (await placed(on)).filter((it) => it.x < 0 || it.y < 0 || it.x + it.width > width || it.y + it.height > height);
  expect(out.map((it) => `${it.name} ends at ${Math.round(it.x + it.width)}, ${Math.round(it.y + it.height)}`)).toEqual([]);
});

// ------------------------------------------------------------ moving and sizing them

When("I hold the panel {string} over the {side} of {string}", (world: World, name: string, side: Side, of: string) => holdPanel(here(world), name, side, of));
const sizes = new WeakMap<World, Map<string, number>>();
/** How wide each is, before it is changed. */
const remember = async (world: World): Promise<void> => void sizes.set(world, new Map((await placed(here(world))).map(({ name, width }) => [name, width])));
When("I drag the panel {string} to the {side} of {string}", async (world: World, name: string, side: Side, of: string) => {
  const dashboard = await world.windows.show("dashboard");
  await holdPanel(dashboard, name, side, of);
  expect(await aim(dashboard)).toEqual({ lit: [`${side} of ${of}`], box: [name] });
  await letGo(dashboard);
});
Then("Chat, OBS and Activity have a drop zone on each side, and the board on each edge", async (world: World) => {
  const zones = await dropZones(here(world));
  const all = ["bottom", "left", "right", "top"];
  expect(Object.fromEntries(Object.entries(zones).map(([name, sides]) => [name, [...sides].sort()]))).toEqual({
    [THE_BOARD]: all,
    Chat: all,
    OBS: all,
    Activity: all,
  });
});
Then("the zone on the {side} of {string} is lit, with a box that says {string}", async (world: World, side: Side, of: string, name: string) => {
  expect(await aim(here(world))).toEqual({ lit: [`${side} of ${of}`], box: [name] });
});
const NEARLY = 2;
Then("{string} and {string} are as wide as each other", async (world: World, one: string, other: string) => {
  const [a, b] = [await panelBox(here(world), one), await panelBox(here(world), other)];
  expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(NEARLY);
});
When("I drag the edge between {string} and {string} to the left", async (world: World, one: string, other: string) => {
  await remember(world);
  await dragEdge(here(world), one, other, -60);
});
Then("{string} is wider and {string} is narrower", async (world: World, one: string, other: string) => {
  const then = sizes.get(world)!;
  const more = (await panelBox(here(world), one)).width - then.get(one)!;
  const less = then.get(other)! - (await panelBox(here(world), other)).width;
  expect({ [one]: more > 20, [other]: less > 20 }).toEqual({ [one]: true, [other]: true });
});
/** As far as the edge beside it goes. */
When("I make the panel {string} as narrow as it goes", async (world: World, name: string) => {
  const beside = (await placed(here(world))).filter(({ x }) => x > 0).sort((a, b) => a.x - b.x);
  const own = beside.find((one) => one.name === name)!;
  const next = beside.find(({ x }) => x >= own.x + own.width)!;
  await dragEdge(here(world), name, next.name, -own.width);
  expect((await panelBox(here(world), name)).width).toBeLessThan(own.width - 100);
  await remember(world);
});
Given("my panels are as wide as I like them", remember);
Then("every panel is as wide as I made it", async (world: World) => {
  const now = new Map((await placed(here(world))).map(({ name, width }) => [name, Math.round(width)]));
  expect(now).toEqual(new Map([...sizes.get(world)!].map(([name, width]) => [name, Math.round(width)])));
});
Then("{string} fills the window", async (world: World, name: string) => {
  const box = await panelBox(here(world), name);
  const { height } = here(world).page.viewportSize()!;
  // Beside the icons, which are always there.
  const { y, width } = await here(world).box(here(world).page.locator(".dash-board"));
  expect(box.width).toBeGreaterThan(width - 40);
  // All of the board's first view, but for the room round a panel.
  expect(box.height).toBeGreaterThan(height - y - 60);
});
const CHANGES: Record<string, (was: { width: number; height: number }, now: { width: number; height: number }) => number> = {
  wider: (was, now) => now.width - was.width,
  narrower: (was, now) => was.width - now.width,
  taller: (was, now) => now.height - was.height,
  shorter: (was, now) => was.height - now.height,
};
Then("these keys change its size:", async (world: World, { rows }: Under) => {
  for (const { key = "", ...rest } of rows) {
    const [[words, change]] = Object.entries(rest) as [[string, string]];
    const name = words.replace(/ is$/, "");
    const was = await panelBox(here(world), name);
    await here(world).key(key);
    await world.moment();
    expect({ key, [words]: CHANGES[change]!(was, await panelBox(here(world), name)) > 10 }).toEqual({ key, [words]: true });
  }
});
When("I press Tab until I have been through Chat", async (world: World) => {
  expect(await isKeyboardIn(here(world), "Chat")).toBe(true);
  for (let i = 0; i < 40 && (await isKeyboardIn(here(world), "Chat")); i++) await here(world).key("Tab");
  // The edge beside it comes after it.
  if (/^Edge between /.test(await here(world).focus())) await here(world).key("Tab");
});
/** The dashboard's window has become it, small as it is. */
Then("the compact strip opens", async (world: World) => {
  await world.moment();
  expect(await here(world).offers("Back to full dashboard")).toBe(true);
  expect(await here(world).page.locator(".dash-board").count()).toBe(0);
});

// ------------------------------------------------------------ the bars above them

/** What the scenarios call what has no name of its own there. */
const IN_BAR: Record<string, string> = { "Health pill": "status-pop-button" };
/** What is there whoever is signed in to what. */
const ALWAYS = /^(Offline|Help\b.*|Panic\b.*|Troubleshooting.*|)$/;
Then("the top bar has, from left to right:", async (world: World, { rows }: Under) => {
  const bar = await topBar(here(world));
  const wanted = rows.map(({ what = "" }) => what);
  const called = (one: (typeof bar)[number]): string =>
    Object.keys(IN_BAR).find((name) => IN_BAR[name] === one.id) ?? (one.id === "ads-button" ? one.words : one.name);
  const is = bar.map(called).filter((name) => !ALWAYS.test(name));
  if (is.join("\n") !== wanted.join("\n")) throw new Error(`The top bar has:\n  ${is.join("\n  ")}`);
});
Then("the title bar says {string}", async (world: World, words: string) => {
  await world.moment();
  expect(await windowTitle(here(world))).toBe(words);
});
/** Only what is in front of me: no game there. */
Then("the title bar has no category", async (world: World) => expect(await windowTitle(here(world))).toBe("Dashboard"));
Then("the top bar is one row, with {string} last at its right end", async (world: World, name: string) => {
  const bar = (await topBar(here(world))).filter(({ height }) => height > 0);
  const middle = bar.map(({ y, height }) => y + height / 2);
  expect(Math.max(...middle) - Math.min(...middle)).toBeLessThan(8);
  const last = bar.at(-1)!;
  expect(last.name).toContain(name);
  const { width } = here(world).page.viewportSize()!;
  expect(last.right).toBeLessThanOrEqual(width);
  expect(last.right).toBeGreaterThan(width - 24);
});
Then("nothing scrolls sideways", async (world: World) => expect(await here(world).sticksOut()).toEqual([]));
Then("every panel's header is one row, all as tall as each other", async (world: World) => {
  const all = await heads(here(world));
  expect(all.length).toBeGreaterThan(1);
  expect(all.filter(({ rows }) => rows !== 1).map(({ name }) => name)).toEqual([]);
  expect(new Set(all.map(({ height }) => height)).size, JSON.stringify(all.map(({ name, height }) => [name, height]))).toBe(1);
});
/** What the panels with more in their headers than fits have, by what the header says of each: its words there, or in its menu. */
const IN_A_HEADER: Record<string, readonly RegExp[]> = {
  Chat: [/^(Chatters|\d+ (chatters|people|in chat))/i, /^Raid/, /modes|^Chat:|only|Slow/i],
  Activity: [/^(Show|All\b)/, /^Run/, /^Test/],
};
Then('what no longer fits in a panel\'s header is in its "…" menu', async (world: World) => {
  let moved = 0;
  for (const [panel, all] of Object.entries(IN_A_HEADER)) {
    const seen = await inHeader(here(world), panel);
    await here(world).openMenuOf(panel);
    const menu = [...(await here(world).menu()).keys()];
    for (const what of all) {
      const [there, inMenu] = [seen.some((words) => what.test(words)), menu.some((words) => what.test(words))];
      expect(
        { panel, what: String(what), there, inMenu, once: there !== inMenu },
        `its header: ${seen.join(" · ")}; its menu: ${menu.join(" · ")}`,
      ).toMatchObject({ once: true });
      if (inMenu) moved++;
    }
    await here(world).key("Escape");
  }
  expect(moved, "how many have moved into a menu").toBeGreaterThan(0);
});

/** What each thing in the bar has become by now, told by what is to be seen of it. */
interface Bar {
  numbers: number;
  words: Map<string, string>;
}
const barNow = async (world: World): Promise<Bar> => {
  const page = here(world).page.locator("#topbar");
  const seen = async (selector: string): Promise<boolean> => (await page.locator(selector).filter({ visible: true }).count()) > 0;
  const gone = async (name: string, selector: string): Promise<[string, string]> => [name, (await seen(selector)) ? "there" : "gone"];
  return {
    numbers: await page.locator(".stat").filter({ visible: true }).count(),
    words: new Map([
      await gone("Stream info", ".topbar-words"),
      await gone("the ad timer", ".adchip-words"),
      await gone("the health pill", ".pill-words"),
      await gone("LIVE", ".live-word"),
      await gone("the divider", ".tsep"),
    ]),
  };
};
Then("as the dashboard gets narrower, this happens in this order:", async (world: World, { rows }: Under) => {
  const dashboard = here(world);
  const { height } = dashboard.page.viewportSize()!;
  const least = minimumSize("dashboard").width;
  const at = new Map<string, number>();
  let widest: Bar | null = null;
  for (let width = 1800; width >= least; width -= 60) {
    await dashboard.size(width, height);
    const now = await barNow(world);
    if (!widest) {
      widest = now;
      expect(now.numbers).toBeGreaterThan(1);
      expect([...now.words.entries()].filter(([, is]) => is === "gone")).toEqual([]);
      continue;
    }
    if (now.numbers === 1 && !at.has("the numbers")) at.set("the numbers", width);
    for (const [name, is] of now.words) if (is === "gone" && !at.has(name)) at.set(name, width);
  }
  const groups = rows.map(({ what = "" }) => (at.has(what) || !what.includes(", ") ? [what] : what.split(", ")));
  const missing = groups.flat().filter((name) => !at.has(name));
  expect(missing, `These never gave way. ${JSON.stringify(await foldedInBar(dashboard))}`).toEqual([]);
  for (const [i, group] of groups.entries())
    for (const later of groups.slice(i + 1).flat())
      for (const name of group) expect(at.get(name)!, `"${name}" gives way before "${later}"`).toBeGreaterThanOrEqual(at.get(later)!);
});
/** Its songs are no part of most stories: they come with ShowSteward, and then it plays them from the start. */
at("screen").Given("the starter music is switched off", async (world: World) => {
  const { starter } = await (await world.client()).request("musicLibrary.sources", {});
  if (starter?.on) await world.puts((client) => client.request("musicLibrary.setStarter", { on: false }));
});
