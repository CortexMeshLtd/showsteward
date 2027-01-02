/** Sounds my viewers play while my theme has HTML of my own: the small alert of each, and the videos that play inside HTML of mine. */
import { expect } from "vitest";
import { PLACE_WORDS } from "../../../../apps/desktop/src/renderer/sounds/sounds-format.js";
import { SOUND_ALERT_PLACES } from "../../../../packages/protocol/src/index.js";
import { setting } from "../../run/by-name.js";
import { alsoHeard, heardNow } from "../../run/hearing.js";
import type { OnShow, Playing } from "../../run/overlay-page.js";
import type { Person } from "../../run/people.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { justBefore, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { haveSound, soundsOf, viewersSound } from "../shared/sounds.js";

// ------------------------------------------------------------ playing one

const PLAYED = /^(?:\S+ plays|I test) the sound "(#[^"]+)"$/;
/** The story names a sound of mine as it is played: it was there before. They are played while I am not live, too. */
justBefore(PLAYED, async (world) => {
  const names = new Set(world.story.flatMap((text) => PLAYED.exec(text)?.[1] ?? []));
  const has = new Set((await soundsOf(world)).map(({ sound }) => `#${sound.name}`));
  for (const name of names) if (!has.has(name)) await haveSound(world, name);
  const client = await world.client();
  const { settings } = await client.request("sounds.get", {});
  if (settings.liveOnly) await world.puts(() => client.request("sounds.saveSettings", { settings: { ...settings, liveOnly: false } }));
  await world.overlay.ready();
});
When("{who} plays the sound {string}", (world: World, who: Person, name: string) => world.says(who, name));

/** Longer than any sound of a story's. */
const LONGEST = 30_000;
const assetOf = async (world: World, name: string): Promise<string> =>
  name === "the replay" ? decodeURIComponent(world.overlay.replays.at(-1)!.split("/").at(-1)!) : (await viewersSound(world, name)).sound.asset;
When("the sound {string} ends", async (world: World, name: string) => {
  const asset = await assetOf(world, name);
  const plays = (): boolean => world.overlay.sounds().some((one) => one.asset === asset);
  expect(plays(), `"${name}" plays now`).toBe(true);
  await world.time.sees(() => expect(plays(), `"${name}" still plays`).toBe(false), 50, LONGEST);
});

const placeOf = async (world: World) => {
  const client = await world.client();
  return { client, settings: (await client.request("sounds.get", {})).settings };
};
setting("Where it shows", {
  get: async (world) => PLACE_WORDS[(await placeOf(world)).settings.alert.place],
  async set(world, to) {
    const place = SOUND_ALERT_PLACES.find((one) => PLACE_WORDS[one] === to);
    if (!place) throw new Error(`A sound's alert shows at: ${Object.values(PLACE_WORDS).join(" · ")}`);
    const { client, settings } = await placeOf(world);
    return client.request("sounds.saveSettings", { settings: { ...settings, alert: { ...settings.alert, place } } });
  },
});

// ------------------------------------------------------------ its small alert, on stream

const ALERT = "Sound alert";
const theAlert = (world: World): OnShow => {
  const [one] = world.overlay.called(ALERT);
  if (!one) throw new Error(`No sound has its alert on stream. On stream now:\n  ${world.overlay.inWords()}`);
  return one;
};
Then('on stream, "Sound alert" shows at {string}', (world: World, place: string) => {
  const at = SOUND_ALERT_PLACES.find((one) => PLACE_WORDS[one] === place);
  if (!at) throw new Error(`A sound's alert shows at: ${Object.values(PLACE_WORDS).join(" · ")}`);
  expect(theAlert(world).place).toBe(at);
});
Then("viewers see the built-in small alert from its first moment", async (world: World) => {
  await world.time.sees(() => void theAlert(world), 50, 5_000);
  // Longer than ShowSteward takes to find out that nobody sees it.
  for (let i = 0; i < 20; i++) {
    expect(theAlert(world).drawnWith?.look ?? null, `whose card it is after ${i / 10} seconds`).toBeNull();
    await world.time.advance(100);
  }
});
/** Its frame is on its way through its time line: that is what CSS of mine moves by. */
Then('on stream, "Sound alert" moves the way my CSS says', async (world: World) => {
  const { drawnWith, time } = theAlert(world);
  expect(drawnWith?.look, "HTML of mine draws it").not.toBeNull();
  expect(time?.held, "its time stands still").toBe(false);
  await world.time.advance(500);
  expect(theAlert(world).time!.at - time!.at, "how far it has come in half a second").toBe(500);
});

// ------------------------------------------------------------ videos in HTML of mine

const RECORDING = { durationMs: 10_000, videoCodec: "h264" };
const REPLAY = /^Save a replay and play it, with its sound$/;
aStep(REPLAY, () => actionStep("obs.replay", { play: true, sound: true }));
/** What is found out of a recording is said before ShowSteward starts. */
justBefore(/^the theme ".+" is on stream$/, (world) => {
  if (world.story.some((text) => text.includes("OBS's replay buffer is on"))) world.options.replayProbeForTests ??= () => Promise.resolve(RECORDING);
});
alsoHeard((world, who) => {
  const last = world.overlay.replays.at(-1);
  if (who === "I" || !last) return [];
  return world.overlay
    .sounds()
    .flatMap(({ asset, loud, at }) => (last.endsWith(`/${asset}`) ? [{ name: "the replay", loud: Math.round(loud * 100), position: at }] : []));
});
const inIt = (one: OnShow): boolean => /\brotate\(/.test(one.drawnWith?.css ?? "") && /\bborder-radius:/.test(one.drawnWith?.css ?? "");
/** The video stands where my HTML has it, and my CSS is what it stands in. */
for (const name of ["Sounds", "Instant replay"])
  Then(`on stream, "${name}" has "the video, tilted and rounded"`, (world: World) =>
    world.time.sees(
      () => {
        const [one] = world.overlay.called(name);
        if (!one) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
        expect({ look: one.drawnWith?.look != null, tilted: inIt(one), video: Boolean(one.video) }).toEqual({ look: true, tilted: true, video: true });
      },
      100,
      5_000,
    ),
  );
Then("the video {string} plays {int} time(s)", async (world: World, name: string, times: number) => {
  const asset = await assetOf(world, name);
  await world.time.advance(1_000);
  const all: Playing[] = [...world.overlay.sounds(), ...world.overlay.soundsBefore()].filter((one) => one.asset === asset);
  expect(all, `every time "${name}" has begun`).toHaveLength(times);
  expect((await heardNow(world, "viewers")).filter((one) => one.name === name)).toHaveLength(times);
});
