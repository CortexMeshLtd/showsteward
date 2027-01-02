/** The Activity panel on my dashboard: its header and its tabs, how it gives way as it gets narrower, and a panel I scroll. */
import { expect } from "vitest";
import { inHeader, panelBox, panelCell, placed, type Placed } from "../../run/dashboard-page.js";
import { canBeAsked } from "../../run/asked.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

const TABS = ["All", "Alerts", "Mod", "System"];
/** All there is to press in it, left to right, by what stands on each: its three dots are "…". */
async function header(on: Screen): Promise<string[]> {
  const all = await panelCell(on, "Activity")
    .locator(".panel-head")
    .first()
    .locator("button, [role=radio], [role=tab], input[type=radio]")
    .filter({ visible: true })
    .evaluateAll((them) =>
      (
        them as unknown as {
          innerText: string;
          className: string;
          labels?: { innerText: string }[];
          getAttribute(name: string): string | null;
          getBoundingClientRect(): { x: number };
        }[]
      ).map((el) => ({
        x: el.getBoundingClientRect().x,
        name: el.className.includes("dash-options") ? "…" : (el.innerText || el.labels?.[0]?.innerText || (el.getAttribute("aria-label") ?? "")).trim(),
      })),
    );
  return all.sort((one, other) => one.x - other.x).map(({ name }) => name);
}
Then("the Activity panel's header has, from left to right:", async (world: World, { rows }: Under) => {
  expect(await header(here(world))).toEqual(rows.map(({ button }) => button));
});
Then("the tabs of the Activity panel say:", async (world: World, { rows }: Under) => {
  const page = here(world);
  const said: Record<string, string>[] = [];
  for (const { tab = "" } of rows) {
    await page.press(tab, "Activity");
    said.push({ tab, says: (await panelCell(page, "Activity").locator(".activity-feed").innerText()).trim() });
  }
  await page.press(TABS[0]!, "Activity");
  expect(said).toEqual(rows);
});
Then("as the Activity panel gets narrower, this happens in this order:", async (world: World, { rows }: Under) => {
  const page = here(world);
  /** How "Run" and "Test" are there: with their words, as pictures, or not at all. */
  const state = async (): Promise<string> => {
    const names = await inHeader(page, "Activity");
    const shown = await header(page);
    const is = (name: string): string => (shown.includes(name) ? "words" : names.some((one) => one.startsWith(name)) ? "icon" : "menu");
    return `${is("Run")}, ${is("Test")}`;
  };
  const seen: string[] = [];
  for (let width = 620; width >= 320; width -= 20) {
    await page.widenPanel("Activity", width);
    const now = await state();
    if (seen.at(-1) !== now) seen.push(now);
  }
  expect(seen[0]).toBe("words, words");
  const THEN: Record<string, string> = { "is an icon": "icon", 'moves into the "…" menu': "menu" };
  // Each happens once: when it first is so.
  const happened = ["Run", "Test"].flatMap((what, i) =>
    Object.entries(THEN).flatMap(([then, how]) => {
      const at = seen.findIndex((one) => one.split(", ")[i] === how);
      return at < 0 ? [] : [{ what, then, at }];
    }),
  );
  const inTurn = happened.sort((one, other) => one.at - other.at).map(({ what, then }) => ({ what, then }));
  expect(inTurn, seen.join(" / ")).toEqual(rows);
});

canBeAsked<{ kind: string }>("Test an alert", "alerts.test", { with: ({ kind }) => ({ Alert: kind.charAt(0).toUpperCase() + kind.slice(1) }) });

// ------------------------------------------------------------ one that is scrolled

const scrolled = new WeakMap<World, { name: string; others: Placed[] }>();
When("I scroll over the {panel} panel", async (world: World, name: string) => {
  const page = here(world);
  scrolled.set(world, { name, others: await placed(page) });
  const { x, y, width, height } = await panelBox(page, name);
  await page.page.mouse.move(x + width / 2, y + height * 0.75);
  await page.page.mouse.wheel(0, 3_000);
  await page.rest();
});
Then("its last counter is in view", async (world: World) => {
  const page = here(world);
  const { name } = scrolled.get(world)!;
  const all = await panelBox(page, name);
  const last = await page.box(panelCell(page, name).locator("li").filter({ visible: true }).last());
  expect(last.y).toBeGreaterThanOrEqual(all.y);
  expect(last.y + last.height).toBeLessThanOrEqual(all.y + all.height + 1);
});
Then("the rest of the dashboard has not moved", async (world: World) => {
  const { others } = scrolled.get(world)!;
  expect(await placed(here(world))).toEqual(others);
});
