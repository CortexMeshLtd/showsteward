/** The tone that shows whether the music reaches viewers and me: the button, how it sounds, and why it might not be heard. */
import { expect } from "vitest";
import { button } from "../../run/by-name.js";
import { alsoHeard } from "../../run/hearing.js";
import { MUSIC } from "../../run/obs-world.js";
import { at, Given } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const { When } = at("core");

/** How loud the real page plays it is its own affair: here it is heard, or not. */
const LOUD = 0.3;
const NAME = "a soft tone";
const soundsIn = (world: World, ears: "viewers" | "me"): boolean => {
  const now = world.time.now();
  return world.music[ears].page()?.tones.some(({ at: began, ms }) => began <= now && now < began + ms) === true;
};
alsoHeard((world, who) => {
  if (who === "I") return soundsIn(world, "me") ? [{ name: NAME, loud: LOUD * 100 }] : [];
  const source = world.obs.it.inputs.find(({ name }) => name === MUSIC);
  return soundsIn(world, "viewers") && world.obs.onAir(MUSIC) && !source?.muted ? [{ name: NAME, loud: LOUD * 100 * (source?.volumeMul ?? 1) }] : [];
});

/** The one pressed last. */
const pressed = new WeakMap<World, { over: boolean; said: string[] }>();
const over = (world: World): Promise<void> => world.time.sees(() => expect(pressed.get(world)?.over).not.toBe(false), 100, 30_000);
button("Play a test tone", async (world) => {
  const client = await world.client();
  const { listenBy } = await client.request("music.getSettings", {});
  const tone = { over: false, said: [] as string[] };
  pressed.set(world, tone);
  // On both paths at once, as its page asks for it.
  const paths = (["stream", "listen"] as const).filter((output) => output === "stream" || listenBy !== "off");
  const asked = paths.map(async (output) => tone.said.push((await client.request("music.testTone", { output })).message ?? ""));
  void Promise.allSettled(asked).then(() => (tone.over = true));
  const pages = listenBy === "app" ? (["viewers", "me"] as const) : (["viewers"] as const);
  await new Promise<void>((resolve) => {
    const look = (): void => {
      if (tone.over || pages.every((ears) => soundsIn(world, ears))) return resolve();
      world.time.schedule(look, 100);
    };
    look();
  });
});
alsoTold(async (world) => {
  if (!pressed.has(world)) return [];
  // It says how it went once it has been heard.
  await over(world);
  return pressed.get(world)!.said;
});
When("the tone has finished", over);

/** What a streamer has done in OBS that keeps the music from viewers. */
const PROBLEMS: Record<string, (world: World, onAir: string) => Promise<void>> = {
  "OBS is closed": (world) => world.obs.closes(),
  "it is not in OBS at all": (world) => world.obs.does((obs) => obs.scenes.forEach(({ name }) => obs.removeSceneItem(name, MUSIC))),
  "OBS has not loaded it": (world) => world.music.isNotLoaded(),
  "it is in every scene except the one on air": (world, onAir) => world.obs.does((obs) => obs.removeSceneItem(onAir, MUSIC)),
  "it is hidden in the scene on air": (world, onAir) => world.obs.does((obs) => obs.setItemShown(onAir, MUSIC, false)),
  "it is muted in the OBS mixer": (world) => world.obs.does((obs) => obs.setMuted(MUSIC, true)),
  "its slider is right down in OBS": (world) => world.obs.does((obs) => obs.setVolume(MUSIC, -100)),
};
Given("the music can't be heard on stream, as {string}", async (world: World, problem: string) => {
  const make = PROBLEMS[problem];
  if (!make) throw new Error(`No code says how it comes that "${problem}". There are: ${Object.keys(PROBLEMS).join(" · ")}`);
  const { it } = world.obs;
  await make(world, it.scenes.find(({ uuid }) => uuid === it.programSceneUuid)!.name);
  // ShowSteward looks into what changed in OBS a moment later.
  await world.moment();
});
