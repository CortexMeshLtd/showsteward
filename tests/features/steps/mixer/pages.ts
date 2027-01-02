/** The Mixer page in the Studio, and the Mixer panel on the dashboard: what is only there to be seen. */
import { expect } from "vitest";
import { MIXER_LIMITS } from "../../../../packages/protocol/src/index.js";
import { isGame, PROGRAMS } from "../../run/mixer-world.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changes, hasVolume, mixerIs, mixerNow, mixerSound } from "../shared/mixer.js";

const Page = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ how it is before

Given("the mixer has never been on", async (world: World) => {
  await mixerIs(world, false);
  expect((await mixerNow(world)).setUp).toBe(false);
  // With my own sources in it, which the page speaks of.
  if (!world.obs.spokenOf) await world.obs.opens();
});
Given("these programs are open:", async (world: World, { rows }: Under) => {
  await world.mixer.comes();
  for (const { program = "" } of rows) world.mixer.opens(program);
  await world.moment();
});
Given("the capture card {string} is plugged in", async (world: World, name: string) => {
  world.mixer.plugsIn(name);
  await world.moment();
});
Given("the mixer has {int} sounds", async (world: World, count: number) => {
  await mixerIs(world, true);
  const names = Object.keys(PROGRAMS).filter((name) => !isGame(name) && !["OBS", "Discord"].includes(name));
  for (let { length } = (await mixerNow(world)).channels; length < count; length++) {
    const name = names.shift();
    if (!name) throw new Error(`Name more programs in run/mixer-world.ts for ${count} sounds of ${MIXER_LIMITS.channels}`);
    await hasVolume(world, name, 60);
  }
  expect((await mixerNow(world)).channels).toHaveLength(count);
});
Given('"Lower it while I talk" is on for {string} and {string}', async (world: World, one: string, other: string) => {
  for (const name of [one, other]) if ((await mixerSound(world, name)).duck === 0) await world.puts(() => changes(world, name, { duck: 50 }));
});
Given("{string} is called {string} in the mixer", async (world: World, program: string, name: string) => {
  await hasVolume(world, program, 60);
  await world.puts(() => changes(world, program, { name }));
});

// ------------------------------------------------------------ on the page

Page.Then("the page has the parts:", async (world: World, { rows }: Under) => {
  await here(world).says(rows[0]!.part!);
  const headings = await here(world).names(["heading"]);
  expect(headings).toEqual(expect.arrayContaining(rows.map(({ part }) => part)));
});
/** Its own side of the page, beside the list. */
Page.When("I look at {string} in the mixer", async (world: World, name: string) => {
  const { page } = here(world);
  await page
    .locator(".mx-row", { has: page.locator(".mx-name > b").getByText(name, { exact: true }) })
    .locator(".mx-name")
    .click();
  await world.moment();
});
When("I scroll down to the Mixer panel", async (world: World) => {
  const dashboard = await world.windows.show("dashboard");
  // To its last line, which says what is on air.
  await dashboard.page.getByRole("region", { name: "Mixer", exact: true }).locator(".mx-panel-foot").scrollIntoViewIfNeeded();
  await world.moment();
});
Page.Then("the bar under {string} moves", async (world: World, heading: string) => {
  const bar = here(world).page.getByRole("region", { name: heading, exact: true }).locator(".mx-meter > i");
  const seen = new Set<string>();
  // Longer than a word and the gap after it.
  for (let i = 0; i < 10; i++) {
    seen.add(await bar.evaluate((el) => (el as unknown as { style: { clipPath: string } }).style.clipPath));
    await world.time.advance(100);
  }
  expect(seen.size, `the places the bar was in: ${[...seen].join(" · ")}`).toBeGreaterThan(1);
});
/** In a window of its own, or by a moderator: to this one it is all the same. */
Page.When("these are changed in another window:", (world: World, { rows }: Under) =>
  world.does(async (client) => {
    for (const { sound = "", volume } of rows) {
      if (sound === "Effects") await client.request("alertAudio.set", { effectVolume: Number(volume) });
      else await changes(world, sound, { volume: Number(volume) });
    }
  }),
);
/** What a sound's own slider is called, for viewers and for me, and with the mixer off. */
const slidersOf = (sound: string): string[] =>
  sound === "Effects" ? ["Effect sounds volume"] : [`${sound}, volume`, `${sound}, your headphones`, ...(sound === "Alerts" ? ["Alert sounds volume"] : [])];
const sliders = async (world: World, wanted: readonly string[]): Promise<Record<string, string>> => {
  const all = await here(world)
    .page.getByRole("slider")
    .filter({ visible: true })
    .evaluateAll((els) =>
      (els as unknown as { value: string; getAttribute(name: string): string | null }[]).map((el) => [el.getAttribute("aria-label") ?? "", el.value] as const),
    );
  const at = (sound: string): string =>
    all.find(([name]) => slidersOf(sound).includes(name))?.[1] ?? `no slider among: ${all.map(([name]) => name).join(" · ")}`;
  return Object.fromEntries(wanted.map((sound) => [sound, at(sound)]));
};
Page.Then("the sliders are at:", async (world: World, { rows }: Under) => {
  const wanted = Object.fromEntries(rows.map(({ sound = "", volume = "" }) => [sound, volume]));
  await world.time.sees(async () => expect(await sliders(world, Object.keys(wanted))).toEqual(wanted), 100, 2_000);
});
Page.Then("the Mixer panel has {string} at {int}", async (world: World, sound: string, volume: number) => {
  await world.windows.show("dashboard");
  const beside = here(world).page.locator(".mx-panel-row").filter({ hasText: sound, visible: true }).locator(".mx-value");
  await world.time.sees(
    async () =>
      expect({ slider: (await sliders(world, [sound]))[sound], beside: await beside.allInnerTexts() }).toEqual({
        slider: String(volume),
        beside: [String(volume)],
      }),
    100,
    2_000,
  );
});
for (const [is, lit] of [
  ["is", true],
  ["isn't", false],
] as const)
  Page.Then(`the dot of {string} ${is} lit`, async (world: World, name: string) => {
    const row = here(world).page.locator(".mx-picks > li").filter({ hasText: name, visible: true });
    expect({ [name]: await row.locator(".dot").getAttribute("class") }).toEqual({ [name]: lit ? "dot good" : "dot" });
  });

/** A sound's own menu, and the question it opens. */
Page.When("I rename {string} to {string} in the mixer", async (world: World, from: string, to: string) => {
  await here(world).press(`More for ${from}`);
  await here(world).press("Rename…");
  await here(world).type(to, "Name");
  await here(world).press("Rename");
});
Page.When("I move the sliders:", async (world: World, { rows }: Under) => {
  for (const { slider = "", to = "" } of rows) await here(world).set(slider, to);
});
/** Until ShowSteward has given up on it. */
Page.When("the mixer's own program ends and can't start again", async (world: World) => {
  world.mixer.ends({ forGood: true });
  await world.time.sees(async () => expect((await mixerNow(world)).running).toBe("stopped"), 100, 5_000);
  await world.moment();
});
const menus = new WeakMap<World, string[]>();
Page.When("I go to {string} in the menu with the keyboard", async (world: World, name: string) => {
  menus.set(world, await here(world).menuLines());
  for (let i = 0; i < 20 && !(await here(world).isKeyboardOn(name)); i++) await here(world).key("ArrowDown");
  expect(await here(world).isKeyboardOn(name)).toBe(true);
});
Page.Then("{string} is last in the list, and nothing else has moved", async (world: World, name: string) => {
  const before = menus.get(world)!;
  const program = (line: string): string => line.replace(/ Playing$/, "");
  await world.time.sees(async () => expect((await here(world).menuLines()).map(program)).toContain(name), 100, 5_000);
  const now = await here(world).menuLines();
  // The programs are the first of its groups.
  const programs = (lines: string[]): string[] => lines.map(program).filter((line) => PROGRAMS[line] !== undefined);
  expect(programs(now)).toEqual([...programs(before), name]);
  expect(now.filter((line) => program(line) !== name)).toEqual(before);
});

/** Scrolled to, it is in the window whole, and nothing lies over it. */
Page.Then("I can press every button and slider on the page", async (world: World) => {
  const all = here(world).page.locator("main button, main input, main select").filter({ visible: true });
  const unreached: string[] = [];
  for (const one of await all.all()) {
    await one.scrollIntoViewIfNeeded();
    const why = await one.evaluate((el) => {
      const it = el as unknown as { getBoundingClientRect(): { x: number; y: number; width: number; height: number }; contains(other: unknown): boolean };
      const { innerWidth, innerHeight, document } = globalThis as unknown as {
        innerWidth: number;
        innerHeight: number;
        document: { elementFromPoint(x: number, y: number): unknown };
      };
      const { x, y, width, height } = it.getBoundingClientRect();
      if (width < 1 || height < 1) return "has no size";
      if (x < 0 || y < 0 || x + width > innerWidth + 1 || y + height > innerHeight + 1) return "is outside the window";
      return it.contains(document.elementFromPoint(x + width / 2, y + height / 2)) ? null : "has something over it";
    });
    if (why) unreached.push(`${(await one.getAttribute("aria-label")) ?? (await one.innerText())} ${why}`);
  }
  expect(await all.count()).toBeGreaterThan(3);
  expect(unreached).toEqual([]);
});
Page.Then("I can't choose {string} for {string}", (world: World, choice: string, name: string) =>
  world.time.sees(async () => expect(await here(world).choices(name)).not.toContain(choice), 100, 2_000),
);
