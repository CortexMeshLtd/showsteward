/** Making a voice of my own on its page, with a microphone that is made up; and the voices on the Read aloud page. */
import { expect } from "vitest";
import { A_GOOD_ONE, microphoneInPage, type Hears, type Microphone } from "../../run/microphone-in-page.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { voiceCalled } from "./reading.js";
import { RECORDINGS, secondsOf } from "./my-voice.js";

const { Given, When, Then } = at("screen");
const here = (world: World) => world.windows.front();
const MAKING = "Make your own voice";

// ------------------------------------------------------------ the microphone

const refused = new WeakSet<World>();
type InPage = { showstewardMicrophone: Microphone };
const microphone = (world: World, change: Partial<Microphone>): Promise<void> =>
  here(world).page.evaluate((to) => void Object.assign((globalThis as unknown as InPage).showstewardMicrophone, to), change);
const hears = (world: World, its: Hears): Promise<void> => microphone(world, { hears: its });
const openNow = (world: World): Promise<number> => here(world).page.evaluate(() => (globalThis as unknown as InPage).showstewardMicrophone.open);
Given("Windows doesn't let ShowSteward use the microphone", (world: World) => Promise.resolve(void refused.add(world)));

const onItsPage = async (world: World): Promise<void> => {
  await world.windows.goTo(MAKING);
  await here(world).page.evaluate(microphoneInPage, A_GOOD_ONE);
  await microphone(world, { refused: refused.has(world) });
};
Given("I am making another voice", onItsPage);
/** Named, and as far as the page goes with the microphone there is. */
const making = async (world: World, name: string): Promise<void> => {
  await onItsPage(world);
  await here(world).type(name, "Voice name");
  await here(world).press("Continue");
  if (refused.has(world)) return;
  await world.time.settle();
  await here(world).press("Continue");
  await world.time.settle();
};
When("I am making the voice {string}", making);

// ------------------------------------------------------------ recording

/** Recording goes on already after "Record again". */
const records = async (world: World, said: string): Promise<void> => {
  const its = RECORDINGS[said];
  if (!its) throw new Error(`Say what a recording that "${said}" is like, in steps/sounds/my-voice.ts`);
  await hears(world, { loud: its.loud ?? A_GOOD_ONE.loud, behind: its.behind ?? A_GOOD_ONE.behind });
  if (await here(world).offers("Record")) await here(world).press("Record");
  await world.time.advance(secondsOf(its) * 1_000);
  await here(world).press("Stop");
  await world.time.settle();
};
When("I stop a recording that {string}", records);
When("I record the passage", (world: World) => records(world, "has 18 seconds of talking"));
Then("{string} has {int} ticks", async (world: World, name: string, count: number) => {
  const { page } = here(world);
  const card = page.locator(".card").filter({ has: page.getByText(name, { exact: true }), visible: true });
  expect({ ticked: await card.locator(".checks .ok").count(), not: await card.locator(".checks .no").count() }).toEqual({ ticked: count, not: 0 });
});
// ------------------------------------------------------------ the voices on the Read aloud page

Then("the voices on the page are:", async (world: World, { rows }: Under) => {
  const now: Under["rows"] = [];
  for (const its of await here(world).page.locator(".ra-voices > div").all()) {
    const group = await its.locator(".vgroup b").innerText();
    for (const voice of await its.locator(".ra-voice-name b").allInnerTexts()) now.push({ group, voice });
  }
  expect(now).toEqual(rows);
});
/** Its round button, which one of mine has nothing else to say it by. */
Then("my usual voice on the page is {string}", async (world: World, name: string) => {
  const it = here(world)
    .page.getByRole("radiogroup", { name: "Usual voice" })
    .getByRole("radio", { name: new RegExp(`^${name}\\b`) });
  expect(await it.isChecked()).toBe(true);
});

/** What it says of it is shown, and nothing records any more. */
Then("the recording stops and is checked", async (world: World) => {
  await world.time.settle();
  expect(await here(world).offers("Stop")).toBe(false);
  expect(await here(world).words()).toMatch(/That was a bit short|Ready to use/);
});

/** Windows takes its time: I have left before it opens. */
When("I leave the page before my microphone has opened", async (world: World) => {
  const { page } = here(world);
  await onItsPage(world);
  await microphone(world, { slow: true });
  await here(world).type("Cosy me", "Voice name");
  await here(world).press("Continue");
  await here(world).press("Read aloud", "the menu");
  await page.evaluate(() => (globalThis as unknown as InPage).showstewardMicrophone.opens!());
  await world.time.settle();
});
Then("my microphone isn't in use", async (world: World) => expect(await openNow(world)).toBe(0));
Then("my microphone is in use", async (world: World) => expect(await openNow(world)).toBe(1));

// ------------------------------------------------------------ the Read aloud page

const playsHere = (world: World): Promise<string[]> => here(world).plays();
Then("I hear {string} in the voice {string}, here and not on stream", async (world: World, words: string, name: string) => {
  const { id } = await voiceCalled(world, name);
  await world.time.sees(async () => expect(await playsHere(world)).toHaveLength(1), 50, 2_000);
  expect(world.voices.said.at(-1)).toEqual({ text: words, voice: id });
  expect(world.overlay.sounds()).toEqual([]);
});
When("what I hear finishes", async (world: World) => {
  expect(await playsHere(world)).toHaveLength(1);
  await world.time.sees(async () => expect(await playsHere(world)).toEqual([]), 100, 30_000);
});
Then("only {string} says {string}", async (world: World, name: string, words: string) => {
  await world.time.settle();
  const saying = here(world).page.locator(".voice").filter({ hasText: words });
  expect(await saying.locator(".ra-voice-name b").allInnerTexts()).toEqual([name]);
});
Then("the rule {string} is open", async (world: World, name: string) => {
  await world.time.settle();
  expect(here(world).page.url()).toMatch(/#automation\/rule\//);
  await here(world).says(name);
});
