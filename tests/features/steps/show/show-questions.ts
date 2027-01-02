/** What the running order asks me, in whichever window I have open, and what I answer. */
import { expect } from "vitest";
import { questionWords } from "../../../../apps/desktop/src/renderer/shows/shows-format.js";
import type { ShowQuestion } from "../../../../packages/protocol/src/index.js";
import type { Screen } from "../../run/screen.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { changeShow, hasStarted, myShow } from "../shared/my-show.js";

const { Given, When, Then } = at("screen");

const asks = async (world: World): Promise<ShowQuestion | null> => (await (await world.client()).request("shows.get", {})).asking;
const begin = async (world: World): Promise<void> => {
  await (await world.client()).request("shows.start", { from: "dashboard" });
  await hasStarted(world);
};
/** It runs, whatever it asked first. */
const isRunning = async (world: World): Promise<void> => {
  await begin(world);
  const question = await asks(world);
  if (!question) return;
  await (await world.client()).request("shows.answer", { id: question.id, answer: "yes" });
  await hasStarted(world);
};
/** What brings each about, by its own words. */
const BY: Record<string, (world: World) => Promise<unknown>> = {
  "Not quite ready": async (world) => {
    const mic = world.obs.source("Mic/Aux");
    if (!mic.muted) await world.obs.does((obs) => obs.setMuted(world.obs.named("Mic/Aux"), true));
    await world.time.advance(1_000);
    await begin(world);
  },
  "Go live on Twitch now?": async (world) => {
    await world.overlay.ready();
    await changeShow(world, (show) => ({ ...show, goLive: true }));
    await begin(world);
    // The check finds something in a story that says nothing of it: started anyway, it asks this.
    const question = await asks(world);
    if (question?.kind !== "not-ready") return;
    await (await world.client()).request("shows.answer", { id: question.id, answer: "yes" });
    await hasStarted(world);
  },
  "End the stream as well?": async (world) => {
    await world.goLive();
    await changeShow(world, (show) => ({ ...show, endStream: true }));
    await isRunning(world);
    await (await world.client()).request("shows.end", { from: "dashboard" });
  },
  "End the show now?": async (world) => {
    await isRunning(world);
    await (await world.client()).request("shows.end", { from: "dashboard" });
  },
};
const last = new WeakMap<World, ShowQuestion>();
async function isAsked(world: World, title: string): Promise<void> {
  const bring = BY[title];
  if (!bring) throw new Error(`Say how the show comes to ask "${title}". It asks: ${Object.keys(BY).join(" · ")}`);
  if (!world.windows.isOpen()) await world.windows.show("dashboard");
  await myShow(world);
  await bring(world);
  const question = await asks(world);
  expect(question && questionWords(question).title).toBe(title);
  last.set(world, question!);
  await world.moment();
}
Given("the show asks {string}", isAsked);
When("the show asks {string}", isAsked);

/** It never arrives, and the page hears so. The one after it does. */
Given("my next answer gets lost on its way to ShowSteward", (world: World) => {
  world.service.instead.set("shows.answer", () => {
    world.service.instead.delete("shows.answer");
    return Promise.reject(new Error("The answer got lost"));
  });
});
Given("the compact strip is open", async (world: World) => void (await world.windows.strip(true)));
Given("setup is open", async (world: World) => void (await world.windows.show("dashboard", "#setup")));

/** What each window shows under it. */
const UNDER = {
  "the dashboard": ["dashboard", ".dash-board"],
  "the compact strip": ["dashboard", "#compact"],
  setup: ["dashboard", ".wizard"],
  "the Studio": ["studio", "#sidebar"],
} as const;
const dialogs = (on: Screen, title: string) => on.page.locator("dialog:modal").filter({ has: on.page.getByRole("heading", { name: title, exact: true }) });
for (const [where, [name, under]] of Object.entries(UNDER)) {
  Then(`{string} opens over ${where}`, async (world: World, title: string) => {
    await world.moment();
    const on = world.windows.at(name);
    if (!on) throw new Error(`${where} isn't open`);
    expect({ title, there: await dialogs(on, title).count() }).toEqual({ title, there: 1 });
    expect(await on.page.locator(under).filter({ visible: true }).count(), `what ${where} shows under it`).toBeGreaterThan(0);
  });
  Then(`{string} closes in ${where}`, async (world: World, title: string) => {
    await world.moment();
    expect(await dialogs(world.windows.at(name)!, title).count()).toBe(0);
  });
}
Then("ShowSteward is told I answered {string}", async (world: World, answer: string) => {
  await world.moment();
  const question = last.get(world)!;
  const { no, only, yes } = questionWords(question);
  const told = world.windows.asks
    .filter(({ method }) => method === "shows.answer")
    .map(({ params }) => params as { id: string; answer: "no" | "yes" | "show-only" });
  expect(told.map((one) => ({ of: one.id, answer: { no, "show-only": only, yes }[one.answer] }))).toEqual([{ of: question.id, answer }]);
});
