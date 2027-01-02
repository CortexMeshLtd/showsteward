/** What viewers hear in turn, and what waits: sounds from chat and from rewards, and messages read aloud. */
import { expect } from "vitest";
import { soundMarkLook } from "../../../../apps/desktop/src/renderer/chat/sound-marks-format.js";
import { waitingList } from "../../../../apps/desktop/src/renderer/status/sound-queue-format.js";
import { READ_ALOUD_SKIP_ACTION, type SoundMark } from "../../../../packages/protocol/src/index.js";
import type { Person } from "../../run/people.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { alsoSeen } from "../../run/seeing.js";
import { at, Then, type Under, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { lane } from "../shared/alerts.js";

/** Longer than the gap after an alert, which each of them waits for too. */
const ITS_TURN = 5_000;
/** The longest reading there is. */
const LONGEST = 120_000;

/** A sound, a reading or an alert's own sound: all but the music. */
When("what viewers hear finishes", async (world: World) => {
  await world.time.sees(() => expect(world.overlay.sounds()).not.toEqual([]), 100, ITS_TURN);
  await world.time.sees(() => expect(world.overlay.sounds()).toEqual([]), 100, LONGEST);
});
/** Exactly these, and none before the one before it was over. */
Then("viewers hear these, one after another:", async (world: World, { rows }: Under) => {
  const all = rows.map(({ what }) => what);
  const heard = (): string[] => world.overlay.inTurnSince().map(({ name }) => name);
  await world.time.sees(() => expect(heard().length).toBeGreaterThanOrEqual(all.length), 100, LONGEST);
  await world.time.sees(() => expect(world.overlay.sounds()).toEqual([]), 100, LONGEST);
  await world.time.advance(ITS_TURN);
  expect(heard()).toEqual(all);
  const began = world.overlay.inTurnSince();
  for (const [i, { name, from }] of began.entries()) {
    const before = began[i - 1];
    if (before && from < before.from + before.lasts) throw new Error(`"${name}" began before "${before.name}" was over`);
  }
});

aStep(/^Skip what is being read aloud$/, () => actionStep(READ_ALOUD_SKIP_ACTION, {}));
/** A video in the Sounds widget is known by its name in Your files. */
alsoSeen(async (world) => {
  const films = world.overlay.shows().flatMap(({ video }) => (video ? [video] : []));
  if (films.length === 0) return [];
  const { assets } = await (await world.client()).request("assets.list", {});
  return films.map((id) => assets.find((one) => one.id === id)?.name ?? id).map((name) => ({ names: [name], words: name, lines: [] }));
});

// ------------------------------------------------------------ what waits

/** Whoever typed what is read. */
const whoSaid = (world: World, words: string): string => {
  const { who } = world.onTwitch.spoken.findLast(({ text }) => text.endsWith(words)) ?? {};
  if (!who) throw new Error(`Nobody has said "${words}"`);
  return who.name;
};
/** The dashboard has a sound's own line in the list. Of readings it says only how many wait: they are the last that a voice was given to say. */
async function waiting(world: World): Promise<{ who: string; what: string }[]> {
  await world.time.settle();
  const sounds = waitingList(await lane(world)).rows.filter(({ place, bold }) => place !== null && bold);
  const { waiting: count } = await (await world.client()).request("readAloud.get", {});
  const readings = count === 0 ? [] : world.voices.said.slice(-count);
  return [
    ...sounds.map(({ name, who }) => ({ who: who?.replace(/^· /, "").replace(/, a reward$/, "") ?? "", what: name })),
    ...readings.map(({ text }) => ({ who: whoSaid(world, text), what: text })),
  ];
}
at("core").Then("these are waiting, in turn:", async (world: World, { rows }: Under) => expect(await waiting(world)).toEqual(rows));
Then("nothing is waiting", async (world: World) => {
  expect(await waiting(world)).toEqual([]);
  expect((await lane(world)).queued.map(({ label }) => label)).toEqual([]);
});
at("core").When("I take out {string}", async (world: World, name: string) => {
  const { queued } = await lane(world);
  const it = queued.find(({ ruleName, label }) => ruleName === name || label === name);
  if (!it) throw new Error(`"${name}" isn't waiting. What is: ${queued.map(({ label }) => label).join(", ") || "nothing"}`);
  await world.does((client) => client.request("queues.skip", { lane: "alerts", jobId: it.jobId }));
});
/** "Skip" beside what plays now. */
When("I skip what is playing", async (world: World) => {
  // It has begun: what I do next is about it.
  await world.time.sees(async () => expect((await lane(world)).running).not.toEqual([]), 100, ITS_TURN);
  await world.time.advance(500);
  await world.does((client) => client.request("queues.skip", { lane: "alerts" }));
});
/** Beside it in the list of what has played. */
When("I replay {who}'s sound alert", async (world: World, who: Person) => {
  const { recent } = await lane(world);
  const it = recent.find(({ ruleId, label }) => ruleId.startsWith("sound-") && label.includes(who.name));
  if (!it) throw new Error(`${who.name} has played no sound. What has: ${recent.map(({ label }) => label).join(", ") || "none"}`);
  await world.does((client) => client.request("queues.replay", { jobId: it.jobId }));
});

// ------------------------------------------------------------ what my chat says became of each

const marks = async (world: World): Promise<SoundMark[]> => {
  await world.time.settle();
  const client = await world.client();
  let off: () => void = () => undefined;
  const now = await world.time.during(
    new Promise<SoundMark[]>((resolve) => {
      off = client.subscribe("sounds.marks", ({ marks: all }) => resolve(all));
    }),
  );
  off();
  return now;
};
at("core").Then("{who}'s message is marked {string}", async (world: World, who: Person, words: string) => {
  const { id, text } = world.onTwitch.lastLineOf(who);
  const mark = (await marks(world)).find(({ messageId }) => messageId === id);
  expect({ says: text, marked: mark ? soundMarkLook(mark).text : "nothing" }).toEqual({ says: text, marked: words });
});
