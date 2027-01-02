/** The alert controls at the top of the dashboard's Activity panel, however narrow it is, and what stands on its lines. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { Person } from "../../run/people.js";
import type { World } from "../../run/world.js";
import { didntPlay } from "./didnt-play.js";

const { When, Then } = at("screen");
const dashboard = (world: World): Promise<Screen> => world.windows.show("dashboard");
const panel = (screen: Screen): Promise<Locator> => screen.thing("Activity");

// ------------------------------------------------------------ the controls

interface Control {
  name: string;
  top: number;
  bottom: number;
}
const controls = async (screen: Screen): Promise<Control[]> =>
  (await panel(screen))
    .locator(".alert-queue-row button")
    .filter({ visible: true })
    .evaluateAll((all) =>
      (all as unknown as { getAttribute(name: string): string | null; innerText: string; getBoundingClientRect(): { top: number; bottom: number } }[]).map(
        (el) => {
          const { top, bottom } = el.getBoundingClientRect();
          return { name: el.getAttribute("aria-label") ?? el.innerText.trim(), top, bottom };
        },
      ),
    );
async function inOneRow(world: World): Promise<Control[]> {
  const all = await controls(await dashboard(world));
  expect(all.length).toBeGreaterThan(0);
  const middles = all.map(({ top, bottom }) => (top + bottom) / 2);
  expect(Math.max(...middles) - Math.min(...middles), `how far the controls are from one row: ${all.map(({ name }) => name).join(", ")}`).toBeLessThan(4);
  return all;
}
Then("the Activity panel has these alert controls in one row:", async (world: World, { rows }: Under) => {
  expect((await inOneRow(world)).map(({ name }) => name)).toEqual(rows.map(({ control }) => control));
});
Then("the alert controls are in one row", async (world: World) => void (await inOneRow(world)));

/** The names of those that went into the menu, the first to go first. */
const moved = new WeakMap<World, string[]>();
/** As narrow as a panel goes, and the room round it. */
const [NARROWEST, BY] = [230, 20];
When("I make the Activity panel narrower, a little at a time, from {int} pixels", async (world: World, from: number) => {
  const screen = await dashboard(world);
  await screen.widenPanel("Activity", from);
  const names = async (): Promise<string[]> => (await controls(screen)).map(({ name }) => name);
  let there = await names();
  const gone: string[] = [];
  await screen.narrowPanel("Activity", BY, NARROWEST, async () => {
    const now = await names();
    gone.push(...there.filter((name) => !now.includes(name)));
    there = now;
  });
  moved.set(world, gone);
});
Then("the alert controls move into {string} in the order {string}", async (world: World, menu: string, order: string) => {
  expect(moved.get(world)).toEqual(order.split(", "));
  const screen = await dashboard(world);
  await screen.press(menu);
  const lines = await screen.menuLines();
  await screen.key("Esc");
  expect(
    order.split(", ").filter((name) => !lines.includes(name)),
    `not in the menu, which has: ${lines.join(", ")}`,
  ).toEqual([]);
});

/** The note beside a line of the menu that is open: how many alerts, how long they take. */
Then("the menu's {string} says {string}", async (world: World, name: string, words: string) => {
  const line = (await dashboard(world)).page.getByRole("menuitem").filter({ visible: true, has: world.windows.front().page.getByText(name, { exact: true }) });
  expect((await line.innerText()).replace(/\s+/g, " ").trim()).toBe(`${name} ${words}`);
});

// ------------------------------------------------------------ the lines

const linesOf = async (screen: Screen): Promise<Locator> => (await panel(screen)).getByRole("list", { name: "Activity", exact: true }).locator("li.ev");
const wordsOf = async (world: World): Promise<string[]> =>
  (await linesOf(await dashboard(world))).evaluateAll((all) =>
    (all as unknown as { innerText: string; querySelector(selector: string): { innerText: string } | null }[]).map((line) => {
      const time = line.querySelector("time")?.innerText ?? "";
      return line.innerText.replace(time, "").replace(/\s+/g, " ").trim();
    }),
  );
Then("{int} line(s) of Activity say(s) {string}", async (world: World, count: number, words: string) => {
  const all = await wordsOf(world);
  if (all.filter((line) => line.includes(words)).length !== count) throw new Error(`The lines of Activity are:\n  ${all.join("\n  ") || "none"}`);
});
/** What the panel says: chat has a line for some of them too. */
Then("these lines of Activity say:", async (world: World, { rows }: Under) => {
  const all = await wordsOf(world);
  const said = rows.map(({ line = "", says = "" }) => ({ line, says: all.some((one) => one.startsWith(line) && one.includes(says)) ? says : "not that" }));
  if (said.some(({ says }) => says === "not that")) throw new Error(`The lines of Activity are:\n  ${all.join("\n  ") || "none"}`);
  expect(said).toEqual(rows);
});
/** Those a scenario said didn't play, whatever the reason was. */
Then("each of them can be replayed", async (world: World) => {
  const lines = await linesOf(await dashboard(world));
  const without = [];
  const missed = didntPlay.get(world) ?? [];
  expect(missed.length).toBeGreaterThan(0);
  for (const who of missed)
    if (
      (await lines
        .filter({ hasText: who })
        .getByRole("button", { name: /^Replay/ })
        .count()) !== 1
    )
      without.push(who);
  expect(without, "who has no Replay on their line").toEqual([]);
});
Then("{string} is whole and on one line", async (world: World, words: string) => {
  const it = (await linesOf(await dashboard(world))).getByText(words, { exact: true });
  expect(await it.count()).toBe(1);
  const drawn = await it.evaluate((el) => {
    type Rect = { left: number; right: number };
    type El = { getClientRects(): { length: number }; getBoundingClientRect(): Rect; scrollWidth: number; clientWidth: number; parentElement: El | null };
    const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: El) => { overflowX: string } };
    const one = el as unknown as El;
    const { left, right } = one.getBoundingClientRect();
    let cut = false;
    for (let around = one.parentElement; around; around = around.parentElement) {
      const box = around.getBoundingClientRect();
      if (getComputedStyle(around).overflowX !== "visible" && (left < box.left - 1 || right > box.right + 1)) cut = true;
    }
    return { lines: one.getClientRects().length, cut };
  });
  expect(drawn).toEqual({ lines: 1, cut: false });
});
/** In a narrow panel they go under the words where there is no room beside them, and nobody has to point at the line first. */
Then("the buttons on {who}'s line show, and cover none of its words", async (world: World, who: Person) => {
  const screen = await dashboard(world);
  const line = (await linesOf(screen)).filter({ hasText: who.name });
  const buttons = await line.getByRole("button").filter({ visible: true }).all();
  expect(buttons.length).toBeGreaterThan(0);
  const [row, words] = [await screen.box(line), await screen.box(line.locator(".grow"))];
  for (const button of buttons) {
    expect(
      await button.evaluate((el) => (globalThis as unknown as { getComputedStyle: (el: unknown) => { opacity: string } }).getComputedStyle(el).opacity),
    ).toBe("1");
    const box = await screen.box(button);
    const covers = box.x < words.x + words.width && words.x < box.x + box.width && box.y < words.y + words.height && words.y < box.y + box.height;
    expect(covers, "it covers words").toBe(false);
    expect(box.x + box.width, "how far to the right it goes").toBeLessThanOrEqual(row.x + row.width + 1);
    expect(box.y + box.height, "how far down it goes").toBeLessThanOrEqual(row.y + row.height + 1);
  }
});
/** The one that stands out, of those there are. */
Then("{string} is the main button", async (world: World, name: string) => {
  const group = (await dashboard(world)).page.getByRole("group", { name: "Held alerts" });
  const main = await group.locator("button.primary").filter({ visible: true }).allInnerTexts();
  expect(main.map((words) => words.trim())).toEqual([name]);
});
