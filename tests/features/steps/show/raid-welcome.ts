/** Welcoming the people who raid me: whose raid still has its button, the press, how it goes, and its page in the Studio. */
import { expect } from "vitest";
import { stepWords } from "../../../../apps/desktop/src/renderer/raid-welcome/raid-welcome-format.js";
import type { RaidOffer, RaidTicks, RaidWelcomeSettings, RaidWelcomeState } from "../../../../packages/protocol/src/index.js";
import { aSwitch, buttonWhile, setting } from "../../run/by-name.js";
import { ME, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const HELLO = "POST /helix/chat/messages";

const state = async (world: World): Promise<RaidWelcomeState> => (await world.client()).request("raidWelcome.get", {});
const isPretend = ({ raider }: RaidOffer): boolean => raider.id.startsWith("rehearsal-");
/** The raids whose line in Activity has the button now, the newest first. */
const offered = async (world: World): Promise<RaidOffer[]> => {
  await world.time.settle();
  return (await state(world)).offers.filter(({ welcomed }) => !welcomed);
};

// ------------------------------------------------------------ the button

Then("{who}'s raid can be welcomed", async (world: World, who: Person) => expect((await offered(world)).map(({ raider }) => raider.name)).toContain(who.name));
Then("no raid can be welcomed", async (world: World) => expect((await offered(world)).map(({ raider }) => raider.name)).toEqual([]));
Then("the pretend raid {can} be welcomed", async (world: World, can: boolean) => expect((await offered(world)).some(isPretend)).toBe(can));

// ------------------------------------------------------------ the press

const TICKS: Record<string, keyof RaidTicks> = { "Shout them out": "shoutout", "Say hello in chat": "hello", "Let everyone chat": "chatOpen" };
/** The question on that raid's line, answered with what is ticked in it, less what I untick. */
async function welcome(world: World, whose: (offer: RaidOffer) => boolean, without?: string): Promise<void> {
  await world.time.settle();
  const offer = (await state(world)).offers.find(whose);
  if (!offer) throw new Error("That raid has no button");
  await world.does(async (client) => {
    const asked = await client.request("raidWelcome.prepare", { eventId: offer.eventId });
    if (!asked.ok) return asked;
    const ticks = { ...asked.question.ticks };
    if (without !== undefined) {
      const tick = TICKS[without];
      if (!tick || !ticks[tick]) throw new Error(`"${without}" isn't ticked. There are: ${Object.keys(TICKS).join(" · ")}`);
      ticks[tick] = false;
    }
    return client.request("raidWelcome.welcome", { eventId: offer.eventId, ticks });
  });
}
const of =
  (who: Person) =>
  ({ raider }: RaidOffer): boolean =>
    raider.id === who.id;
When("I welcome/welcomed {who}", (world: World, who: Person) => welcome(world, of(who)));
When("I welcome {who}, without {string}", (world: World, who: Person, without: string) => welcome(world, of(who), without));
When("I welcome the pretend raid", (world: World) => welcome(world, isPretend));
Given("I welcomed {who}, and Twitch hasn't answered yet", (world: World, who: Person) => {
  world.onTwitch.takesNext(HELLO, "doesn't answer");
  return welcome(world, of(who));
});

at("screen").When("I untick all three with the key {string}", async (world: World, key: string) => {
  const page = world.windows.at("dashboard")!;
  for (const tick of ["Shout them out", "Say hello in chat", "Let everyone chat for 10 minutes"]) {
    await page.goWithKeyboard(tick);
    await page.key(key);
  }
});

// ------------------------------------------------------------ what came of it

Then("ShowSteward has said hello to {who} {int} time(s)", async (world: World, { name }: Person, times: number) => {
  await world.time.settle();
  const said = world.onTwitch.said("the beginning");
  expect({ said, times: said.filter((one) => one.startsWith("Welcome raiders!") && one.includes(name)).length }).toEqual({ said, times });
});
Then("ShowSteward has shouted out {who} {int} time(s)", async (world: World, { name }: Person, times: number) => {
  await world.time.settle();
  const out = world.onTwitch.shoutouts.filter(({ byShowSteward }) => byShowSteward).map(({ who }) => who.name);
  expect({ out, times: out.filter((one) => one === name).length }).toEqual({ out, times });
});
/** The panel over Activity while it happens, a line for each thing that is done. */
Core.Then("the welcome says:", async (world: World, { rows }: Under) => {
  // As long as ShowSteward waits for Twitch's answer.
  await world.time.sees(
    async () => {
      const now = world.time.now();
      const lines = ((await state(world)).run?.steps ?? []).map((step) => {
        const { title, detail } = stepWords(step, now);
        return { line: title, why: detail ?? "", button: step.retry ? "Try again" : "" };
      });
      for (const row of rows) {
        const line = lines.find((one) => one.line === row.line);
        expect(line ? Object.fromEntries(Object.keys(row).map((key) => [key, line[key as keyof typeof line]])) : { "it says": lines }).toEqual(row);
      }
    },
    1_000,
    16_000,
  );
});
Core.Then("no welcome is shown", async (world: World) => {
  await world.time.settle();
  expect((await state(world)).run?.steps ?? null).toBeNull();
});
const run = async (world: World) => (await state(world)).run;
buttonWhile(
  "Close",
  async (world) => (await run(world)) !== null,
  async (world) => (await world.client()).request("raidWelcome.dismiss", {}),
);
buttonWhile(
  "Try again",
  async (world) => (await run(world))?.steps.some(({ retry }) => retry) ?? false,
  async (world) => (await world.client()).request("raidWelcome.retry", { kind: (await run(world))!.steps.find(({ retry }) => retry)!.kind }),
);
const waits = async (world: World): Promise<string | undefined> => {
  const { run, shoutouts } = await state(world);
  return run?.steps.some(({ kind, status }) => kind === "shoutout" && status === "waiting") ? run.eventId : shoutouts[0]?.eventId;
};
buttonWhile(
  "Cancel",
  async (world) => (await waits(world)) !== undefined,
  async (world) => (await world.client()).request("raidWelcome.cancelShoutout", { eventId: (await waits(world))! }),
);

// ------------------------------------------------------------ on Twitch

Given("I shouted out {who} on Twitch {time} ago", (world: World, who: Person, ago: number) => world.onTwitch.shoutedOut(who, ago));
Given("{who} was playing {string}", (world: World, who: Person, category: string) => void world.onTwitch.playing.set(who.id, category));
for (const how of ["refuses", "doesn't answer"] as const) When(`Twitch "${how}" the next chat message`, (world: World) => world.onTwitch.takesNext(HELLO, how));
When("Twitch refuses every change to my chat modes", (world: World) => void world.onTwitch.refusesAll.add("PATCH /helix/chat/settings"));
When("I ban {who}", (world: World, who: Person) =>
  world.does((client) => client.request("chat.moderate", { action: "ban", user: { id: who.id, name: who.name } })),
);
When("I turn/turned {switch} {string} in my chat", (world: World, on: boolean, name: string) => world.onTwitch.setMode(name, on ? "on" : "off", ME));
When("I set {string} to {string} in my chat", (world: World, name: string, to: string) => world.onTwitch.setMode(name, to, ME));

// ------------------------------------------------------------ its page

const save = async (world: World, change: Partial<RaidWelcomeSettings>): Promise<unknown> => {
  const { settings } = await state(world);
  return (await world.client()).request("raidWelcome.saveSettings", { settings: { ...settings, ...change } });
};
for (const [words, key] of [
  ["Shout them out", "shoutout"],
  ["Say hello in chat", "hello"],
  ["Let everyone chat", "chatOpen"],
] as const)
  aSwitch(
    words,
    async (client) => (await client.request("raidWelcome.get", {})).settings[key],
    async (client, on) => {
      const { settings } = await client.request("raidWelcome.get", {});
      return client.request("raidWelcome.saveSettings", { settings: { ...settings, [key]: on } });
    },
  );
for (const [words, key] of [
  ["Minutes everyone can chat", "chatMinutes"],
  ["Raids of at least", "minViewers"],
  ["How long the button stays", "offerMinutes"],
] as const)
  setting(words, {
    get: async (world) => String((await state(world)).settings[key]),
    set: (world, to) => save(world, { [key]: Number.parseInt(to, 10) }),
  });
setting("What to say", {
  get: async (world) => (await state(world)).settings.helloText,
  set: (world, helloText) => save(world, { helloText }),
});
