/** What is done and seen on the Sounds and Read aloud pages, and in what the dashboard says of a sound. */
import { expect } from "vitest";
import { opens } from "../../run/by-name.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { lane } from "../shared/alerts.js";
import { currency, gives } from "../shared/coins.js";
import { haveSound, saves, soundsOf, viewersSound } from "../shared/sounds.js";
import { redeems } from "../shared/stream.js";
import { haveWidget, onMyOverlay } from "../shared/widgets.js";
import { firstStart, playsASound } from "./from-commands.js";

const { Given, When, Then } = at("screen");
const here = (world: World) => world.windows.front();

// ------------------------------------------------------------ the Sounds page

When("I tick:", async (world: World, { rows }: Under) => {
  for (const { sound = "" } of rows) await here(world).turn(sound, true);
});
/** With the keyboard: to its beginning, and from there a tenth of a second at a time. */
When("I choose its first {int} seconds as the part that plays", async (world: World, seconds: number) => {
  const { page } = here(world);
  const [start, end] = ["Where it starts", "Where it ends"].map((name) => page.getByRole("slider", { name }));
  await start!.press("Home");
  await end!.focus();
  for (let i = 0; i < 400 && Number(await end!.getAttribute("aria-valuenow")) > seconds * 1_000; i++) await end!.press("ArrowLeft");
  expect(await end!.getAttribute("aria-valuenow")).toBe(String(seconds * 1_000));
  await world.moment();
});

opens("Sounds' Settings", async (world) => {
  await world.windows.goTo("Sounds");
  await here(world).choose("Settings");
});

Given("my commands were moved to Sounds", async (world: World) => {
  await playsASound(world, [{ name: "!boo" }]);
  await firstStart(world);
});
const note = (world: World) => here(world).page.locator(".sn-moved").filter({ visible: true });
Then("the page has the note about what became of my commands", async (world: World) => {
  expect(await note(world).count()).toBe(1);
  expect((await note(world).innerText()).replace(/\s+/g, " ")).toContain("!boo #boo");
});
Then("the page doesn't have the note about what became of my commands", async (world: World) => {
  await expect(note(world).count()).resolves.toBe(0);
  // The page has all it has to show.
  expect(await here(world).words()).toMatch(/Add a sound|New command/);
});

Given("the layout on air has a Sounds widget", (world: World) => haveWidget(world, "Sounds"));
When("the layout on air has no Sounds widget", async (world: World) => {
  const { layout, id } = await onMyOverlay(world, "Sounds");
  await world.puts((client) => client.request("overlayLayout.remove", { layout, id }));
});

// ------------------------------------------------------------ what waits, on the dashboard

const REWARD = "Its reward";
/** Alerts are paused, so that each stays where it is. What was paid is what the sound, or its reward, costs. */
Given("these are waiting, in turn:", async (world: World, { rows }: Under) => {
  const client = await world.client();
  await world.overlay.ready();
  await client.request("queues.pause", { lane: "alerts" });
  for (const { who = "", what = "", "played from": from = "", paid = "" } of rows) {
    const person = personCalled(who);
    const { addedAt: _at, ...its } = (await viewersSound(world, what)).sound;
    const [amount, of = ""] = paid.split(" ");
    const cost = Number(amount);
    if (from === REWARD) {
      const reward = { ...its.reward, on: true, cost };
      await world.puts(() => saves(client, { ...its, reward }));
      await redeems(world, person, reward.title);
    } else {
      if (paid !== "Nothing") {
        await gives(world, person, cost, of);
        await world.puts(() => client.request("points.save", { on: true }));
      }
      await world.puts(async () =>
        saves(client, paid === "Nothing" ? its : { ...its, price: { on: true, amount: cost, currency: await currency(world, of) } }),
      );
      await world.says(person, what);
    }
    await world.time.settle();
  }
  expect((await lane(world)).queued.map(({ ruleName }) => ruleName)).toEqual(rows.map(({ what }) => what));
});
/** So many seconds after a sound was first asked for, others are while alerts are paused, and only one of them can wait. */
Given("these sounds were asked for in chat:", async (world: World, { rows }: Under) => {
  const client = await world.client();
  await world.overlay.ready();
  const { settings } = await client.request("sounds.get", {});
  await world.puts(() => client.request("sounds.saveSettings", { settings: { ...settings, queueMost: 1 } }));
  /** Answers when it was said. */
  const asks = async ({ who = "", says = "" }: Record<string, string>, notBefore = 0): Promise<number> => {
    if (!(await soundsOf(world)).some(({ sound }) => `#${sound.name}` === says)) await haveSound(world, says);
    await world.time.advance(Math.max(0, notBefore - world.time.now()));
    const at = world.time.now();
    await world.says(personCalled(who), says);
    await world.time.settle();
    return at;
  };
  const [first, ...others] = rows;
  expect(first?.became).toBe("Played");
  const asked = await asks(first!);
  await world.time.sees(() => expect(world.overlay.sounds()).not.toEqual([]), 100, 2_000);
  const { sound } = await viewersSound(world, first!.says!);
  await world.time.advance(sound.endMs - sound.startMs);
  await client.request("queues.pause", { lane: "alerts" });
  for (const row of others) {
    const left = /^(\d+) seconds of its wait left$/.exec(row.became ?? "")?.[1];
    await asks(row, left ? asked + (sound.waitSeconds - Number(left)) * 1_000 : 0);
  }
  expect((await lane(world)).queued.map(({ ruleName }) => ruleName)).toEqual(
    others.filter(({ became }) => became === "1st in the queue").map(({ says }) => says),
  );
});
/** The button at the end of its line. */
When("I take out {string}", async (world: World, name: string) => {
  const { page } = here(world);
  await page
    .getByRole("button", { name: new RegExp(`^Take ${name} out`) })
    .filter({ visible: true })
    .click();
  await world.moment();
});
/** The line in my chat of what they said last. */
Then("{who}'s message says {string}", async (world: World, who: Person, words: string) => {
  const { text } = world.onTwitch.lastLineOf(who);
  const line = here(world).page.locator("[role=listitem], .chat-line, li").filter({ hasText: who.name }).filter({ hasText: text }).last();
  expect((await line.innerText()).replace(/\s+/g, " ")).toContain(words);
});

// ------------------------------------------------------------ the preview of an alert

Then("the preview plays the alert", async (world: World) => {
  const line = here(world).page.getByRole("complementary", { name: "Preview" }).getByRole("slider", { name: "Time in the alert" });
  // Out of sight it stands still, and what I press is a good way below it.
  await line.scrollIntoViewIfNeeded();
  const isAt = async (): Promise<number> => Number(await line.getAttribute("aria-valuenow"));
  const before = await isAt();
  await world.time.sees(async () => expect(await isAt(), "the seconds on the time line").toBeGreaterThan(before), 100, 2_000);
});
