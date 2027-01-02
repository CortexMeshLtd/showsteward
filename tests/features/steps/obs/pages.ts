/** OBS on the pages: its panel on the dashboard, the pill at the top, the OBS page, and OBS's pages of setup. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { canBeAsked } from "../../run/asked.js";
import { MUSIC } from "../../run/obs-world.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { troubles } from "./warnings.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const dashboard = async (world: World): Promise<Screen> => {
  const open = world.windows.isOpen() ? world.windows.at("dashboard") : null;
  return open !== null && open === world.windows.front() ? open : world.windows.show("dashboard");
};
const panel = async (world: World): Promise<Locator> => (await dashboard(world)).page.getByRole("region", { name: "OBS", exact: true });

canBeAsked("Stop waiting for OBS to close", "obs.cancelServerSwitch");
canBeAsked<{ allow: boolean }>("Allow the recording", "obs.answerRecording", { is: ({ allow }) => allow });
canBeAsked<{ allow: boolean }>("Not record", "obs.answerRecording", { is: ({ allow }) => !allow });

// ------------------------------------------------------------ in which colour

type Colour = "red" | "amber" | "grey" | "green";
/** Of its dot, its picture, or else its words. */
const colourOf = (it: Locator): Promise<string> =>
  it.evaluate((el) => {
    interface El {
      querySelector(selector: string): El | null;
      matches(selector: string): boolean;
    }
    const page = globalThis as unknown as {
      getComputedStyle: (el: El) => { color: string; backgroundColor: string };
      document: {
        createElement(tag: "canvas"): {
          width: number;
          height: number;
          getContext(kind: "2d"): {
            fillStyle: string;
            fillRect(x: number, y: number, width: number, height: number): void;
            getImageData(x: number, y: number, width: number, height: number): { data: ArrayLike<number> };
          };
        };
      };
    };
    const whole = el as unknown as El;
    const sign = whole.querySelector(".dot, svg, .i") ?? whole;
    const style = page.getComputedStyle(sign);
    const canvas = page.document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext("2d");
    paint.fillStyle = sign.matches(".dot") ? style.backgroundColor : style.color;
    paint.fillRect(0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0] = [...(paint.getImageData(0, 0, 1, 1).data as Iterable<number> & ArrayLike<number>)];
    if (Math.max(red, green, blue) - Math.min(red, green, blue) < 50) return "grey";
    if (red > 1.4 * green && red > 1.4 * blue) return "red";
    if (red >= green && green > 1.3 * blue) return "amber";
    if (green > red && green > 1.1 * blue) return "green";
    return `rgb(${red}, ${green}, ${blue})`;
  });
const chip = async (world: World, words: string): Promise<Locator> => {
  const all = (await panel(world)).locator(".chip").filter({ visible: true });
  const it = all.filter({ hasText: words });
  if ((await it.count()) !== 1) throw new Error(`The top of the OBS panel says: ${(await all.allInnerTexts()).join(" · ") || "nothing"}`);
  return it;
};
Then("the OBS panel says {string} in {colour}", async (world: World, words: string, colour: Colour) => {
  const it = await chip(world, words);
  expect({ says: (await it.innerText()).trim(), in: await colourOf(it) }).toEqual({ says: words, in: colour });
});
const pill = async (world: World): Promise<Locator> => (await dashboard(world)).page.locator("#top-pill");
/** The windows are told how each part is every 5 seconds. */
const HEALTH_MS = 5_000;
const pillSays = async (world: World, words: string): Promise<void> => {
  let said = "";
  for (let waited = 0; waited <= HEALTH_MS; waited += 500) {
    await world.moment();
    // By all it says: with little room it shows its picture alone.
    said = ((await (await pill(world)).locator(".pill-words").textContent()) ?? "").trim();
    if (said === words) return;
  }
  const { checks } = await (await world.client()).request("diagnostics.getHealth", {});
  throw new Error(`It says: ${said}. Diagnostics has:${checks.map(({ name, state, reason }) => `\n  ${name}: ${state} · ${reason}`).join("")}`);
};
Given("the pill at the top says {string}", pillSays);
Then("the pill at the top says {string}", pillSays);

// ------------------------------------------------------------ the panel on the dashboard

Given("the OBS panel says {string}", async (world: World, words: string) => {
  if (!world.obs.it.running) await world.obs.opens();
  await (await dashboard(world)).says(words, await panel(world));
});
/** To the second: OBS is asked every two, and the panel counts on by itself between its answers. */
Then("the OBS panel says that it has recorded for {string}", async (world: World, time: string) => {
  const words = await (await dashboard(world)).words(await panel(world));
  const seconds = (said: string): number => said.split(":").reduce((all, one) => all * 60 + Number(one), 0);
  const [said] = /\d+:\d\d:\d\d/.exec(words) ?? [];
  if (said === undefined) throw new Error(`It says: ${words}`);
  expect({ said, isIt: Math.abs(seconds(said) - seconds(time)) <= 1 }).toEqual({ said, isIt: true });
});
When("OBS warns of {string}", async (world: World, what: string) => {
  await troubles(world, what);
  await world.moment();
});
Then("the OBS panel is right of Chat, above Activity", async (world: World) => {
  const screen = await dashboard(world);
  const [obs, chat, activity] = await Promise.all(
    ["OBS", "Chat", "Activity"].map((name) => screen.box(screen.page.getByRole("region", { name, exact: true }).filter({ visible: true }))),
  );
  expect({ rightOfChat: obs!.x >= chat!.x + chat!.width, aboveActivity: obs!.y + obs!.height <= activity!.y }).toEqual({
    rightOfChat: true,
    aboveActivity: true,
  });
});
const heights = new WeakMap<World, number>();
const height = async (world: World): Promise<number> => (await (await dashboard(world)).box(await panel(world))).height;
/** Its own Details, not a warning's. */
const details = async (world: World, open: boolean): Promise<void> => {
  const its = (await panel(world)).getByRole("button", { name: "Details" });
  if ((await its.getAttribute("aria-expanded")) !== String(open)) await its.click();
  await world.moment();
};
Given("I made the OBS panel taller", async (world: World) => {
  const screen = await dashboard(world);
  // As tall as my other monitor: a small window has no room to give it.
  await screen.page.setViewportSize({ width: 1280, height: 1400 });
  await details(world, true);
  const usual = await height(world);
  await screen.press("Edit layout");
  await screen.page.getByRole("button", { name: "Move OBS", exact: true }).focus();
  await screen.key(Array(10).fill("Shift + Down").join(", "));
  await screen.press("Done");
  await details(world, true);
  heights.set(world, await height(world));
  expect(heights.get(world)).toBeGreaterThan(usual + 10);
  await details(world, false);
});
/** Taken by its handle, and let go over the side of another. */
const puts = async (world: World, over: string, side: "right" | "top"): Promise<void> => {
  const screen = await dashboard(world);
  await screen.press("Edit layout");
  const from = await screen.box(screen.page.getByRole("button", { name: "Move OBS", exact: true }));
  const to = await screen.box(screen.page.getByRole("region", { name: over, exact: true }).filter({ visible: true }));
  const { mouse } = screen.page;
  await mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await mouse.down();
  await mouse.move(from.x + from.width / 2 + 20, from.y + from.height / 2 + 20, { steps: 3 });
  await (side === "right" ? mouse.move(to.x + to.width - 30, to.y + to.height / 2, { steps: 5 }) : mouse.move(to.x + to.width / 2, to.y + 5, { steps: 5 }));
  await mouse.up();
  await world.moment();
  await screen.press("Done");
  await world.moment();
};
When("I put the OBS panel beside the Music panel", (world: World) => puts(world, "Music", "right"));
When("I put the OBS panel back in the column", (world: World) => puts(world, "Activity", "top"));
Then("the scene menu is on the OBS panel", async (world: World) => {
  const { name } = await (await world.client()).request("obs.getState", {}).then(({ currentScene }) => currentScene!);
  // On what is under its header, not in the header itself.
  expect(
    await (
      await panel(world)
    )
      .locator(".panel-body")
      .getByRole("button", { name: `Scene on air: ${name}. Switch scene` })
      .filter({ visible: true })
      .count(),
  ).toBe(1);
});
Then("the OBS panel says how long I have been live and how much is dropped", async (world: World) => {
  expect(await (await dashboard(world)).words(await panel(world))).toMatch(/Streaming \d+:\d\d:\d\d · [\d.]+% dropped/);
});
Then("a red line on the OBS panel says that my microphone is muted", async (world: World) => {
  const line = (await panel(world)).locator(".panel-body p").filter({ visible: true, hasText: '"Mic/Aux" muted' });
  expect(await line.count()).toBe(1);
  expect(await colourOf(line)).toBe("red");
});
Then("the OBS panel is as tall as I made it", async (world: World) => expect(Math.abs((await height(world)) - heights.get(world)!)).toBeLessThan(1));
Then("only the header of the OBS panel is left", async (world: World) => {
  const screen = await dashboard(world);
  const its = await panel(world);
  expect(await its.locator(".panel-body").filter({ visible: true }).count()).toBe(0);
  const head = await screen.box(its.locator(".panel-head"));
  expect((await height(world)) - head.height).toBeLessThan(6);
});
Then("the OBS panel has the figures:", async (world: World, { rows }: Under) => {
  expect(await (await panel(world)).locator(".tile > span").allInnerTexts()).toEqual(rows.map(({ figure }) => figure));
});
Then("the OBS panel says the free disk space, the OBS version and how long I have been live", async (world: World) => {
  const words = await (await dashboard(world)).words(await panel(world));
  for (const said of [/\d+ GB free/, /OBS 33\.0\.3/, /Streaming \d+:\d\d:\d\d/]) expect(words).toMatch(said);
});
When("OBS has new figures", async (world: World) => {
  await world.obs.does(({ stats }) => {
    stats.cpuUsage = 23;
    stats.activeFps = 48;
  });
});
Then("the OBS panel has them within a few seconds", async (world: World) => {
  await world.time.advance(5_000);
  const tiles = (await (await panel(world)).locator(".tile").allInnerTexts()).map((words) => words.replace(/\s+/g, " "));
  expect(tiles.find((one) => one.startsWith("FPS"))).toMatch(/^FPS 48 /);
  // The CPU is told as it has been over the last looks.
  expect(tiles.find((one) => one.startsWith("CPU"))).not.toMatch(/^CPU 5\.0% /);
});

// ------------------------------------------------------------ the OBS page

Then("the page says that ShowSteward reconnects by itself", (world: World) => here(world).says("reconnect"));
const address = async (world: World): Promise<string> => world.music.source();
Then("{string} says the music page's address", async (world: World, name: string) => {
  expect(name).toBe(MUSIC);
  await here(world).saysOf(
    name,
    (await address(world))
      .replace(/^http:\/\//, "")
      .split("?")[0]!
      .replace(/\/$/, ""),
  );
});
Then("I am told how {string} and {string} are", async (world: World, overlay: string, music: string) => {
  expect([overlay, music]).toEqual(["ShowSteward Overlay: Main", MUSIC]);
  await here(world).told("All 1 overlay source and the music checked. Overlay: 1 to put right. Music: In every scene.");
});
Then("I have copied the music page's address", async (world: World) => expect(await here(world).copied()).toBe(await address(world)));

// ------------------------------------------------------------ setup

Then("{string} isn't ticked", async (world: World, name: string) => {
  const boxes = await here(world).allTicked();
  expect(boxes).not.toContain(name);
  // It is there to be ticked.
  await here(world).says(name);
});
Given("ShowSteward is in none of my scenes", async (world: World) => {
  await world.obs.opens();
  expect(world.obs.it.inputs.filter(({ kind }) => kind === "browser_source")).toEqual([]);
});

When("I press the keys {string}", (world: World, keys: string) => here(world).key(keys.replaceAll("Esc", "Escape")));

// ------------------------------------------------------------ choosing a step of a rule

Then("the list has these steps under:", async (world: World, { rows }: Under) => {
  const all = await here(world).underHeadings();
  const there = rows.map(({ group = "", step = "" }) => ({ group, step, is: all.some(({ heading, name }) => heading === group && name.startsWith(step)) }));
  if (there.some(({ is }) => !is)) throw new Error(`The list has:${all.map(({ heading, name }) => `\n  ${heading} | ${name}`).join("")}`);
});

// ------------------------------------------------------------ the scenes I tick in setup

/** These and no others. */
Given("these are ticked:", async (world: World, { rows }: Under) => {
  const names = rows.map((row) => Object.values(row)[0]!);
  const { ticked, more } = await here(world).ticks(names);
  for (const name of more) await here(world).turn(name, false);
  for (const name of names) if (!ticked.includes(name)) await here(world).turn(name, true);
  expect(await here(world).ticks(names)).toEqual({ ticked: names, more: [] });
});
