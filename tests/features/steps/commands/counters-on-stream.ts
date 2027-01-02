/** Where a counter is on stream, and how large: as the overlay was told, not as the counter's page has it. */
import { expect } from "vitest";
import type { Seen } from "../../run/seeing.js";
import { seenNow } from "../../run/seeing.js";
import { at, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const At = at("screen");
/** The size a theme's numbers have when nothing is said about it. */
const THEMES_OWN = 96;
const SIDES: Record<string, string> = { left: "Left", center: "Centre", right: "Right" };

const onStream = async (world: World, name: string): Promise<Seen & { widget: NonNullable<Seen["widget"]>; now: NonNullable<Seen["now"]> }> => {
  const all = await seenNow(world);
  const one = all.find(({ names }) => names.includes(name));
  if (!one?.widget || !one.now) throw new Error(`"${name}" isn't on stream. There are: ${all.map(({ names }) => names[0]).join(" · ") || "nothing"}`);
  return { ...one, widget: one.widget, now: one.now };
};
/** Which ninth of the picture the middle of it is in, and whether it keeps to that side of its own box. */
async function placeOf(world: World, name: string): Promise<Record<string, string>> {
  const { widget, now } = await onStream(world, name);
  const { width, height } = world.overlay.canvas;
  const third = (at: number, of: number): number => Math.min(2, Math.floor((at / of) * 3));
  const row = ["Top", "Middle", "Bottom"][third(widget.y + widget.height / 2, height)]!;
  const column = ["left", "", "right"][third(widget.x + widget.width / 2, width)]!;
  const hugs = [...(column ? [`at-${column}`] : []), ...(row === "Middle" ? [] : [`at-${row.toLowerCase()}`])];
  const isBeside = now.classes.filter((one) => one.startsWith("at-"));
  return {
    Where:
      [...isBeside].sort().join() === [...hugs].sort().join()
        ? `${row} ${column}`.trim()
        : `${row} ${column}, and in its box ${isBeside.join(" ") || "in the middle"}`,
    "Line up": SIDES[now.align ?? ""] ?? "nowhere",
    "Number size": `${Math.round((now.size ?? 1) * THEMES_OWN)} px`,
  };
}

Then("on stream, {string} is placed:", (world: World, name: string, { rows }: Under) =>
  world.time.sees(async () => {
    const is = await placeOf(world, name);
    // In words, so that what is wrong can be read.
    const words = (to: (row: Under["rows"][number]) => string | undefined): string => rows.map((row) => `${row.what}: ${to(row)}`).join(", ");
    expect(words(({ what = "" }) => is[what])).toBe(words((row) => row.is));
  }),
);
Then("on stream, {string} and {string} are in different places", (world: World, one: string, other: string) =>
  world.time.sees(async () => {
    const [a, b] = [(await onStream(world, one)).widget, (await onStream(world, other)).widget];
    const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    if (!apart) throw new Error(`Both are at the ${(await placeOf(world, one)).Where}, one over the other`);
  }),
);

/** The counter whose button I pressed last on the page: "its". */
export const its = new WeakMap<World, { name: string; since: number }>();
At.Then("its number gives a short bump", async (world: World) => {
  const pressed = its.get(world);
  if (!pressed) throw new Error("I have pressed no counter's button");
  const { name, since } = pressed;
  await world.time.sees(async () => {
    const { moved } = await onStream(world, name);
    if (!moved || moved.at < since) throw new Error(`"${name}" changes on stream, and nothing about it moves`);
    // Seen, and over before the next.
    expect(moved.for).toBeGreaterThan(100);
    expect(moved.for).toBeLessThanOrEqual(1_000);
  });
});

// ------------------------------------------------------------ its menu on the dashboard

const Page = at("screen");
Page.Then("its name takes two lines at the top of the menu", async (world: World) => {
  const { words, lines } = await world.windows.front().menuHeading();
  expect(`${lines} lines: ${words}`).toMatch(/^2 lines: ./);
});
Page.Then("the menu is as wide as any other", async (world: World) => {
  const { wide, usual } = await world.windows.front().menuHeading();
  expect({ wide }).toEqual({ wide: usual });
});
