/** The Alerts page: what each alert's row tells, and how its picture looks. And the ways to Taking turns, its other tab. */
import { expect } from "vitest";
import { OVERLAY_THEMES, ownFontStack, themePartsOf } from "../../../../packages/protocol/src/index.js";
import type { InOverlay, SeenWords } from "../../run/overlay-in-page.mjs";
import { aSwitch } from "../../run/by-name.js";
import { at, type Under } from "../../run/steps.js";
import { cardInPicture, picturesInSight } from "../../run/my-cards.js";
import type { World } from "../../run/world.js";

declare const overlayThere: InOverlay;
const { Given, When, Then } = at("screen");

const GAMES: Record<string, "slots" | "heist"> = { Slots: "slots", Heist: "heist" };
Given("the game {string} is {switch}", async (world: World, name: string, on: boolean) => {
  const game = GAMES[name];
  if (!game) throw new Error(`No alert is about a game called "${name}"`);
  const client = await world.client();
  const { settings } = await client.request("games.get", {});
  await client.request("games.save", { settings: { ...settings, [game]: { ...settings[game], on } } });
  await world.time.settle();
});
Then("{string} has no warning", async (world: World, alert: string) => {
  const row = await world.windows.front().thing(alert);
  expect(await row.locator(".alerts-problem, .alerts-game-off, .chip.warn").allInnerTexts()).toEqual([]);
});

/** What is in one of the lanes of Taking turns: the one that plays is lit up, and those there is no room for are counted. */
Then("the lane {string} has:", async (world: World, name: string, { rows }: Under) => {
  const lane = world.windows
    .front()
    .page.getByRole("table", { name: "Lanes" })
    .locator(".lane")
    .filter({ has: world.windows.front().page.getByText(name, { exact: true }) });
  const chips = await lane.locator(".q > span").evaluateAll((all) =>
    (all as unknown as { className: string; innerText: string }[]).map(({ className, innerText }) => ({
      alert: innerText.trim(),
      now: className === "now" ? "playing" : className === "" ? "waiting" : "",
    })),
  );
  expect(chips).toEqual(rows);
});

/** Whether it runs, whatever this computer could do about sound: the volumes are there without it. */
aSwitch(
  "Mixer",
  async (client) => (await client.request("mixer.get", {})).on,
  (client, on) => client.request("mixer.switch", { on }),
);

/** By the font and the colour of the words on its picture (@real-overlay), which is the card as viewers would see it. */
/** With no time passing for it. */
Then("each picture I can see has my {string} card", async (world: World, colour: string) => {
  await world.time.sees(
    async () => {
      const pictures = await picturesInSight(world);
      // That many are drawn together: with no more it says nothing of the next ones.
      expect(pictures.size, "the alerts in sight").toBeGreaterThan(18);
      const has = await Promise.all([...pictures].map(async ([alert, picture]) => [alert, await cardInPicture(picture, [colour])]));
      expect(Object.fromEntries(has), "the card in each picture").toEqual(Object.fromEntries([...pictures.keys()].map((alert) => [alert, colour])));
    },
    0,
    0,
  );
});
Then("every alert looks as in {string}", async (world: World, name: string) => {
  const theme = OVERLAY_THEMES.find((one) => one.name === name);
  if (!theme) throw new Error(`"${name}" is no theme that is built in`);
  const { alerts } = themePartsOf(theme.id, null, null);
  const first = (font: string): string => font.replaceAll('"', "").split(",")[0]!;
  const rgb = (hex: string): string => `rgb(${[1, 3, 5].map((from) => parseInt(hex.slice(from, from + 2), 16)).join(", ")})`;
  // Close up, a picture may show only the words that stand out: those have a font and colours of the theme's own.
  const own = (kind: string): string[] => theme.knobs.filter((knob) => knob.kind === kind).map(({ value }) => String(value));
  const fonts = new Set([ownFontStack(alerts.font, null), ...own("font").map((font) => ownFontStack(font as typeof alerts.font, null))].map(first));
  const colours = new Set([alerts.text, alerts.accent, alerts.borderColour, ...own("colour"), ...Object.values(theme.alertSet.colours)].map(rgb));
  const screen = world.windows.front();
  // A picture is drawn once it is in sight: those that can be seen together are looked at together, with one look.
  const { height = 0 } = screen.page.viewportSize() ?? {};
  const rows = screen.page.locator(".alerts-row[data-alert]");
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  const done = new Set<number>();
  const others = async (): Promise<string[]> => {
    const all = await screen.page.evaluate(() => overlayThere.seen());
    // A row has a plain icon until it is known what its alert plays.
    const pictures = await rows.evaluateAll((all) =>
      (
        all as unknown as {
          querySelector(what: string): { textContent: string; getBoundingClientRect(): Record<"left" | "top" | "right" | "bottom", number> } | null;
        }[]
      ).map((row) => {
        const { left, top, right, bottom } = row.querySelector(".thumb")!.getBoundingClientRect();
        return { left, top, right, bottom, name: row.querySelector(".alerts-name")!.textContent };
      }),
    );
    const found = [];
    for (const [i, box] of pictures.entries()) {
      if (done.has(i) || box.top < 0 || box.bottom > height) continue;
      const isIn = ({ left, top, right, bottom }: SeenWords["boxes"][number]): boolean =>
        left >= box.left - 1 && top >= box.top - 1 && right <= box.right + 1 && bottom <= box.bottom + 1;
      const looks = all.filter(({ boxes }) => boxes.length > 0 && boxes.every(isIn));
      if (looks.length > 0 && looks.every(({ font, colour }) => fonts.has(first(font)) && colours.has(colour))) done.add(i);
      else found.push(`${box.name}: ${[...new Set(looks.map(({ font, colour }) => `${first(font)}, ${colour}`))].join(" / ") || "nothing is drawn"}`);
    }
    return found;
  };
  while (done.size < count) {
    const before = done.size;
    const next = [...Array(count).keys()].find((i) => !done.has(i))!;
    await screen.comeTo(rows.nth(next));
    await world.time.sees(
      async () => expect(await others(), `not in ${[...fonts].join(" or ")}, and one of ${[...colours].join(" / ")}`).toEqual([]),
      250,
      2_000,
    );
    expect(done.size, "how many have been looked at").toBeGreaterThan(before);
  }
});

/** As the rest of what is said beside a box: no colour stands out in it. */
Then("{string} is grey", async (world: World, words: string) => {
  const colour = await world.windows
    .front()
    .page.getByText(words)
    .filter({ visible: true })
    .evaluate((el) => (globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string } }).getComputedStyle(el).color);
  const [red, green, blue] = (colour.match(/[\d.]+/g) ?? []).map(Number) as [number, number, number];
  expect(Math.max(red, green, blue) - Math.min(red, green, blue), `how far ${colour} is from grey`).toBeLessThan(30);
});
/** Those in sight on the dashboard: how many more there are is said under them. */
Then("I can accept {int} of them", async (world: World, count: number) => {
  const list = await world.windows.front().listCalled("Waiting for your approval");
  expect(
    await list
      .getByRole("button", { name: /^Accept/ })
      .filter({ visible: true })
      .count(),
  ).toBe(count);
});

/** On the Taking turns page, which is called "Alerts" as one of its lanes is. */
Then("the lane {string} says {string}", async (world: World, name: string, words: string) => {
  const { page } = world.windows.front();
  const lane = page.locator(".lane").filter({ has: page.getByText(name, { exact: true }) });
  expect((await lane.locator(".q").innerText()).replace(/\s+/g, " ").trim()).toBe(words);
});

/** An address of before Taking turns was a tab of Alerts, as an older message or a shortcut has it. */
When("I press my home shortcut to the old Queues page", async (world: World) => void (await world.windows.show("studio", "#queues")));
Then("only one Studio is open", async (world: World) => expect(await world.windows.count("studio")).toBe(1));
