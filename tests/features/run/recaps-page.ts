/** What is to be seen of a recap on its page. */
import type { Screen } from "./screen.js";

const squash = (text: string): string => text.replace(/\s+/g, " ").trim();
/** The past streams on the left, each with what is under its day. */
export async function recapsListed(on: Screen): Promise<{ day: string; line: string }[]> {
  const rows = await on.page.getByRole("navigation", { name: "Past streams" }).getByRole("link").all();
  return Promise.all(rows.map(async (row) => ({ day: squash(await row.locator("b").innerText()), line: squash(await row.locator("span").innerText()) })));
}
export async function recapTilesOn(on: Screen): Promise<{ label: string; value: string; small: string }[]> {
  const tiles = await on.page.locator(".rcp-tiles .tile").all();
  return Promise.all(
    tiles.map(async (tile) => ({
      label: squash(await tile.locator("span").innerText()),
      value: squash(await tile.locator("b").innerText()),
      small: squash((await tile.locator("small").allInnerTexts()).join(" ")),
    })),
  );
}
/** Lower than the numbers, in this order. */
export async function sectionsOn(on: Screen): Promise<string[]> {
  const { y, height } = await on.box(on.page.locator(".rcp-tiles"));
  const found = [];
  for (const heading of await on.page.locator(".rcp-main section h2").all())
    found.push({ words: squash(await heading.innerText()), y: (await on.box(heading)).y });
  return found
    .filter((one) => one.y >= y + height)
    .sort((a, b) => a.y - b.y)
    .map(({ words }) => words);
}
export const thanksOn = async (on: Screen): Promise<string[]> => (await on.page.locator(".rcp-thank li").allInnerTexts()).map(squash);
