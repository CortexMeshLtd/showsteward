/** Recording that a rule asks for: the question, my answer, and what comes of it. */
import { expect } from "vitest";
import { questionWhat } from "../../../../apps/desktop/src/renderer/status/obs-recording-format.js";
import { button } from "../../run/by-name.js";
import { at, Given, Then, When } from "../../run/steps.js";
import { alsoAsked, isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const questions = async (world: World) => (await (await world.client()).request("obs.getRecording", {})).questions;
/** Only the first in the line is shown. */
alsoAsked(async (world) =>
  (await questions(world)).slice(0, 1).map((question) => {
    const answer = (allow: boolean) => async (): Promise<unknown> => (await world.client()).request("obs.answerRecording", { question: question.id, allow });
    return { asks: questionWhat(question), answers: { Allow: answer(true), "Not now": answer(false) } };
  }),
);
// Activity's own, beside a recording that was not started, and the dashboard's.
button("Start recording", async (world) => (await world.client()).request("obs.setRecording", { recording: true }));

Given("OBS can't write to its recording folder", async (world: World) => {
  if (!world.obs.it.running) await world.obs.opens();
  world.obs.it.record.startFails = "The recording folder can't be written to.";
});
at("core").Then("the question goes from every window", async (world: World) => {
  await world.time.settle();
  expect((await isAsked(world)).map(({ asks }) => asks)).toEqual([]);
});

at("screen").Then("the question goes from every window", async (world: World) => {
  await world.time.settle();
  for (const name of ["dashboard", "studio"] as const) {
    const window = world.windows.at(name);
    if (!window) throw new Error(`The ${name} isn't open, so nothing was asked there`);
    await window.notAsked();
  }
});

const ruleOf = (i: number): string => `Recording ${i}`;
const asks = async (world: World, i: number): Promise<void> => {
  await world.rules.have(ruleOf(i), await world.rules.read([{ what: "Step", is: "Start recording" }]));
  await world.rules.run(ruleOf(i));
};
When("{int} rules ask to start recording", async (world: World, count: number) => {
  if (!world.obs.it.running) await world.obs.opens();
  for (let i = 1; i <= count; i++) await asks(world, i);
});
When("another rule asks to start recording", async (world: World) => asks(world, (await questions(world)).length + 1));
for (const [i, place] of ["first", "second", "third"].entries())
  Then(`I am asked for the ${place} of them`, async (world: World) => {
    await world.time.settle();
    const [shown] = await questions(world);
    expect(shown).toMatchObject({ ruleName: ruleOf(i + 1), expiresAt: expect.any(Number) as number });
  });
