/** Adding sounds: from a file, from the starters, by another name, and up to as many as there can be. */
import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import { expect } from "vitest";
import { renamed, typedName } from "../../../../apps/desktop/src/renderer/sounds/sounds-format.js";
import { webm } from "../../../../packages/core/src/assets/fixtures.js";
import type { Sound } from "../../../../packages/protocol/src/index.js";
import { addedFile, haveFile, keptAt, likeThis, myFile } from "../../run/my-files.js";
import { unasked } from "../../run/my-folders.js";
import { beforeWhen, Given, Then, type Under, When } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { onAnotherComputer } from "../shared/command-groups.js";
import { formOf, newSound, saves, SOUND, soundsOf, viewersSound } from "../shared/sounds.js";

// ------------------------------------------------------------ from a file of mine

Given("I have the file {string}", async (world: World, name: string) => void (await haveFile(world, name)));
/** It is in Your files already. */
Given("I added the file {string}", async (world: World, name: string) => void (await addedFile(world, name)));
/** The name has no ending: what it is, the table says. "A video of 51 MB", "A video of 3840 × 2160", "A video with no sound". */
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const { Kind: kind, Length: length, Really: really = "" } = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const what = (kind ?? really).toLowerCase();
  if (what === "a video with no sound") {
    // Nothing more is known of it than what it begins with: a picture that moves.
    await (await world.disk()).write(`D:\\My files\\${name}`, webm({ width: 1_280, height: 720, ms: 4_000 }));
    return;
  }
  const [, size] = / of ([\d.]+ MB)$/i.exec(what) ?? [];
  const [, width, height] = / of (\d+) × (\d+)$/.exec(what) ?? [];
  await haveFile(world, name, {
    // A WebM is kept as it is, where an MP4 would be made into one, and smaller.
    really: what.includes("video") ? "webm" : what.includes("sound") ? "mp3" : "png",
    ...(length ? likeThis([{ what: "Length", is: length }]) : {}),
    ...(size ? likeThis([{ what: "Size", is: size.toUpperCase() }]) : {}),
    ...(width ? { width: Number(width), height: Number(height) } : {}),
  });
});
Then("I have the file {string}", async (world: World, name: string) => void (await myFile(world, name)));
/** "Add a sound" and "Add": it goes into Your files first, and the page says what is wrong with it, or how much of it plays. */
unasked.by = (world) => async (client, path) => {
  const name = path.split(/[\\/]/).pop()!;
  const added = await client.request("assets.import", { path, name });
  if (!added.added) return { ok: false as const, reason: added.reason };
  const facts = await client.request("sounds.fileFacts", { asset: added.asset.id });
  const saved = facts.refused ? { ok: false as const, reason: facts.refused.title } : await saves(client, await newSound(world, facts));
  const about = facts.refused ?? facts.trimmed;
  return about ? { ...saved, message: `${about.title}\n${about.text}` } : saved;
};
/** Another program has deleted it, or its disk is going. */
When("the file {string} can't be found", async (world: World, name: string) => rm(await keptAt(world, (await myFile(world, name)).id)));

// ------------------------------------------------------------ the starters

When("I add the starter sounds:", async (world: World, { rows }: Under) => {
  const names = rows.map(({ sound = "" }) => sound.slice(1));
  await world.does((client) => client.request("sounds.addStarters", { names }));
});

// ------------------------------------------------------------ another name

/** Its page says what is wrong with a name as I type it, and saves nothing. */
async function calls(client: Client, sound: Sound, to: string) {
  const name = typedName(to);
  const { problem } = await client.request("sounds.checkName", { name, id: sound.id });
  if (problem !== null) return { ok: false as const, reason: problem };
  const { addedAt: _at, ...its } = renamed(sound, name);
  return saves(client, its);
}
When("I rename the sound {string} to {string}", async (world: World, name: string, to: string) => {
  const { sound } = await viewersSound(world, name);
  await world.does((client) => calls(client, sound, to));
});
const left = new WeakMap<World, Map<string, Sound>>();
beforeWhen(/^the sound "(.*)" is as I left it$/, async (world, name) => {
  left.set(world, new Map(left.get(world)).set(name, (await viewersSound(world, name)).sound));
});
Then("the sound {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  const was = left.get(world)?.get(name);
  expect(was, `"${name}" as it was`).toBeDefined();
  expect((await viewersSound(world, name)).sound).toEqual(was);
});

// ------------------------------------------------------------ all of them

/** Exactly these, whatever their order. "note": what became of the command it was. */
Then("my sounds are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { sounds, moved } = await (await world.client()).request("sounds.get", {});
  const all: Record<string, string>[] = [];
  for (const { sound } of sounds) {
    const form = await formOf(world, `#${sound.name}`);
    all.push({
      name: `#${sound.name}`,
      wait: `${sound.waitSeconds} s`,
      volume: SOUND["Volume"]!.get(form),
      switched: SOUND["Switched"]!.get(form),
      note: moved?.moved.find(({ name }) => name === sound.name)?.note ?? "",
    });
  }
  const said = Object.keys(rows[0]!);
  const byName = (list: Record<string, string>[]) => [...list].sort((a, b) => a["name"]!.localeCompare(b["name"]!));
  expect(byName(all.map((one) => Object.fromEntries(said.map((heading) => [heading, one[heading] ?? `nothing says "${heading}" of a sound`]))))).toEqual(
    byName(rows),
  );
});
Given("I have no sounds", async (world: World) => expect(await soundsOf(world)).toEqual([]));
/** Those the story has named are among them, and the others are like the first of these. */
Given("I have {int} sounds", async (world: World, count: number) => {
  if ((await soundsOf(world)).length === 0) {
    const { id } = await addedFile(world, "bonk.mp3");
    const sound = await newSound(world, await (await world.client()).request("sounds.fileFacts", { asset: id }));
    await world.puts((client) => saves(client, sound));
  }
  await world.keepInstead("sounds", (data) => {
    const sounds = data["sounds"] as Sound[];
    const more = Array.from({ length: count - sounds.length }, (_, i) => ({ ...sounds[0]!, id: randomUUID().replaceAll("-", ""), name: `another-${i + 1}` }));
    return { ...data, sounds: [...sounds, ...more] };
  });
  expect(await soundsOf(world)).toHaveLength(count);
});
Then("I have {int} sounds", async (world: World, count: number) => expect(await soundsOf(world)).toHaveLength(count));
When("I duplicate the sound {string}", async (world: World, name: string) => {
  const { id } = (await viewersSound(world, name)).sound;
  await world.does((client) => client.request("sounds.duplicate", { id }));
});
When("I put my set-up file into a new copy of ShowSteward", (world: World) => onAnotherComputer(world, async () => expect(await soundsOf(world)).toEqual([])));
