/** What the Appearance page does to the windows: colours, sizes and motion, as they are drawn. */
import { expect } from "vitest";
import { contrastRatio } from "../../../../packages/ui/src/tokens/contrast.js";
import { LOOKS, type Drawn, type Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");
const EASY = 4.5;
const rgba = ([r = 0, g = 0, b = 0]: number[]): { r: number; g: number; b: number; a: number } => ({ r, g, b, a: 1 });
const canBeRead = ({ ink, paper }: Drawn): boolean => contrastRatio(rgba(ink), rgba(paper)) >= EASY;

/** Where a colour is on the wheel, 0 to 360, and how far it is from grey: 0 to 1, however dark it is. */
function hue([r = 0, g = 0, b = 0]: number[]): { at: number; strength: number } {
  const most = Math.max(r, g, b);
  const spread = most - Math.min(r, g, b);
  if (spread === 0) return { at: 0, strength: 0 };
  const at = most === r ? (g - b) / spread : most === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
  return { at: (at * 60 + 360) % 360, strength: spread / most };
}
const COLOURED = 0.12;
/** The colours a scenario names, from one place on the wheel to another. */
const NAMED: Record<string, [from: number, to: number]> = {
  "Marquee pink": [315, 345],
  Cyan: [180, 205],
  Violet: [245, 270],
  Green: [130, 165],
  Amber: [30, 50],
  "pale yellow": [40, 65],
  "pale pink": [315, 340],
  "pale green": [120, 160],
  "pale blue": [190, 210],
};
function isIn(colour: number[], name: string): boolean {
  const [from, to] = NAMED[name] ?? [];
  if (from === undefined || to === undefined) throw new Error(`Say where "${name}" is on the colour wheel, in steps/shell/looks-on-screen.ts`);
  const { at, strength } = hue(colour);
  return strength > COLOURED && at >= from && at <= to;
}
const one = async (screen: Screen, part: string): Promise<Drawn> => {
  const all = await screen.drawn(part);
  if (all.length === 0) throw new Error(`There is no ${part} on the page`);
  return all[0]!;
};
const studio = (world: World): Promise<Screen> => world.windows.show("studio");

Then("the main buttons, what is chosen and the live colour are {string}", async (world: World, colour: string) => {
  const screen = await studio(world);
  await world.windows.goTo("Appearance");
  const drawn = {
    "the main button": (await one(screen, ".apr-preview .btn.primary")).paper,
    "what is chosen": (await one(screen, ".apr-theme.on")).edge,
    "the live colour": await screen.liveDot(),
  };
  expect(Object.entries(drawn).filter(([, seen]) => !isIn(seen, colour))).toEqual([]);
});
Then("{string} is easy to read", async (world: World, words: string) => {
  const drawn = await world.windows.front().drawnWords(words);
  expect(drawn.length).toBeGreaterThan(0);
  expect(drawn.filter((part) => !canBeRead(part))).toEqual([]);
});

// ------------------------------------------------------------ names in chat

const names = async (screen: Screen, where = ""): Promise<Drawn[]> => screen.drawn(`${where} .chat-who`);
Then("these names are easy to read, and still in their own colours:", async (world: World, { rows }: Under) => {
  const all = await names(await world.windows.show("dashboard"));
  for (const { who = "", colour = "" } of rows) {
    const name = all.find(({ words }) => words.trim() === who);
    if (!name) throw new Error(`${who} isn't in the chat. There are: ${all.map(({ words }) => words).join(", ")}`);
    expect({ who, "easy to read": canBeRead(name), "in their own colour": isIn(name.ink, colour) }).toEqual({
      who,
      "easy to read": true,
      "in their own colour": true,
    });
  }
});
Then("every name under {string} is easy to read, and still in its own colour", async (world: World, heading: string) => {
  const all = await names(world.windows.front(), `[aria-label="${heading}"]`);
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((name) => !canBeRead(name) || hue(name.ink).strength < COLOURED)).toEqual([]);
});

// ------------------------------------------------------------ sizes

type Sizes = Record<keyof typeof LOOKS, { size: number; height: number }>;
const sizes = (drawn: Drawn[]): Sizes =>
  Object.fromEntries(Object.keys(LOOKS).map((what, i) => [what, { size: drawn[i]!.size, height: drawn[i]!.height }])) as Sizes;
/** Before I last set something on the page, and now. */
async function change(screen: Screen): Promise<{ was: Sizes; is: Sizes }> {
  if (screen.drawnBefore.length === 0) throw new Error("I have set nothing on the Appearance page yet");
  return { was: sizes(screen.drawnBefore), is: sizes(await screen.drawnParts()) };
}
Then("only the chat in the preview is larger than before", async (world: World) => {
  const { was, is } = await change(world.windows.front());
  expect(is.chat.size).toBeGreaterThan(was.chat.size);
  expect({ ...is, chat: null }).toEqual({ ...was, chat: null });
});
Then("the rows and buttons are smaller on the page and in the preview", async (world: World) => {
  const { was, is } = await change(world.windows.front());
  const parts = ["the preview's button", "a button of the page", "a row of the page"] as const;
  expect(parts.filter((part) => is[part].height >= was[part].height)).toEqual([]);
});

// ------------------------------------------------------------ motion

/** One of each that comes and goes: a panel beside the bar, and a message at the bottom. */
Then("panels and messages {string}", async (world: World, what: string) => {
  const expected = { "slide and fade": true, "appear without moving": false }[what];
  if (expected === undefined) throw new Error(`They slide and fade, or appear without moving, and never "${what}"`);
  const dashboard = await world.windows.show("dashboard");
  await dashboard.pressIcon("Music");
  const panel = await one(dashboard, ".rail-panel");
  await world.windows.goTo("About and support");
  const page = world.windows.front();
  await page.press("Copy version details");
  expect({ panel: panel.moves, message: (await one(page, ".toasts .toast")).moves }).toEqual({ panel: expected, message: expected });
});
