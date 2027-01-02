/** A sound of my own in Your files, by the name it has there. */
import { BUILT_IN_SOUNDS } from "../../../../packages/protocol/src/index.js";
import { alsoHeard } from "../../run/hearing.js";
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { addsSound, mySound } from "../shared/alerts.js";

/** What "Listen" plays in the window in front of me, for me alone. How loud, it keeps to itself. */
alsoHeard(async (world, who) => {
  if (who !== "I" || !world.windows.isOpen()) return [];
  const all = await world.windows.front().plays();
  return all.map((src) => ({ name: BUILT_IN_SOUNDS.find(({ asset }) => decodeURIComponent(src).endsWith(`/${asset}`))?.name ?? src, loud: 100 }));
});

Given("I have the file {string}", addsSound);
When("I delete the file {string}", async (world: World, name: string) => {
  const id = await mySound(world, name);
  if (!id) throw new Error(`There is no file "${name}" in Your files`);
  await world.does((client) => client.request("assets.remove", { id }));
});

/** One in its HTML that is heard though alert sounds are muted: when-muted="play". */
Given("I have the animation {string}, with the sound {string} set to {string}", async (world: World, name: string, sound: string, how: string) => {
  if (how !== "Play anyway") throw new Error(`Say what "${how}" is, in steps/alerts/sound-files.ts`);
  const found = BUILT_IN_SOUNDS.find((one) => one.name === sound);
  if (!found) throw new Error(`No sound of ShowSteward's is called "${sound}"`);
  const document = {
    ...{ format: "showsteward-animation", version: 1, id: name.toLowerCase().replace(/\W+/g, "-"), name },
    ...{ stage: { width: 1920, height: 1080 }, durationMs: 4_000 },
    layers: [
      { type: "text", id: "words", name: "Words", x: 100, y: 100, width: 800, height: 200, text: name },
      { type: "sound", id: "sound", name: sound, asset: found.asset, whenMuted: "play" },
    ],
  };
  await world.puts((core) => core.request("animations.save", { document }));
});
