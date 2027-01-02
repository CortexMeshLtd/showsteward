/** Commands that only play a sound, which become sounds: all of them once, and later one that I ask for. */
import { expect } from "vitest";
import { onlySoundStep, soundNameFrom } from "../../../../apps/desktop/src/renderer/sounds/sounds-format.js";
import { at, Given, Then, type Under, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { newSound } from "../shared/sounds.js";

/** What else such a command does, as its page has it. */
const ALSO: Record<string, { what: string; is: string }> = {
  "Reply in chat": { what: "Reply", is: "Boo, {user}!" },
  "Play an animation": { what: "Animation", is: "Marquee · Cheer" },
  "Read aloud": { what: "Read aloud", is: "What they typed" },
  "Run when someone follows": { what: "Trigger", is: "Someone follows" },
  "Check that they are new here": { what: "Check", is: "First time in your chat" },
};
export async function playsASound(world: World, rows: Under["rows"]): Promise<void> {
  for (const { name = "", "and also": also = "", volume = "100%", ...rest } of rows) {
    const more = ALSO[also];
    if (also !== "" && !more)
      throw new Error(`Say what "${also}" is of a command, in steps/sounds/from-commands.ts. There are: ${Object.keys(ALSO).join(" · ")}`);
    await world.commands.have(name, [
      { what: "Play a sound", is: `boo.wav, at ${volume} volume` },
      ...Object.entries(rest).map(([what, is]) => ({ what, is })),
      ...(more ? [more] : []),
    ]);
  }
}
Given("I have these commands, which play a sound:", (world: World, { rows }: Under) => playsASound(world, rows));
/** The one before it knew no sounds that viewers play, and left every command as it was. */
export const firstStart = (world: World): Promise<void> => world.keepInstead("sounds", (data) => ({ ...data, commandsMoved: false }));
When("this version of ShowSteward starts for the first time", firstStart);
Then("I have the command {string}", async (world: World, name: string) => {
  await world.time.settle();
  await world.commands.now(name);
});
Then("my commands are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect(
    (await world.commands.all())
      .filter(({ builtIn }) => !builtIn)
      .map(({ name }) => `!${name}`)
      .sort(),
  ).toEqual(rows.map(({ name }) => name).sort());
});
/** "Make it a sound" on its page, and then "Add". */
at("core").When("I make the command {string} a sound", async (world: World, name: string) => {
  const command = await world.commands.now(name);
  const only = onlySoundStep(command.steps);
  if (!only) throw new Error(`"${name}" does more than play a sound`);
  const facts = await (await world.client()).request("sounds.fileFacts", { asset: only.asset });
  const sound = await newSound(world, facts, { name: soundNameFrom(command.name), waitSeconds: command.cooldownSeconds, volumePercent: only.volumePercent });
  await world.does((client) => client.request("sounds.save", { sound, fromCommand: command.id }));
});
