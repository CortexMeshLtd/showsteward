/** Sounds of mine: "#bonk", which viewers play from chat, and by any other name a sound file of mine (its files, in alerts.ts). */
import { expect } from "vitest";
import { newSound as asThePageHasIt } from "../../../../apps/desktop/src/renderer/sounds/sounds-format.js";
import type { SoundFileFacts, SoundInput, SoundsResult, SoundView } from "../../../../packages/protocol/src/index.js";
import { changed, isOn, reads, type Field, type Fields } from "../../run/fields.js";
import { addedFile, myFiles } from "../../run/my-files.js";
import { personCalled } from "../../run/people.js";
import { at, Given, Then, type Under, When } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { addsSound, mySound } from "./alerts.js";
import { currency } from "./coins.js";
import { msOf } from "./words.js";

/** And not a file of mine, which has no "#". */
const isViewers = (name: string): boolean => name.startsWith("#");
export const soundsOf = async (world: World): Promise<SoundView[]> => (await (await world.client()).request("sounds.get", {})).sounds;
export async function viewersSound(world: World, name: string): Promise<SoundView> {
  const all = await soundsOf(world);
  const found = all.find(({ sound }) => `#${sound.name}` === name);
  if (!found) throw new Error(`I have no sound "${name}". There are: ${all.map(({ sound }) => `#${sound.name}`).join(" · ") || "none"}`);
  return found;
}

/** A sound as its page has it, and what the page says of it. */
export interface SoundForm {
  sound: SoundInput;
  /** A file of mine that isn't in it yet. */
  file: string | null;
  price: string;
  playedBy: string | null;
  played: number;
  problem: string | null;
}
type Of = Field<SoundForm>;
const part = (get: (sound: SoundInput) => string, set: (to: string, sound: SoundInput) => Partial<SoundInput>): Of => ({
  get: ({ sound }) => get(sound),
  set: (form, to) => ({ ...form, sound: { ...form.sound, ...set(to, form.sound) } }),
});
const says = (on: boolean): string => (on ? "On" : "Off");
const isSaid = (to: string): boolean => isOn(to.toLowerCase());
const seconds = (ms: number): string => `${ms / 1_000} second${ms === 1_000 ? "" : "s"}`;
const wait: Of = part(
  ({ waitSeconds }) => seconds(waitSeconds * 1_000),
  (to) => ({ waitSeconds: msOf(to) / 1_000 }),
);
const played = (times: number): string => `${times} time${times === 1 ? "" : "s"}`;
export const SOUND: Fields<SoundForm> = {
  File: { get: ({ sound }) => sound.fileName, set: (form, file) => ({ ...form, file }) },
  Wait: wait,
  Volume: part(
    ({ volumePercent }) => `${volumePercent}%`,
    (to) => ({ volumePercent: Number.parseInt(to, 10) }),
  ),
  "Plays for": part(
    ({ startMs, endMs }) => seconds(endMs - startMs),
    (to, { startMs }) => ({ endMs: startMs + msOf(to) }),
  ),
  "The part that plays": part(
    ({ startMs, endMs }) => (startMs === 0 ? `Its first ${seconds(endMs)}` : `${seconds(startMs)} to ${seconds(endMs)}`),
    (to) => ({ startMs: 0, endMs: msOf(to.replace("Its first ", "")) }),
  ),
  /** "Free", "50 Coins", or "Its reward": only that plays it. */
  Price: {
    get: ({ price }) => price,
    set(form, price) {
      const { sound } = form;
      if (price !== "Its reward") return { ...form, price };
      return { ...form, sound: { ...sound, chat: false, reward: { ...sound.reward, on: true } } };
    },
  },
  "Played from chat": part(
    ({ chat }) => says(chat),
    (to) => ({ chat: isSaid(to) }),
  ),
  "A channel point reward for it": part(
    ({ reward }) => says(reward.on),
    (to, { reward }) => ({ reward: { ...reward, on: isSaid(to) } }),
  ),
  /** The name its reward has. */
  "Its reward on Twitch": part(
    ({ reward }) => (reward.on ? reward.title : "None"),
    (to, { reward }) => ({ reward: { ...reward, on: to !== "None", title: to === "None" ? reward.title : to } }),
  ),
  Switched: part(
    ({ on }) => says(on),
    (to) => ({ on: isSaid(to) }),
  ),
  Played: {
    get: (form) => played(form.played),
    set: (form, to) => ({ ...form, played: Number.parseInt(to, 10) }),
  },
  "Played by": {
    get: ({ playedBy }) => playedBy ?? "Nobody",
    set: (form, to) => (to === "Nobody" ? { ...form, playedBy: null, played: 0 } : { ...form, playedBy: to, played: 1 }),
  },
  Problem: {
    get: ({ problem }) => problem ?? "none",
    set() {
      throw new Error("What is wrong with a sound is only looked at");
    },
  },
};

/** Every file is longer than the part of it that plays, so that a scenario may choose another part. */
const FILE_MS = 30_000;
const VIDEO_MS = 15_000;
const PLAYS_MS = 2_000;
/** What the page is told of a file of mine: "airhorn.wav", or "goat.mp4, a video". */
export async function factsOf(world: World, said: string): Promise<SoundFileFacts> {
  const [name = "", isVideo] = said.split(", ");
  const { id } = (await myFiles(world)).find((one) => one.name === name) ?? (await addedFile(world, name, { length: isVideo ? VIDEO_MS : FILE_MS }));
  const facts = await (await world.client()).request("sounds.fileFacts", { asset: id });
  if (facts.refused || facts.kind === null) throw new Error(`"${name}" can't be a sound: ${facts.refused?.title}`);
  return facts;
}
async function put(world: World, form: SoundForm): Promise<SoundInput> {
  let { sound } = form;
  if (form.file !== null) {
    const facts = await factsOf(world, form.file);
    sound = { ...sound, asset: facts.asset, fileName: facts.fileName, kind: facts.kind!, fileMs: facts.durationMs ?? 0 };
  }
  const [, amount, of] = /^([\d,]+) (\w+)$/.exec(form.price) ?? [];
  const price = amount && of ? { on: true, amount: Number(amount.replaceAll(",", "")), currency: await currency(world, of) } : { ...sound.price, on: false };
  return { ...sound, price };
}
/** As its page does it: what a reward has is sent to Twitch once the sound is saved. */
export async function saves(client: Client, sound: SoundInput): Promise<SoundsResult> {
  const saved = await client.request("sounds.save", { sound });
  if (!saved.ok || saved.id === null) return saved;
  const now = saved.state.sounds.find((one) => one.sound.id === saved.id)!;
  return now.rewardSent ? saved : client.request("sounds.sendReward", { id: saved.id });
}
/** As "Add a sound" has it before I change anything. */
export async function newSound(world: World, facts: SoundFileFacts, start: Parameters<typeof asThePageHasIt>[3] = {}): Promise<SoundInput> {
  const client = await world.client();
  const [{ settings }, { currencies }] = await Promise.all([client.request("sounds.get", {}), client.request("points.get", {})]);
  return asThePageHasIt(facts, settings, currencies[0]!.id, start);
}
export async function formOf(world: World, name: string): Promise<SoundForm> {
  const { sound: whole, plays, last, problem } = await viewersSound(world, name);
  const { addedAt: _at, ...sound } = whole;
  const { currencies } = await (await world.client()).request("points.get", {});
  const its = currencies.find(({ id }) => id === sound.price.currency)?.name;
  const price = sound.price.on ? `${sound.price.amount} ${its}` : sound.chat ? "Free" : "Its reward";
  return { sound, file: null, price, playedBy: last?.by ?? null, played: plays, problem };
}
/** Somebody has played it, on stream: nothing else counts one. */
async function hasBeenPlayed(world: World, name: string, { playedBy, played }: SoundForm): Promise<void> {
  if (played === 0) return;
  const client = await world.client();
  const { settings } = await client.request("sounds.get", {});
  const { waitSeconds } = (await viewersSound(world, name)).sound;
  await world.overlay.ready();
  await world.puts((core) => core.request("sounds.saveSettings", { settings: { ...settings, liveOnly: false } }));
  for (let i = 1; i <= played; i++) {
    await world.says(personCalled(playedBy ?? "Rookwood"), name);
    await world.time.sees(async () => expect((await viewersSound(world, name)).plays).toBe(i), 100, 5_000);
    await world.time.advance(waitSeconds * 1_000 + 1_000);
  }
  await world.puts((core) => core.request("sounds.saveSettings", { settings }));
}
export async function haveSound(world: World, name: string, rows: Under["rows"] = []): Promise<void> {
  if (!isViewers(name)) return void (await addsSound(world, name));
  await world.core();
  // Its file comes first. What the story doesn't say is as "Add a sound" has it, but that two seconds of it play.
  const its = name.slice(1);
  const file = rows.find(({ what }) => what === "File")?.is ?? `${its}.mp3`;
  const fresh = { ...(await newSound(world, await factsOf(world, file), { name: its })), endMs: PLAYS_MS };
  const form = changed(SOUND, { sound: fresh, file: null, price: "Free", playedBy: null, played: 0, problem: null }, rows);
  const sound = await put(world, form);
  await world.puts((client) => saves(client, sound));
  expect((await viewersSound(world, name)).problem).toBeNull();
  await hasBeenPlayed(world, name, form);
}
/** "plays for" as "Plays for". */
const headed = (heading: string): string => `${heading[0]!.toUpperCase()}${heading.slice(1)}`;
Given("I have the sound {string}", (world: World, name: string) => haveSound(world, name));
Given("I have the sound {string}, with:", (world: World, name: string, { rows }: Under) => haveSound(world, name, rows));
Given("I have these sounds:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...rest } of rows)
    await haveSound(
      world,
      name,
      Object.entries(rest).map(([what, is]) => ({ what: headed(what), is })),
    );
});
const changes = async (world: World, name: string, rows: Under["rows"]): Promise<SoundInput> => put(world, changed(SOUND, await formOf(world, name), rows));
Given("I changed the sound {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const sound = await changes(world, name, rows);
  await world.puts((client) => saves(client, sound));
});
When("I change the sound {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const sound = await changes(world, name, rows);
  await world.does((client) => saves(client, sound));
});
/** Changed at once by a table, or by one sentence of it. */
Given("the sound {string} has a channel point reward", async (world: World, name: string) => {
  const sound = await changes(world, name, [{ what: "A channel point reward for it", is: "On" }]);
  await world.puts((client) => saves(client, sound));
});
When("the sound {string} costs {count} {currency}", async (world: World, name: string, amount: number, of: string) => {
  const sound = await changes(world, name, [{ what: "Price", is: `${amount} ${of}` }]);
  await world.puts((client) => saves(client, sound));
  await world.puts((client) => client.request("points.save", { on: true }));
});
Then("the sound {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  reads(SOUND, await formOf(world, name), rows);
});
Then("I have the sound {string}", async (world: World, name: string) => {
  await world.time.settle();
  if (isViewers(name)) await viewersSound(world, name);
  else expect(await mySound(world, name)).toBeDefined();
});
Then("there is no sound {string}", async (world: World, name: string) => {
  await world.time.settle();
  if (isViewers(name)) expect((await soundsOf(world)).map(({ sound }) => `#${sound.name}`)).not.toContain(name);
  else expect(await mySound(world, name)).toBeUndefined();
});
When("I turn {switch} the sound {string}", async (world: World, on: boolean, name: string) => {
  const { id } = (await viewersSound(world, name)).sound;
  await world.does((client) => client.request("sounds.setOn", { id, on }));
});
Then("the sound {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await world.time.settle();
  expect(says((await viewersSound(world, name)).sound.on)).toBe(says(on));
});
When("I delete the sound {string}", async (world: World, name: string) => {
  if (isViewers(name)) {
    const { id } = (await viewersSound(world, name)).sound;
    return world.does((client) => client.request("sounds.remove", { id }));
  }
  const id = await mySound(world, name);
  if (!id) throw new Error(`I have no sound "${name}"`);
  // Beside why not, its page lists what uses it.
  let uses: string[] = [];
  await world.does(async (client) => {
    uses = (await client.request("assets.usage", { id })).usedBy.map((one) => one.name);
    return client.request("assets.remove", { id });
  });
  world.answered.push(...uses);
});

// ------------------------------------------------------------ what viewers hear of them

at("screen").When("I open the sound {string}", (world: World, name: string) => world.windows.goTo("Sounds", name));

/** Longer than the gap after an alert, which a sound waits for too. */
const ITS_TURN = 5_000;
const playedSince = (world: World): string[] => world.overlay.inTurnSince().map(({ name }) => name);
const inWords = (names: string[]): string => names.join(", ") || "none";
Then("the sound {string} plays", (world: World, name: string) =>
  world.time.sees(
    () => {
      const all = playedSince(world);
      if (!all.includes(name)) throw new Error(`"${name}" hasn't played. What has: ${inWords(all)}`);
    },
    100,
    ITS_TURN,
  ),
);
Then("the sound {string} doesn't play", async (world: World, name: string) => {
  await world.time.advance(1_000);
  const all = playedSince(world);
  if (all.includes(name)) throw new Error(`"${name}" has played. What has: ${inWords(all)}`);
});
/** "Test in OBS". It answers once the sound is over, and the story goes on as soon as viewers hear it. */
When("I test the sound {string}", async (world: World, name: string) => {
  const { id } = (await viewersSound(world, name)).sound;
  let answer: string | null = null;
  void (await world.client()).request("sounds.test", { id }).then(
    ({ message }) => (answer = message),
    (err: unknown) => (answer = String(err)),
  );
  await world.time.sees(() => expect(answer !== null || playedSince(world).includes(name)).toBe(true), 50);
  world.answered = answer === null ? [] : [answer];
});
