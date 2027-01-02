/** The card of my own HTML, as it is drawn on stream and in each of the Studio's pictures of an alert: the colours it really has (@real-overlay). */
import type { Locator } from "@playwright/test";
import { MY_CARD } from "./own-html.js";
import type { World } from "./world.js";

const STYLE = ["background-color", "border-top-color"] as const;
const NOT_MINE = "a card that isn't my HTML";
const NOTHING = "nothing is drawn";

interface Canvas {
  width: number;
  height: number;
  getContext(kind: "2d"): { getImageData(x: number, y: number, width: number, height: number): { data: ArrayLike<number> } };
}
/** The colours a picture has most of, as "#f3e6cc", the most first. Its own pixels, as somebody sees them: none until it is painted. */
const coloursIn = (canvas: Locator): Promise<string[]> =>
  canvas.evaluate((element) => {
    const canvas = element as unknown as Canvas;
    const { width, height } = canvas;
    if (width === 0 || height === 0) return [];
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
    const counts = new Map<string, number>();
    for (let at = 0; at < data.length; at += 4) {
      if (data[at + 3] !== 255) continue;
      const colour = `#${[0, 1, 2].map((n) => data[at + n]!.toString(16).padStart(2, "0")).join("")}`;
      counts.set(colour, (counts.get(colour) ?? 0) + 1);
    }
    return [...counts].sort(([, a], [, b]) => b - a).map(([colour]) => colour);
  });

/** "#f3e6cc", of what a browser says of a colour. One that can be seen through keeps its own words. */
const hexOf = (colour: string): string => {
  const [, ...parts] = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(colour) ?? [];
  return parts.length === 3 ? `#${parts.map((part) => Number(part).toString(16).padStart(2, "0")).join("")}` : colour;
};

/** What a picture of an alert in the Studio has of these colours. One drawn by ShowSteward's own card is no picture of mine. */
export async function cardInPicture(picture: Locator, colours: readonly string[]): Promise<string> {
  const stage = picture.and(picture.page().locator("[data-stage]")).or(picture.locator("[data-stage]"));
  if ((await stage.count()) === 0) return NOT_MINE;
  const there = await coloursIn(stage.locator("canvas"));
  if (there.length === 0) return NOTHING;
  return colours.every((colour) => there.includes(colour)) ? colours.join(", edges ") : `mostly ${there.slice(0, 3).join(" and ")}`;
}

/** The pictures in the Alerts list that are in sight, by the alert each is beside. */
export async function picturesInSight(world: World): Promise<Map<string, Locator>> {
  const rows = world.windows.front().page.locator(".alerts-row[data-alert]");
  const { height = 0 } = world.windows.front().page.viewportSize() ?? {};
  const all = new Map<string, Locator>();
  for (const row of await rows.all()) {
    const box = await row.boundingBox();
    if (box && box.y + box.height > 0 && box.y < height) all.set(await row.locator("b").first().innerText(), row.locator(".thumb"));
  }
  return all;
}

/** "the preview", "my stream", or "Follow's picture": the small one in the row of that alert. */
export async function cardIn(world: World, where: string, colours: readonly [card: string, edges: string]): Promise<string> {
  if (where === "my stream") {
    const cards = await world.realOverlay.looksLike(`.${MY_CARD}`, STYLE);
    return [...new Set(cards.map(({ style }) => STYLE.map((of) => hexOf(style[of]!)).join(", edges ")))].join(" / ") || NOTHING;
  }
  const screen = world.windows.front();
  if (where === "the preview") return cardInPicture(screen.page.locator(".al-stage").filter({ visible: true }), colours);
  const [, alert] = /^(.+)'s picture$/.exec(where) ?? [];
  if (alert === undefined) throw new Error(`A card is in "the preview", on "my stream" or in "Follow's picture", and not in "${where}"`);
  const row = screen.page.locator("li").filter({ has: screen.page.locator("b").getByText(alert, { exact: true }) });
  await screen.comeTo(row);
  return cardInPicture(row.locator(".thumb"), colours);
}
