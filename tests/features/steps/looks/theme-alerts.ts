/** A theme's Alerts tab: each alert's line, with a picture of it, what it plays there and for how long. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { ALERT_TYPES } from "../../../../packages/protocol/src/index.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const lines = (screen: Screen): Locator => screen.page.getByRole("list", { name: /^Alerts in / }).getByRole("listitem");
const names = (screen: Screen): Promise<string[]> => lines(screen).locator("b").allInnerTexts();

/** The card in a line's picture, with the alert's words on it. It is drawn once it is in sight. */
async function hasItsCard(world: World, line: Locator): Promise<void> {
  await here(world).comeTo(line);
  const card = line.locator('.alert-art [data-kind="alert"] .ss-drawn').first();
  await world.time.sees(
    async () => {
      expect(await card.count(), `the picture of ${await line.innerText()}`).toBe(1);
      const width = await card.evaluate((el) => {
        const { shadowRoot, offsetWidth } = el as unknown as { offsetWidth: number; shadowRoot: { textContent: string } | null };
        return shadowRoot?.textContent.trim() ? offsetWidth : 0;
      });
      expect(width, `the card in the picture of ${await line.innerText()}`).toBeGreaterThan(0);
    },
    100,
    5_000,
  );
}

const HAS: Readonly<Record<string, (world: World, line: Locator, theme: string) => Promise<void>>> = {
  picture: hasItsCard,
  animation: async (_world, line, theme) => expect(await line.locator("small").innerText()).toMatch(new RegExp(`^(${theme}'s own|\\S.*) · `)),
  length: async (_world, line) => expect(await line.locator("small").innerText()).toMatch(/ · [1-9][\d.]* s$/),
};
/** The page a theme's alerts are on, or not: the page of their HTML has a list of them too. */
export const isThemesAlerts = async (world: World): Promise<boolean> => (await lines(here(world)).count()) > 0;
export async function everyLineHas(world: World, { rows }: Under): Promise<void> {
  const screen = here(world);
  const theme = /^Alerts in (.+)$/.exec((await screen.page.getByRole("list", { name: /^Alerts in / }).getAttribute("aria-label")) ?? "")![1]!;
  expect(await names(screen)).toEqual(expect.arrayContaining(ALERT_TYPES.map(({ label }) => label)));
  for (const line of await lines(screen).all())
    for (const { what = "" } of rows) {
      const has = HAS[what];
      if (!has) throw new Error(`A theme's list of alerts has for each: ${Object.keys(HAS).join(" · ")}`);
      await has(world, line, theme);
    }
}
Then("{string} is under {string} in the list, and stays longer", async (world: World, size: string, alert: string) => {
  const screen = here(world);
  const all = await names(screen);
  expect(all[all.indexOf(alert) + 1], `under "${alert}"`).toBe(size);
  const stays = async (name: string): Promise<number> => {
    const words = await lines(screen).nth(all.indexOf(name)).locator("small").innerText();
    return Number(/ · ([\d.]+) s$/.exec(words)?.[1]);
  };
  expect(await stays(size), `how long "${size}" stays`).toBeGreaterThan(await stays(alert));
});
