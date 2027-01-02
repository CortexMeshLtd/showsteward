/** Making a voice of my own: the recording, whether it will do, and the voice that comes of it. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { pcmChunks } from "../../../../apps/desktop/src/renderer/read-aloud/read-aloud-format.js";
import type { TakeCheck } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { button } from "../../run/by-name.js";
import { at, Given, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { standsFor } from "../shared/a-file.js";
import { readAloud, voiceCalled } from "./reading.js";

const Core = at("core");
const RATE = 24_000;
interface Recording {
  /** Of talking, in all. */
  talks: number;
  loud?: number;
  behind?: number;
}
/** Words of a second, each with a breath of a quarter of one after it. A real voice is as loud as these, and a room as quiet. */
export const RECORDINGS: Record<string, Recording> = {
  "has 18 seconds of talking": { talks: 18 },
  "has 9 seconds of talking": { talks: 9 },
  "is too quiet": { talks: 18, loud: 0.01 },
  "has loud music behind me": { talks: 18, behind: 0.1 },
};
/** With its breaths. */
export const secondsOf = ({ talks }: Recording): number => talks * 1.25;
function recorded({ talks, loud = 0.2, behind = 0.001 }: Recording): Float32Array {
  const tone = (at: number, hertz: number): number => Math.sin((2 * Math.PI * hertz * at) / RATE);
  const word = RATE;
  const whole = word + RATE / 4;
  return Float32Array.from({ length: talks * whole }, (_, at) => behind * tone(at, 90) + (at % whole < word ? loud * tone(at, 180) : 0));
}
/** Sent as the page sends it. */
async function takes(world: World, said: string): Promise<string> {
  const recording = RECORDINGS[said];
  if (!recording) throw new Error(`Say what a recording that "${said}" is like. There are: ${Object.keys(RECORDINGS).join(" · ")}`);
  const client = await world.client();
  const { take } = await client.request("readAloud.takeBegin", { sampleRate: RATE });
  for (const pcm of pcmChunks(recorded(recording))) await client.request("readAloud.takeAppend", { take, pcm });
  return take;
}
async function makes(world: World, take: string, name: string): Promise<void> {
  const made = await world.puts((client) => client.request("readAloud.voiceMake", { take }));
  if (!made.ok) throw new Error(`No voice came of it: ${made.reason}`);
  await world.puts((client) => client.request("readAloud.voiceSave", { voice: made.voice, name }));
}

/** What I am making at @core, where there is no page to hold it. */
const making = new WeakMap<World, { name: string; take?: string; check?: TakeCheck }>();
const now = (world: World) => {
  const it = making.get(world);
  if (!it) throw new Error("I am making no voice");
  return it;
};
Core.When("I am making the voice {string}", async (world: World, name: string) => {
  expect((await readAloud(world)).groups.own.available).toBe(true);
  making.set(world, { name });
});
Core.When("I stop a recording that {string}", async (world: World, said: string) => {
  const take = await takes(world, said);
  now(world).take = take;
  now(world).check = await (await world.client()).request("readAloud.takeCheck", { take });
});
const REFUSED = { "too short": "short", "too quiet": "quiet" } as const;
/** Its page says so, and nothing makes a voice of it. */
Core.Then("the recording is refused, as {string}", async (world: World, as: keyof typeof REFUSED) => {
  const { take = "", check } = now(world);
  expect(check?.problem).toBe(REFUSED[as]);
  expect(await (await world.client()).request("readAloud.voiceMake", { take })).toMatchObject({ ok: false });
});
canBeAsked("Make a voice from the recording", "readAloud.voiceMake");
button("Save this voice", async (world) => {
  const { name, take = "", check } = now(world);
  expect(check?.problem, "what is wrong with the recording").toBeNull();
  await makes(world, take, name);
});
Given("I have a voice of my own called {string}", async (world: World, name: string) => makes(world, await takes(world, "has 18 seconds of talking"), name));
Core.When("I delete the voice {string}", async (world: World, name: string) => {
  const { id } = await voiceCalled(world, name);
  await world.does((client) => client.request("readAloud.voiceDelete", { voice: id }));
});
Then("there is no voice {string}", async (world: World, name: string) =>
  expect((await readAloud(world)).voices.map((voice) => voice.name)).not.toContain(name),
);
/** By its file's name, by how it begins, and by some of what is in it, as a file of words has that. */
standsFor("Its recording", async (world) => {
  const [own] = (await readAloud(world)).voices.filter(({ group }) => group === "own").map(({ id }) => id.replace("own:", ""));
  if (own === undefined) throw new Error("I have no voice of my own");
  const recording = await readFile(path.join(await world.dir(), "data", "voices", own, "recording.wav"));
  return ["recording.wav", "WAVEfmt ", recording.subarray(9_000, 9_090).toString("base64")];
});
