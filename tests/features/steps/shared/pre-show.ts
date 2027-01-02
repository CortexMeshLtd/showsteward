/** The pre-show check, my microphone, and what has to be so for it to have nothing to say. */
import { expect } from "vitest";
import type { PreshowLine, PreshowState } from "../../../../packages/protocol/src/index.js";
import { checkLook } from "../../../../apps/desktop/src/renderer/preshow/preshow-format.js";
import { at, Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");

const db = (value: number): number => 10 ** (value / 20);
/** What OBS's meter shows, twenty times a second: words of 300 ms with 200 ms between, in a room this loud. */
const talking = (loud: number, room: number) => (n: number) => (n % 10 < 6 ? db(loud) : db(room));
const SOUNDS: Record<string, (reading: number) => number> = {
  "my voice": talking(-14, -60),
  "my voice, quietly": talking(-38, -70),
  "my voice, quietly over a fan": talking(-30, -48),
  "my voice, without the key for push to talk": talking(-14, -60),
  nothing: () => 0,
  "a fan": (n) => db(-35 + 3 * Math.sin(n)),
  "typing and knocks on the desk": (n) => (n % 40 < 2 ? 0.9 : n % 5 < 2 ? db(-30) : db(-62)),
};
export function sound(what: string): (reading: number) => number {
  const known = SOUNDS[what];
  if (!known) throw new Error(`Say how "${what}" sounds, in steps/shared/pre-show.ts`);
  return known;
}
When("my microphone picks up {string}", async (world: World, what: string) => {
  if (!world.obs.spokenOf) await world.obs.opens();
  world.obs.picksUp(sound(what), { pushToTalk: what.endsWith("push to talk") });
});

const state = async (world: World): Promise<PreshowState> => (await world.client()).request("preshow.get", {});
/** My stream's things as they are for whoever has everything set up. */
Given("everything the pre-show check looks at is fine", async (world: World) => {
  await world.overlay.ready();
  if (!world.obs.isHeard) world.obs.picksUp(SOUNDS["my voice"]!);
  await world.time.settle();
});

async function check(world: World): Promise<void> {
  await world.does((client) => client.request("preshow.check", {}));
}
When("I start the pre-show check", check);
When("I run the pre-show check", async (world: World) => {
  await check(world);
  // It listens to me meanwhile, in a story that has me speak then.
  if (world.toCome.includes("I speak")) return world.time.sees(async () => expect(await listens(world)).toBe(true), 100, 10_000);
  await world.time.sees(async () => expect((await state(world)).check?.phase).toBe("done"), 100, 40_000);
});

const COLOURS: Partial<Record<PreshowLine["level"], string>> = { bad: "red", look: "amber", ok: "green" };
const listens = async (world: World): Promise<boolean> => (await state(world)).check?.lines.some(({ level }) => level === "listening") ?? false;
/** How soon it says what has changed since. */
const AT_ONCE = 2_000;
/** All it says, in its own order: what the lines are, and what stands above them. */
export const says = async (world: World): Promise<string[]> => {
  await world.time.settle();
  const { check: made, settings } = await state(world);
  const { title, text } = checkLook(made, settings, world.time.now());
  return [title, text, ...(made?.lines ?? []).flatMap(({ title, detail }) => [title, ...(detail ? [detail] : [])])];
};
const look = async (world: World, words: string): Promise<void> => {
  const said = await says(world);
  if (!said.some((one) => one.includes(words))) throw new Error(`It says:\n  ${said.join("\n  ")}`);
};
Core.Then("the pre-show check says {string}", async (world: World, words: string) => {
  // Asked to listen, it says what it has heard once it has.
  if (!world.obs.isSilent) for (let gone = 0; gone < 6_000 && (await listens(world)); gone += 100) await world.time.advance(100);
  await world.time.sees(() => look(world, words), 100, AT_ONCE);
});
Core.Then("the pre-show check doesn't say {string}", async (world: World, words: string) => {
  await world.time.advance(AT_ONCE);
  const said = await says(world);
  if (said.some((one) => one.includes(words))) throw new Error(`It says:\n  ${said.join("\n  ")}`);
});
Core.Then("the pre-show check says:", (world: World, { rows }: Under) => world.time.sees(() => hasLines(world, rows), 100, AT_ONCE));
async function hasLines(world: World, rows: Under["rows"]): Promise<void> {
  await world.time.settle();
  const lines = (await state(world)).check?.lines ?? [];
  const now = rows.map((row) => {
    const line = lines.find(({ title }) => title === row.line);
    if (!line) throw new Error(`It has no line "${row.line}". It says:\n  ${lines.map(({ title }) => title).join("\n  ")}`);
    const said: Record<string, string> = {
      line: line.title,
      why: line.detail ?? "",
      note: "",
      colour: COLOURS[line.level] ?? line.level,
      button: line.fix?.label ?? "",
    };
    // A note is one of the things that stand under it.
    if (row.note && line.detail?.includes(row.note)) said.note = row.note;
    return Object.fromEntries(Object.keys(row).map((what) => [what, said[what]]));
  });
  expect(now, JSON.stringify(now)).toEqual(rows);
}
