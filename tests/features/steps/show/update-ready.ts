/** An update that is ready, on the dashboard's rail (run/updates-world.ts), and pages that have moved to the Studio. */
import { expect } from "vitest";
import { PAGE_ROUTES } from "../../run/routes.js";
import type { Screen } from "../../run/screen.js";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");
const here = (world: World): Screen => world.windows.front();

Given("there is no update", async (world: World) => {
  const controller = await world.updates.controller();
  expect(world.updates.newest).toBeNull();
  expect(controller.snapshot().state.kind).toBe("idle");
});
for (const [words, slow, kind] of [
  ["is downloading", true, "downloading"],
  ["has downloaded", false, "ready"],
] as const)
  Page.When(`the update {string} ${words}`, async (world: World, version: string) => {
    const controller = await world.updates.controller();
    world.updates.newest = version;
    world.updates.slow = slow;
    if (kind === "ready" && controller.snapshot().state.kind === "downloading") world.updates.arrives();
    else void controller.check();
    await world.moment();
    expect(controller.snapshot().state).toMatchObject({ kind, version });
  });
Page.Then("{string} has a dot", async (world: World, name: string) => {
  const item = here(world).page.getByRole("button", { name }).filter({ visible: true });
  const { width } = await here(world).box(item.locator(".pip, .rail-pip, [class*=pip]").first());
  expect(width).toBeGreaterThan(3);
});

/** Where each was before it moved: an address in the dashboard's own window. */
const OLD: Record<string, string> = {
  Alerts: "#alerts",
  Commands: "#commands",
  Automation: "#automation",
  Music: "#music",
  Animations: "#animations",
};
Page.When("I follow an old link to {string}", async (world: World, name: string) => {
  // These were pages of the Studio already, under other names.
  if (name === "Ad breaks, on the Twitch page") await world.windows.show("studio", "#twitch/ad-breaks");
  else {
    if (!OLD[name]) throw new Error(`Say where "${name}" was, in steps/show/update-ready.ts`);
    await world.windows.show("dashboard", OLD[name]);
  }
  await world.moment();
});
/** "Themes, Animations": a page, and what of it is open. */
Page.Then("the Studio is open at {string}", async (world: World, where: string) => {
  await world.moment();
  const studio = world.windows.at("studio");
  if (!studio) throw new Error("The Studio isn't open");
  const [page = "", part, inside] = where.split(", ");
  const route = PAGE_ROUTES[page];
  if (!route) throw new Error(`Say where the page "${page}" is, in run/routes.ts`);
  const { hash } = new URL(studio.page.url());
  expect({ where, hash: hash === route || hash.startsWith(`${route}/`) ? where : hash }).toEqual({ where, hash: where });
  if (!part) return;
  // "Running order, Friday, Chat": the part itself, and not the show that lists it.
  if (inside !== undefined) expect(await studio.page.locator(".crumbs").filter({ visible: true }).innerText()).toContain(inside);
  const own = PAGE_ROUTES[part];
  if (own?.startsWith(`${route}/`)) expect(hash.startsWith(own)).toBe(true);
  else await studio.place(part);
});
