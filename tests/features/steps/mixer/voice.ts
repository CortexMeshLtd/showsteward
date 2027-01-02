/** How my microphone sounds, and hearing myself before anybody else does. */
import { expect } from "vitest";
import type { fineOf } from "../../../../apps/desktop/src/renderer/mixer/mixer-format.js";
import { FINE_ROWS } from "../../../../apps/desktop/src/renderer/mixer/mixer-format.js";
import type { EngineCommand } from "../../../../packages/protocol/src/index.js";
import { heardNow, type Sound } from "../../run/hearing.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { mixerNow, mixerSound, type MixerSound } from "../shared/mixer.js";
import { choosesVoice, itsVoice, voiceNow } from "./by-name.js";

const MIC = "Microphone";
Given("my voice is {string}", async (world: World, name: string) => {
  await world.puts(() => choosesVoice(world, name));
});
Then("my voice is {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await itsVoice(world)).toBe(name);
});
When("I choose the voice {string}", (world: World, name: string) => world.does(() => choosesVoice(world, name)));

/** What the program that mixes makes of my microphone. */
const told = (world: World) => {
  const mic = world.mixer.told()?.channels.find(({ kind }) => kind === "mic");
  if (!mic?.voice) throw new Error("The mixer has no microphone");
  return mic;
};
const isTold = (world: World): Record<string, string> => {
  const { voice, even01 } = told(world);
  const fine = { ...voice!, evenness: Math.round(even01 * 100) };
  return Object.fromEntries(FINE_ROWS.map(({ title, key, words }) => [title, words((fine as unknown as ReturnType<typeof fineOf>)[key])]));
};
Then("the mixer has my microphone at:", async (world: World, { rows }: Under) => {
  await world.mixer.isTold();
  const now = isTold(world);
  expect(rows.map(({ what = "" }) => ({ what, is: now[what] }))).toEqual(rows);
});
const CLEANS: Record<string, "noise" | "breaths"> = { "Remove background noise": "noise", "Take out breaths": "breaths" };
Then("my microphone goes without {string}", async (world: World, words: string) => {
  const what = CLEANS[words];
  if (!what) throw new Error(`Say what "${words}" is to the microphone, in steps/mixer/voice.ts`);
  await world.mixer.isTold();
  const { voice } = told(world);
  expect({ noise: voice!.noise, breaths: voice!.breaths }).toEqual({ noise: true, breaths: true, [what]: false });
});
const mics = new WeakMap<World, MixerSound>();
beforeWhen(/^only my voice has changed for "Microphone"$/, async (world) => void mics.set(world, await mixerSound(world, MIC)));
Then("only my voice has changed for {string}", async (world: World, name: string) => {
  const now = await mixerSound(world, name);
  const before = mics.get(world)!;
  expect(now.voice!.preset).not.toBe(before.voice!.preset);
  expect({ ...now, voice: { ...now.voice, preset: null, fine: null } }).toEqual({ ...before, voice: { ...before.voice, preset: null, fine: null } });
});

// ------------------------------------------------------------ hearing it first

const sampled = (world: World): string[] =>
  (world.mixer.now()?.commands ?? []).flatMap((command: EngineCommand) => (command.kind === "sample" ? [command.what] : []));
const sample = async (world: World) => (await mixerNow(world)).sample;
/** What viewers hear is none of it. */
const before = new WeakMap<World, Sound[]>();
beforeWhen(/in my headphones only$/, async (world) => void before.set(world, await forViewers(world)));
const forViewers = async (world: World): Promise<Sound[]> => (await heardNow(world, "viewers")).map(({ name, loud }) => ({ name, loud }));
const playsForMe = async (world: World, what: "playing-mic" | "playing-mix"): Promise<void> => {
  await world.time.settle();
  expect((await sample(world)).doing).toBe(what);
  expect(await forViewers(world)).toEqual(before.get(world));
};
Then("my words play in my headphones only", async (world: World) => {
  await playsForMe(world, "playing-mic");
  expect(await sample(world)).toMatchObject({ kept: true });
});
Then("{int} seconds of all that viewers heard play in my headphones only", (world: World) => playsForMe(world, "playing-mix"));
Then("the rest of the same words play with Richness at {int}%", async (world: World, richness: number) => {
  await world.mixer.isTold();
  expect(await sample(world)).toEqual({ doing: "playing-mic", kept: true });
  // Not recorded again.
  expect(sampled(world)).toEqual(["mic", "again"]);
  expect(isTold(world)).toMatchObject({ Richness: `${richness}%` });
  expect((await voiceNow(world)).preset).toBeDefined();
});
Given("I have listened to a recording of myself", async (world: World) => {
  world.mixer.iSpeak();
  await world.puts((client) => client.request("mixer.sample", { what: "mic" }));
  // As long again to hear it.
  await world.time.advance(10_500);
  expect(await sample(world)).toEqual({ doing: null, kept: true });
});
Then("nothing is being recorded", async (world: World) => {
  await world.time.settle();
  expect(["recording-mic", "recording-mix"]).not.toContain((await sample(world)).doing);
  expect(sampled(world).at(-1)).toBe("stop");
});
Then("nothing is played back", async (world: World) => {
  // Longer than any recording takes.
  for (let second = 0; second < 11; second++) {
    expect((await sample(world)).doing).toBeNull();
    await world.time.advance(1_000);
  }
});
Then("nothing is recorded", async (world: World) => {
  await world.time.advance(1_000);
  expect(sampled(world)).toEqual([]);
  expect((await sample(world)).doing).toBeNull();
});
