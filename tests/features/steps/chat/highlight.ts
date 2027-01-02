/** The chat highlight: where it stands on the canvas, and how a message is drawn on it. */
import { expect } from "vitest";
import type { SeenWords } from "../../run/overlay-in-page.mjs";
import { CHAT_HIGHLIGHT_DEFAULTS } from "../../../../packages/protocol/src/index.js";
import { personCalled } from "../../run/people.js";
import { at, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { choose } from "./messages.js";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
/** What each of the places the Chat panel names is, on the canvas. */
const PLACES: Record<string, (spot: Box, canvas: { width: number; height: number }, chat: Box | undefined) => boolean> = {
  "above your chat": (spot, _, chat) => !!chat && spot.y + spot.height <= chat.y && spot.x < chat.x + chat.width && chat.x < spot.x + spot.width,
  "bottom left": (spot, { width, height }) => spot.x + spot.width <= width / 2 && spot.y >= height / 2,
};
const myLayout = async (world: World) => {
  const client = await world.client();
  const { defaultLayout } = await client.request("overlayLayouts.get", {});
  return { ...(await client.request("overlayLayout.get", { layout: defaultLayout })).layout, id: defaultLayout };
};
Then("on the overlay, the chat highlight is {string}", async (world: World, where: string) => {
  const layout = await myLayout(world);
  const spot = layout.widgets.find(({ type }) => type === "chat-highlight");
  if (!spot) throw new Error(`The layout has no chat highlight, only: ${layout.widgets.map(({ type }) => type).join(", ")}`);
  const isThere = PLACES[where];
  if (!isThere) throw new Error(`Say where "${where}" is, in steps/chat/highlight.ts`);
  const { x, y, width, height } = spot;
  // All of it is on the canvas, wherever it is.
  expect({ left: x >= 0, top: y >= 0, right: x + width <= layout.canvas.width, bottom: y + height <= layout.canvas.height }).toEqual({
    left: true,
    top: true,
    right: true,
    bottom: true,
  });
  const chat = layout.widgets.find(({ type }) => type === "chat");
  if (!isThere(spot, layout.canvas, chat))
    throw new Error(`It is at ${x}, ${y}, ${width} by ${height}${chat ? `, and the chat box at ${chat.x}, ${chat.y}` : ""}`);
});

// ------------------------------------------------------------ how a message is drawn

const HIGHLIGHT = "Chat highlight";
/** Twitch lets nobody say more than 500 letters at once. */
const MESSAGES: Record<string, string> = {
  short: "the bridge is finally done",
  "very long": "the bridge is finally done and it only took us three evenings, two boats and every plank in the village ".repeat(5).slice(0, 499).concat("!"),
  "far too long": "W".repeat(500),
};
/** What is on stream, and how high its letters are where there is room for them. */
const onStream = new WeakMap<World, { words: string; chosen: number }>();
/** Bigger than the 44 it begins with, which is each theme's own size. */
const I_CHOSE = 55;
When("a {string} message goes on stream", async (world: World, long: string) => {
  const words = MESSAGES[long];
  if (!words) throw new Error(`Say what a ${long} message is, in steps/chat/highlight.ts`);
  const who = personCalled("Kettle_Kat");
  const shows = async (text: string): Promise<void> => {
    await world.says(who, text);
    await choose(world, "Show on stream", who);
  };
  await shows("hi");
  const [hi] = (await world.realOverlay.words(HIGHLIGHT)).filter((one) => one.words === "hi");
  onStream.set(world, { words, chosen: (hi!.size * I_CHOSE) / CHAT_HIGHLIGHT_DEFAULTS.fontSize });
  const { id, widgets } = await myLayout(world);
  const spot = widgets.find(({ type }) => type === "chat-highlight")!;
  await (await world.client()).request("overlayWidgets.setProps", { layout: id, id: spot.id, props: { fontSize: I_CHOSE }, merge: true });
  await shows(words);
});
/** The message itself, not who wrote it. */
async function drawn(world: World): Promise<SeenWords> {
  const all = await world.realOverlay.words(HIGHLIGHT);
  const its = all.filter(({ words }) => words === onStream.get(world)!.words);
  if (its.length !== 1) throw new Error(`The message is there ${its.length} times. On the card: ${all.map(({ words }) => words).join(" · ")}`);
  return its[0]!;
}
/** Smaller than this nobody can read it. */
const SMALLEST = 16;
const SIZES: Record<string, (size: number, chosen: number) => boolean> = {
  "at the size I chose": (size, chosen) => Math.abs(size - chosen) < 0.5,
  smaller: (size, chosen) => size < chosen && size > SMALLEST,
  small: (size) => Math.abs(size - SMALLEST) < 0.5,
};
Then("it is drawn {string}, inside its card", async (world: World, how: string) => {
  const { size, card, boxes } = await drawn(world);
  const spot = (await myLayout(world)).widgets.find(({ type }) => type === "chat-highlight")!;
  const { chosen } = onStream.get(world)!;
  if (!SIZES[how]!(size, chosen)) throw new Error(`Its letters are ${size}, and where there is room ${chosen}`);
  if (!card) throw new Error("It has no card");
  const isIn = (inner: typeof card, outer: typeof card): boolean =>
    inner.left >= outer.left - 2 && inner.top >= outer.top - 2 && inner.right <= outer.right + 2 && inner.bottom <= outer.bottom + 2;
  const out = boxes.filter((box) => !isIn(box, card));
  expect({ outOfItsCard: out, cardInItsPlace: isIn(card, { left: spot.x, top: spot.y, right: spot.x + spot.width, bottom: spot.y + spot.height }) }).toEqual({
    outOfItsCard: [],
    cardInItsPlace: true,
  });
});
Then("its words are {string}", async (world: World, are: string) => {
  const { cut, boxes, whole } = await drawn(world);
  // No line of it may be seen in part. A letter's own box reaches a little past a tight line, with nothing drawn there.
  const parts = whole.map((line) => {
    const box = boxes.find(({ left, top, bottom }) => Math.abs(left - line.left) < 2 && (top + bottom) / 2 > line.top && (top + bottom) / 2 < line.bottom);
    return box ? (box.bottom - box.top) / (line.bottom - line.top) : 0;
  });
  const seen = parts.filter((part) => part > 0.7).length;
  const inPart = parts.filter((part) => part > 0.3 && part <= 0.7);
  expect({ inPart, are: cut ? "cut off by …" : seen < whole.length ? "cut off" : "all there" }).toEqual({ inPart: [], are });
});

// ------------------------------------------------------------ on the Overlay layouts page

const Page = at("screen");
Page.Then("{string} is just above {string}", async (world: World, name: string, other: string) => {
  if (name !== HIGHLIGHT || other !== "Chat") throw new Error("Say how to know that, in steps/chat/highlight.ts");
  const { widgets } = await myLayout(world);
  const [spot, chat] = ["chat-highlight", "chat"].map((type) => widgets.find((one) => one.type === type)!);
  const between = chat!.y - (spot!.y + spot!.height);
  expect({ left: spot!.x, "room between": between >= 0 && between <= 40 }, `${between} pixels between`).toEqual({ left: chat!.x, "room between": true });
});
Page.Then("the preview shows its card large, with a sample message", async (world: World) => {
  const { page } = world.windows.front();
  const card = page.locator("dialog[open]").locator('[data-kind="chat-highlight"]');
  const inPicture = page.locator(".ol-stage [aria-label^='Chat highlight: ']");
  await world.time.sees(
    async () => expect((await card.locator(".ss-drawn body").allInnerTexts()).join()).toMatch(/Rookwood[^]*that creeper had a plan/i),
    100,
    5_000,
  );
  const [large, small] = [(await card.boundingBox())!, (await inPicture.boundingBox())!];
  const window = page.viewportSize()!;
  expect(large.width, "beside the one in the layout").toBeGreaterThan(small.width * 1.2);
  // All of it can be seen.
  expect(large.x >= 0 && large.y >= 0 && large.x + large.width <= window.width && large.y + large.height <= window.height, JSON.stringify(large)).toBe(true);
});
