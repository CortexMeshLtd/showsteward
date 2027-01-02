/** The built app as a whole: which of its windows there are, how the system draws them, and that nothing of it is left. */
import { stat } from "node:fs/promises";
import { expect } from "vitest";
import type { AppWorld } from "../../run/app/app-world.js";
import { at, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When, Then } = at("journey");
type Window = "dashboard" | "studio";
const app = (world: World): AppWorld => world as AppWorld;

// ------------------------------------------------------------ its windows

const closeAll = async (world: World): Promise<void> => {
  await world.client();
  for (const name of ["studio", "dashboard"] as const) if (world.windows.at(name)) await world.windows.shut(name);
  await world.time.sees(async () => expect(await app(world).appWindows.areOpen()).toEqual([]), 100);
};
Given("no window is open", closeAll);
Given("every window is closed", closeAll);
When("I close every window of ShowSteward", closeAll);
/** Before what I typed has saved itself, which takes it most of a second. */
When("I set {string} to {string}, and close the Studio at once", async (world: World, box: string, words: string) => {
  const it = await world.windows.at("studio")!.field(box);
  await it.fill(words);
  await world.windows.shut("studio");
});
const areOpen = async (world: World, ...names: Window[]): Promise<void> => {
  await world.client();
  await world.moment();
  expect(await app(world).appWindows.areOpen()).toEqual([...names].sort());
};
/**
 * With every window closed the window program has gone too, and is started again for this one: nothing shows that it is on its way.
 * By small steps, as what opened it may wait only so long for me.
 */
Then("{window} opens", (world: World, name: Window) => world.time.sees(() => expect(world.windows.at(name), `the ${name}, open`).not.toBeNull(), 10, 30_000));
Given("the Studio isn't open", (world: World) => areOpen(world, "dashboard"));
Then("ShowSteward has {int} window(s)", async (world: World, count: number) => {
  await world.moment();
  expect(await app(world).appWindows.areOpen()).toHaveLength(count);
});
Then("every ShowSteward window is closed", async (world: World) => {
  await app(world).endsByItself();
  expect(world.windows.isOpen()).toBe(false);
});
Then("nothing of ShowSteward is running", async (world: World) => {
  await app(world).endsByItself();
  expect(app(world).doors.isRunning).toBe(false);
});
Then("ShowSteward closes by itself", (world: World) => app(world).endsByItself());
Then("ShowSteward is closed", (world: World) => app(world).endsByItself());

Given("I have the song {string}", async (world: World, song: string) => void (await world.music.add(song)));
/** Its panel, with the button that brought me to the Studio still in it. */
Then("{string} is still open on the dashboard", async (world: World, name: string) => {
  await world.moment();
  const panel = world.windows.at("dashboard")!.page.getByRole("dialog", { name, exact: true }).filter({ visible: true });
  expect(await panel.count()).toBe(1);
});

const left = new WeakMap<World, { x: number; y: number; width: number; height: number }>();
When("I move the Studio and make it smaller", async (world: World) => {
  const { appWindows } = app(world);
  const was = await appWindows.isAt("studio");
  left.set(world, await appWindows.isAt("studio", { x: was.x + 60, y: was.y + 40, width: was.width - 90, height: was.height - 70 }));
  expect(left.get(world)).not.toEqual(was);
});
Then("the Studio is the size and in the place I left it", async (world: World) => expect(await app(world).appWindows.isAt("studio")).toEqual(left.get(world)));

// ------------------------------------------------------------ what it leaves on my computer

Then("ShowSteward saves the file {string}", async (world: World, name: string) => {
  await world.moment();
  expect((await stat(app(world).inMyFolders(name))).size).toBeGreaterThan(0);
});

// ------------------------------------------------------------ how the system draws them

word("looks", { '"light"': "light", '"dark"': "dark" });
const isLight = (colour: string): boolean => {
  const parts = /^#(..)(..)(..)/.exec(colour);
  if (!parts) throw new Error(`"${colour}" is no colour`);
  return parts.slice(1).reduce((sum, part) => sum + parseInt(part, 16), 0) / 3 > 127;
};
const says = (colour: string | undefined): string => (colour === undefined ? "never drawn again" : isLight(colour) ? "light" : "dark");
Then("{window} is {looks}", async (world: World, name: Window, looks: string) => {
  await world.moment();
  const { page } = world.windows.at(name)!;
  const drawn = await page.evaluate(() => {
    const { document, getComputedStyle } = globalThis as unknown as {
      document: { body: object };
      getComputedStyle: (of: object) => { backgroundColor: string };
    };
    return getComputedStyle(document.body).backgroundColor;
  });
  const [red, green, blue] = drawn.match(/[\d.]+/g)!.map(Number);
  expect((red! + green! + blue!) / 3 > 127 ? "light" : "dark").toBe(looks);
});
/** What the window shows before its page has drawn anything. */
Then("{window} is {looks} from the first moment it shows", async (world: World, name: Window, looks: string) =>
  expect(says((await app(world).appWindows.drawn(name)).before)).toBe(looks),
);
Then("the buttons at the top right of both are on a {looks} title bar, with {looks} signs", async (world: World, bar: string, signs: string) => {
  await world.moment();
  for (const name of ["dashboard", "studio"] as const) {
    const { title } = await app(world).appWindows.drawn(name);
    expect({ name, bar: says(title?.color), signs: says(title?.symbolColor) }).toEqual({ name, bar, signs });
  }
});
Then("every word in {window} is at {int}%", async (world: World, name: Window, percent: number) => {
  await world.moment();
  expect(Math.round((await app(world).appWindows.drawn(name)).zoom * 100)).toBe(percent);
});
