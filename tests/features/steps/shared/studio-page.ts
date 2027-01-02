/** The Studio's pages as places: which one I am on, what its buttons open, the path above it and every way back, and how it uses its room. */
import { expect } from "vitest";
import { PAGE_ROUTES } from "../../run/routes.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
type Window = "dashboard" | "studio";

// ------------------------------------------------------------ which page

/** By its address and by its own title, which is the page's and not only the menu's. */
const isOn = async (world: World, window: Window, page: string): Promise<void> => {
  const screen = world.windows.at(window);
  if (!screen) throw new Error(`The ${window} isn't open`);
  await world.time.settle();
  if (window === "dashboard") return expect(new URL(screen.page.url()).hash.replace(/^#dashboard$/, "")).toBe("");
  expect(routeOf(screen)).toBe(PAGE_ROUTES[page] ?? `the address of ${page}, in run/routes.ts`);
};
/** A Studio that is opened with no page asked for has "#studio", and shows Home. */
const routeOf = (screen: Screen): string => new URL(screen.page.url()).hash.replace(/^#studio$/, "") || "#home";
Given("{window} is on the {page} page", async (world: World, window: Window, page: string) => {
  if (window === "studio") await world.windows.goTo(page);
  await isOn(world, window, page);
});
Then("{window} is on the {page} page", isOn);
Then("the page's title is {string}", async (world: World, title: string) => expect(await here(world).title()).toBe(title));
Then("the page's headings are:", async (world: World, { rows }: Under) => {
  const [first, ...rest] = await here(world).headings();
  // Which greeting it is, is told of where Home is.
  const all = [rows[0]?.heading === "the greeting" ? { ...first, heading: "the greeting" } : first, ...rest];
  expect(all.map((one) => `${one?.level} ${one?.heading}`)).toEqual(rows.map(({ level, heading }) => `${level} ${heading}`));
});

// ------------------------------------------------------------ what a button opens

/** Places that aren't a page by its name: a part says how to tell. */
const places = new Map<string, (world: World, on?: string) => Promise<void> | void>();
export const placeOpens = (words: string, isThere: (world: World, on?: string) => Promise<void> | void): void => void places.set(words, isThere);
export const isAtRoute =
  (route: string) =>
  (world: World): void =>
    expect(routeOf(world.windows.at("studio")!)).toBe(route);

async function opens(world: World, what: string, on?: string): Promise<void> {
  const own = places.get(what);
  if (own) return own(world, on);
  const page = /^the (.+) page$/.exec(what)?.[1];
  if (page) return isOn(world, "studio", page);
  if (what === "the dashboard") return void expect(world.windows.front()).toBe(world.windows.at("dashboard"));
  if (!/^[\w-]+(\.[\w-]+)+(\/|$)/.test(what)) throw new Error(`Say how to tell that ${what} opens, with placeOpens (steps/shared/studio-page.ts)`);
  const { opened } = world.windows.computer;
  expect(opened.map((one) => one.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))).toEqual([what]);
}
/** One after another, each from this same page. `again`: what I had open on it, which is folded once I come back. */
export async function eachOpens(world: World, rows: readonly { button: string; on?: string; opens: string }[], again?: () => Promise<unknown>): Promise<void> {
  const screen = here(world);
  const from = routeOf(screen);
  const window: Window = screen === world.windows.at("studio") ? "studio" : "dashboard";
  const wrong: string[] = [];
  for (const { button, on, opens: what } of rows) {
    world.windows.computer.opened.length = 0;
    await screen.press(button, on || undefined);
    await opens(world, what, on).catch((err: Error) => wrong.push(`"${button}"${on ? ` on "${on}"` : ""} doesn't open ${what}: ${err.message}`));
    // Back to where they all are.
    if (window === "studio" || world.windows.at("studio")) await world.windows.show(window, from);
    await again?.();
  }
  if (wrong.length > 0) throw new Error(wrong.join("\n"));
}
Then("these buttons open:", (world: World, { rows }: Under) => eachOpens(world, rows as { button: string; on?: string; opens: string }[]));

placeOpens("a new command", isAtRoute("#commands/new"));
placeOpens("the folders of animations, in Themes", isAtRoute("#overlay-themes/animations"));
placeOpens("my Plex connection, on the Music page", isAtRoute("#music/plex"));
placeOpens("my music folders, on the Music page", isAtRoute("#music/sources"));
placeOpens("signing in to Twitch", async (world) => expect((await (await world.client()).request("twitch.getAuth", {})).broadcaster.signIn).not.toBeNull());
placeOpens("the running order Minecraft night", async (world) => {
  const { shows } = await (await world.client()).request("shows.get", {});
  isAtRoute(`#running-order/${shows.find(({ show }) => show.name === "Minecraft night")!.show.id}`)(world);
});

// ------------------------------------------------------------ the path above the page, and the ways back

Then("the bar at the top says {string}", async (world: World, words: string) => expect(await here(world).pathAbove()).toBe(words));
When("I go back with {string}", (world: World, way: string) => here(world).goBack(way));
When("I choose {string} in the menu", (world: World, page: string) => here(world).chooseInStudioMenu(page));

Then("the page says, in this order:", async (world: World, { rows }: Under) => {
  const said = await here(world).words();
  let from = 0;
  for (const words of rows.map((row) => Object.values(row)[0]!)) {
    const at = said.indexOf(words, from);
    if (at < 0) throw new Error(`"${words}" ${said.includes(words) ? "is there, and not where the table has it" : "isn't there"}. The page says: ${said}`);
    from = at + words.length;
  }
});

// ------------------------------------------------------------ how it uses the room there is

Then("the page has {int} column(s)", async (world: World, count: number) =>
  expect((await here(world).columns()).columns.map(({ headings }) => headings)).toHaveLength(count),
);
Then("the page's columns are:", async (world: World, { rows }: Under) => {
  const columns = Object.keys(rows[0]!).map((name) => rows.flatMap((row) => row[name] || []));
  expect((await here(world).columns()).columns.map(({ headings }) => headings)).toEqual(columns);
});
// ------------------------------------------------------------ what I copied, and where a file goes

const copied = (world: World): Promise<string> => here(world).copied();
Then("what I copied has:", async (world: World, { rows }: Under) => {
  const text = await copied(world);
  const missing = rows.flatMap((row) => Object.values(row)).filter((words) => !text.includes(words));
  if (missing.length > 0) throw new Error(`What I copied hasn't ${missing.map((one) => `"${one}"`).join(", ")}. It is:\n${text}`);
});
Then("what I copied has none of these:", async (world: World, { rows }: Under) => {
  const text = await copied(world);
  expect(text, "what I copied").not.toBe("");
  expect(rows.flatMap((row) => Object.values(row)).filter((words) => text.includes(words))).toEqual([]);
});
