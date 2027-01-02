/** The window ShowSteward opens by itself: setup on a new copy, or the dashboard, or the compact strip it was left as. */
import { expect } from "vitest";
import type { Screen } from "../../run/screen.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");
const window = (world: World): Screen => {
  const screen = world.windows.at("dashboard");
  if (!screen) throw new Error("ShowSteward has opened no window");
  return screen;
};
/** Its panels are there whatever is connected; none of them is in setup. */
const onDashboard = async (screen: Screen): Promise<boolean> =>
  (await screen.page
    .getByRole("region", { name: "Chat", exact: true })
    .or(screen.page.getByRole("region", { name: "Music", exact: true }))
    .count()) === 2;
const FIRST_TIP = "This pill tells you everything is connected";
const WHATS_NEW = /here's what's new/i;

Page.When("its window opens", (world: World) => world.windows.show("dashboard"));
const isIn = {
  setup: async (world: World) => expect(await window(world).setupPlace(), "where setup is").not.toBeNull(),
  "the dashboard": async (world: World) => {
    expect(await window(world).setupPlace(), "where setup is").toBeNull();
    expect(await onDashboard(window(world)), "the dashboard's panels").toBe(true);
  },
};
for (const [what, is] of Object.entries(isIn)) Page.Then(`${what} is in it`, is);
// Only the name in its title bar.
Page.Then("nothing is in it yet", async (world: World) => expect((await window(world).page.locator("body").innerText()).trim()).toBe("SHOWSTEWARD"));
Page.Given("ShowSteward is slow to answer the page", (world: World) => world.service.isSlow());
const DO: Record<string, (screen: Screen) => Promise<unknown>> = {
  nothing: () => Promise.resolve(),
  "press a button": (screen) => screen.press("Edit layout"),
  "type something": (screen) => screen.page.keyboard.type("a"),
};
Page.When("I do this on the dashboard: {string}", async (world: World, what: string) => {
  const it = DO[what];
  if (!it) throw new Error(`I do one of these: ${Object.keys(DO).join(" · ")}`);
  await it(window(world));
  await world.moment();
});

Page.Then("I have not seen the dashboard, its first tips or What's new", async (world: World) => {
  const words = await window(world).page.locator("body").innerText();
  expect(await onDashboard(window(world)), "the dashboard's panels").toBe(false);
  expect(words).not.toContain(FIRST_TIP);
  expect(words).not.toMatch(WHATS_NEW);
});
Page.Then("the first tips show", (world: World) => window(world).says(FIRST_TIP));

// ------------------------------------------------------------ the compact strip

Page.Given("I closed ShowSteward as the compact strip", async (world: World) => {
  // On a set-up that isn't finished its window opens on setup: this is after I have gone on from there.
  await world.windows.show("dashboard", "#dashboard");
  await world.windows.strip(true);
  await world.closeShowSteward();
});
Page.Given("the compact strip is open", async (world: World) => void (await world.windows.strip(true)));
Page.Then("the compact strip is open", async (world: World) => {
  const screen = world.windows.at("dashboard") ?? (await world.windows.show("dashboard"));
  expect(await screen.setupPlace(), "where setup is").toBeNull();
  expect(await screen.canPress("Back to full dashboard")).toBe(true);
});
