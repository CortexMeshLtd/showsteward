/** The warnings as they are drawn: the rows at the top of my dashboard, the compact strip's one, and the page they are set up on. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { setting, settingCalled } from "../../run/by-name.js";
import { personCalled } from "../../run/people.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");
const MINUTE = 60_000;
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ on the dashboard

const strip = (on: Screen): Locator => on.page.locator(".warnings-strip");
const COLOURS: Record<string, string> = { bad: "red", warn: "amber", good: "green", info: "" };
Page.Then("the dashboard's warnings are:", async (world: World, { rows }: Under) => {
  const all = await strip(here(world))
    .locator(".warn-row")
    .filter({ visible: true })
    .evaluateAll((them) => {
      interface El {
        className: string;
        innerText: string;
        querySelector(selector: string): El | null;
        querySelectorAll(selector: string): Iterable<El>;
      }
      return (them as unknown as El[]).map((row) => ({
        warning: row.querySelector("b")!.innerText.trim(),
        tone: /\b(bad|warn|good|info)\b/.exec(row.className)?.[1] ?? row.className,
        buttons: [...row.querySelectorAll(".actions button")].map((one) => one.innerText.trim()).join(", "),
      }));
    });
  expect(all.map(({ warning, tone, buttons }) => ({ warning, colour: COLOURS[tone] ?? tone, buttons }))).toEqual(rows);
});
Page.Then("the dashboard's warnings are at most {int} pixels tall", async (world: World, height: number) =>
  expect((await here(world).box(strip(here(world)))).height).toBeLessThanOrEqual(height),
);
/** Its scene has been up for as long as I allow one, after the scene I would go back to. */
When("{string} is up too long after {string}", async (world: World, waiting: string, before: string) => {
  await world.obs.hasScene(before);
  await world.obs.hasScene(waiting);
  // My overlay is in both, as it is in every scene of mine.
  await world.overlay.ready();
  await world.isInEveryScene();
  await world.obs.does((obs) => obs.switchScene(before));
  const client = await world.client();
  const { settings } = await client.request("warnings.get", {});
  await client.request("warnings.saveSettings", { settings: { ...settings, waitingScene: { ...settings.waitingScene, on: true, scenes: [waiting] } } });
  await world.obs.does((obs) => obs.switchScene(waiting));
  await world.time.advance(settings.waitingScene.minutes * MINUTE);
});

// ------------------------------------------------------------ in the compact strip

Given("{int} people have chatted", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.says(personCalled(`viewer_${i}`), `hello from ${i}`);
});
Page.Then("{int} whole lines of chat are in view, and nothing scrolls", async (world: World, count: number) => {
  const { page } = here(world);
  const log = page.getByRole("log", { name: "Latest chat" });
  const around = (await log.boundingBox())!;
  const lines = await Promise.all((await log.locator(":scope > *").all()).map((line) => line.boundingBox()));
  const whole = lines.filter((box) => box !== null && box.height > 0 && box.y >= around.y - 1 && box.y + box.height <= around.y + around.height + 1);
  expect(whole).toHaveLength(count);
  const scrolls = await page.evaluate(() => {
    const { scrollHeight, clientHeight } = (globalThis as unknown as { document: { documentElement: { scrollHeight: number; clientHeight: number } } }).document
      .documentElement;
    return scrollHeight > clientHeight + 1;
  });
  expect(scrolls).toBe(false);
});
Page.Then("the warning has its own row under the first, with {string}", async (world: World, words: string) => {
  const page = here(world);
  const row = page.page.locator(".compact-warning");
  expect(await row.innerText()).toContain(words);
  const first = await page.box(page.page.locator(".compact-status"));
  expect((await page.box(row)).y).toBeGreaterThanOrEqual(first.y + first.height - 1);
});

// ------------------------------------------------------------ their page

Given("the microphone chosen in the pre-show check is {string}", async (world: World, name: string) => {
  const client = await world.client();
  const { settings } = await client.request("preshow.get", {});
  await client.request("preshow.saveSettings", { settings: { ...settings, microphone: name === "none" ? null : name } });
});
Given("OBS has the microphone {string}", async (world: World, name: string) => {
  if (name === "none") {
    // Its camera's own is no microphone I talk into.
    world.obs.it.micNames = [];
    world.obs.it.inputs = world.obs.it.inputs.filter(({ kind }) => !/_input_capture$|^dshow_input$/.test(kind));
  }
  await world.obs.opens();
  if (name !== "none") world.obs.source(name);
});
const NO_DEVICE = "none";
/** On the Audio routing page: what ShowSteward plays to me through. */
setting("Listen sound device", {
  get: async (world) => (await (await world.client()).request("music.getSettings", {})).listenDevice?.name ?? NO_DEVICE,
  set: async (world, name) => (await world.client()).request("music.setSettings", { listenDevice: name === NO_DEVICE ? null : { id: name, name } }),
});
Given("I have a Read aloud voice", async (world: World) => {
  const { usualVoice } = await (await world.client()).request("readAloud.get", {});
  expect(usualVoice).not.toBeNull();
});
Given("no headphones are plugged in", (world: World) => expect([...world.sound.names]).toEqual([]));
Page.When("{string} is set to {string} in another window", async (world: World, name: string, to: string) => {
  await settingCalled(name).set(world, to);
  await world.moment();
});
