/** Messages read aloud on stream: what is read now, the voices that read it, what is left out, and why viewers may not hear it. */
import { expect } from "vitest";
import { overlayCard, VOICE_SAMPLE } from "../../../../apps/desktop/src/renderer/read-aloud/read-aloud-format.js";
import { onAirLayout } from "../../../../apps/desktop/src/renderer/states/layout-overlay-format.js";
import { mapReadAloudSteps } from "../../../../packages/core/src/read-aloud/index.js";
import type { ReadAloudState, ReadAloudVoice } from "../../../../packages/protocol/src/index.js";
import { button, setting } from "../../run/by-name.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, type Under, When } from "../../run/steps.js";
import { alsoSays } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const Core = at("core");
export const readAloud = async (world: World): Promise<ReadAloudState> => (await world.client()).request("readAloud.get", {});
export async function voiceCalled(world: World, name: string): Promise<ReadAloudVoice> {
  const { voices } = await readAloud(world);
  const found = voices.find((voice) => voice.name === name);
  if (!found) throw new Error(`There is no voice "${name}". There are: ${voices.map((voice) => voice.name).join(" · ") || "none"}`);
  return found;
}

// ------------------------------------------------------------ what is read now

const label = (command: string, who: Person): string => `${command} · ${who.name}`;
/** Long enough that it is still read when the story goes on. */
const SOMETHING = "a message that takes a good while to read out to everybody who is watching my stream tonight";
at("screen").Given("ShowSteward is reading {string} from {who}", async (world: World, command: string, who: Person) => {
  await world.overlay.ready();
  await world.says(who, `${command} ${SOMETHING}`);
  await world.time.sees(async () => expect((await readAloud(world)).reading?.label).toBe(label(command, who)));
});
Core.Then("ShowSteward is reading {string} from {who}", async (world: World, command: string, who: Person) => {
  await world.time.settle();
  expect((await readAloud(world)).reading?.label).toBe(label(command, who));
});
/** The one that a pause cut off waits as well, to be read again. */
When("{int} messages wait to be read", async (world: World, count: number) => {
  const { waiting } = await readAloud(world);
  for (const who of ["Rookwood", "SubSam", "VipVera", "ModMina"].slice(0, count - waiting)) await world.says(personCalled(who), "!tts and me");
  await world.time.sees(async () => expect((await readAloud(world)).waiting).toBe(count), 100, 1_000);
});
const pauses = (paused: boolean) => (world: World) => world.does((client) => client.request("readAloud.pause", { paused }));
When("I pause Read aloud", pauses(true));
When("I let Read aloud go on", pauses(false));
/** The same button is on the page and beside a step. */
const testsInObs = async (world: World) =>
  (await world.client()).request("readAloud.say", { text: VOICE_SAMPLE, voice: null, speed: null, clean: false, where: "obs" });
Core.When("I test Read aloud in OBS", (world: World) => world.does(() => testsInObs(world)));
button("Test in OBS", testsInObs);

// ------------------------------------------------------------ the voices

/** What was on this PC when ShowSteward last looked. */
const looksAgain = (world: World) => world.puts((client) => client.request("readAloud.lookAgain", {}));
Given("the voice {string} is on this PC", async (world: World, name: string) => {
  world.voices.has(name);
  await looksAgain(world);
});
Given("the voice {string} is taken off this PC", async (world: World, name: string) => {
  world.voices.takenOff(name);
  await looksAgain(world);
});
/** ShowSteward is running, and nothing tells it. */
When("the voice {string} is taken off this PC", (world: World, name: string) => Promise.resolve(world.voices.takenOff(name)));
Given("my usual voice is {string}", async (world: World, name: string) => {
  const { id } = await voiceCalled(world, name);
  await world.puts((client) => client.request("readAloud.saveSettings", { settings: { usualVoice: id } }));
});
Then("my usual voice is {string}", async (world: World, name: string) => expect((await readAloud(world)).usualVoice?.name).toBe(name));
setting("Usual voice", {
  get: async (world) => (await readAloud(world)).usualVoice?.name ?? "none",
  set: async (world, name) => (await world.client()).request("readAloud.saveSettings", { settings: { usualVoice: (await voiceCalled(world, name)).id } }),
});
Given("the command {string} reads with the voice {string}", async (world: World, name: string, voice: string) => {
  if (!(await readAloud(world)).voices.some((one) => one.name === voice)) {
    world.voices.has(voice);
    await looksAgain(world);
  }
  if (!(await world.commands.named(name))) await world.commands.have(name, [{ what: "Read aloud", is: "What they typed" }]);
  const { id: its } = await voiceCalled(world, voice);
  const { id } = await world.commands.now(name);
  const client = await world.client();
  const { rules } = await client.request("rules.list", {});
  const { rule } = rules.find((one) => one.rule.id === id)!;
  const actions = mapReadAloudSteps(rule.actions, (params) => ({ ...params, voice: its }));
  await world.puts(() => client.request("rules.save", { rule: { ...rule, actions } }));
});
/** Whatever is said: a story about voices has one reading at a time. */
Then("viewers can hear a sentence read in the voice {string}", async (world: World, name: string) => {
  const { voices } = await readAloud(world);
  const known = (id: string): string => voices.find((one) => one.id === id)?.name ?? id;
  await world.time.sees(
    () => {
      const heard = world.overlay.inTurnSince().flatMap(({ voice }) => (voice === null ? [] : [known(voice)]));
      expect(heard).toEqual([name]);
    },
    100,
    10_000,
  );
});

// ------------------------------------------------------------ why viewers can't hear it

/** What its page would warn of. */
async function warning(world: World): Promise<string> {
  const { overlay, gone, usualVoice } = await readAloud(world);
  const scene = overlay.onAir?.scene ?? "";
  const card = overlayCard(overlay);
  const about = {
    away: "My overlay isn't connected",
    muted: "My overlay is muted",
    "not-in-scene": `There is no overlay in ${scene}`,
    hidden: `My overlay is hidden in ${scene}`,
  };
  const voices = gone.map(({ name, uses }) => `${name} is gone, and ${uses.map((use) => use.name).join(" and ")} used it`);
  return [...(card ? [about[card]] : []), ...voices, ...(usualVoice ? [] : ["There are no voices"])].join(" · ") || "none";
}
Core.Then("Read aloud has the warning {string}", (world: World, words: string) => world.time.sees(async () => expect(await warning(world)).toBe(words)));
Then("Read aloud has no warning", (world: World) => world.time.sees(async () => expect(await warning(world)).toBe("none")));
button("Leave it muted", async (world) => (await world.client()).request("readAloud.dismiss", { card: "muted" }));
button("Not for this scene", async (world) => {
  const { onAir } = (await readAloud(world)).overlay;
  return (await world.client()).request("readAloud.dismiss", { card: "not-in-scene", scene: onAir!.scene });
});
/** It is the source of the layout on air. */
button("Unmute it in OBS", async (world) => {
  const client = await world.client();
  const { layout } = onAirLayout(await client.request("overlayLayouts.get", {}));
  return client.request("overlayLayouts.fix", { layout: layout!.id, scene: null, fix: "unmute" });
});

/** What I let it see on Twitch, as the page that has it says. */
alsoSays(async (world, name) => (name === "Blocked terms" ? [(await world.onTwitch.granted()).includes(name) ? "Granted" : "Not granted"] : undefined));

// ------------------------------------------------------------ what is left out, and how the rest is said

Then("Try it reads these as:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const client = await world.client();
  const read = await Promise.all(
    rows.map(async ({ typed = "" }) => ({ typed, read: (await client.request("readAloud.cleanUp", { text: typed })).said || "Nothing: it would be skipped." })),
  );
  expect(read).toEqual(rows);
});
/** The words that a voice is given, which are written nowhere. */
Then("the voice says these as:", async (world: World, { rows }: Under) => {
  const client = await world.client();
  const said: Under["rows"] = [];
  for (const { typed = "" } of rows) {
    await world.time.during(client.request("readAloud.say", { text: typed, voice: null, speed: null, where: "here" }));
    said.push({ typed, said: world.voices.said.at(-1)?.text ?? "nothing" });
  }
  expect(said).toEqual(rows);
});
When("I block the words:", async (world: World, { rows }: Under) => {
  for (const { word = "" } of rows) await world.does((client) => client.request("blockedWords.add", { text: word }));
});
Given("my blocked terms on Twitch have {string}", (world: World, word: string) => Promise.resolve(void world.onTwitch.blocks(word)));
