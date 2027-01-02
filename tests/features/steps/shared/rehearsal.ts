/** A rehearsal, and the panic button: what of them stands in every part's stories. */
import { expect } from "vitest";
import { BUSY_LABELS, GOES_WRONG, MAKE_NOW } from "../../../../apps/desktop/src/renderer/rehearsal/rehearsal-format.js";
import { PRETEND_LINES, PRETEND_PEOPLE, type PretendPerson } from "../../../../packages/core/src/rehearsal/audience.js";
import { panicIsSetOff, type ChatPanelEntry, type RehearsalMake } from "../../../../packages/protocol/src/index.js";
import { at, beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import { setting } from "../../run/by-name.js";
import type { World } from "../../run/world.js";
import { hasStarted } from "./my-show.js";

/** Whatever comes by chance is the same in each run of a story: what the pretend audience does, and when. */
export function sameChance(world: World): void {
  const { random } = Math;
  let now = 20261217;
  // Mulberry32, which is in the public domain.
  Math.random = () => {
    now = (now + 0x6d2b79f5) | 0;
    let t = Math.imul(now ^ (now >>> 15), 1 | now);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  world.after(() => (Math.random = random));
}
/** Of the show that is picked, or without one; with the audience as busy as it is unless I say otherwise. */
export const startRehearsal = async (world: World): Promise<void> => {
  sameChance(world);
  await world.does(async (client) => {
    const { picked } = await client.request("shows.get", {});
    return client.request("rehearsal.start", { show: picked, busy: "normal" });
  });
  await hasStarted(world);
};
const isOn = async (world: World): Promise<boolean> => (await (await world.client()).request("rehearsal.get", {})).on;
Given("I started a rehearsal", async (world: World) => {
  await startRehearsal(world);
  if (!(await isOn(world))) throw new Error(`The rehearsal didn't start: ${world.answered.join(" ")}`);
});
When("I start a rehearsal", startRehearsal);
/** With "Follow" on its bar, and nobody else of the pretend audience meanwhile. */
When("{int} pretend viewer(s) follow(s) me", async (world: World, count: number) => {
  expect(await isOn(world)).toBe(true);
  await world.does((client) => client.request("rehearsal.busy", { busy: "stop" }));
  for (let i = 0; i < count; i++) await world.does((client) => client.request("rehearsal.make", { what: "follow" }));
});
When("I end the rehearsal", async (world: World) => {
  expect(await isOn(world)).toBe(true);
  await world.does((client) => client.request("rehearsal.end", {}));
});
for (const Is of [Given, Then])
  Is("no rehearsal is running", async (world: World) => {
    await world.time.settle();
    expect(await isOn(world)).toBe(false);
  });
Then("a rehearsal is running", async (world: World) => {
  await world.time.settle();
  expect(await isOn(world)).toBe(true);
});

const BUSY = new Map(Object.entries(BUSY_LABELS).map(([busy, label]) => [label, busy as keyof typeof BUSY_LABELS]));
const MAKES = new Map<string, RehearsalMake>([...MAKE_NOW, ...GOES_WRONG].map(({ what, label }) => [label, what]));
/** When I last pressed one of them. */
export const lastPressed = new WeakMap<World, number>();
at("core").When("I press {string} in the Rehearsal bar", async (world: World, name: string) => {
  lastPressed.set(world, (await world.client(), world.time.now()));
  const [busy, what] = [BUSY.get(name), MAKES.get(name)];
  if (!busy && !what) throw new Error(`The Rehearsal bar has no "${name}". It has: ${[...BUSY.keys(), ...MAKES.keys()].join(" · ")}`);
  await world.does((client) => (busy ? client.request("rehearsal.busy", { busy }) : client.request("rehearsal.make", { what: what! })));
});

// ------------------------------------------------------------ its audience

const makes = (what: RehearsalMake) => (world: World) => world.does((client) => client.request("rehearsal.make", { what }));
When("a pretend viewer follows me", makes("follow"));

/** What the pretend audience has said, newest last. */
export const theirLines = async (world: World): Promise<ChatPanelEntry[]> => {
  const client = await world.client();
  await world.time.settle();
  const { entries } = await client.request("chat.getLog", {});
  return entries.filter(({ rehearsal, user, event }) => rehearsal === true && !event && PRETEND_PEOPLE.some(({ id }) => id === user?.id));
};
const chats = async (world: World): Promise<void> => {
  const before = (await theirLines(world)).length;
  await world.time.sees(async () => expect((await theirLines(world)).length).toBeGreaterThan(before), 1_000, 120_000);
};
When("(the )pretend viewers chat", chats);
Then("(the )pretend viewers chat", chats);

/**
 * The audience says what it likes. So this is all it can think of until it has said it, by one of those who may: a busy one
 * says something within 9 seconds, and does nothing else for the first 10. There is no moderator among them.
 */
async function theySay(world: World, text: string, who: "a viewer" | "a subscriber"): Promise<void> {
  const client = await world.client();
  const { on, busy } = await client.request("rehearsal.get", {});
  if (!on) throw new Error("No rehearsal is running, so there is no pretend audience");
  const [lines, people] = [PRETEND_LINES as string[], PRETEND_PEOPLE as PretendPerson[]];
  const [allLines, everybody] = [[...lines], [...people]];
  const { random } = Math;
  lines.splice(0, lines.length, text);
  people.splice(0, people.length, ...everybody.filter(({ sub }) => sub === (who === "a subscriber")));
  // Below this it uses a command of mine instead.
  Math.random = () => Math.max(0.15, random());
  try {
    const before = (await theirLines(world)).length;
    // Told twice, so that the audience that is busy already begins again as well.
    await world.does(async (client) => {
      await client.request("rehearsal.busy", { busy: "stop" });
      return client.request("rehearsal.busy", { busy: "busy" });
    });
    await world.time.sees(async () => expect((await theirLines(world)).length).toBe(before + 1), 100, 9_500);
    await client.request("rehearsal.busy", { busy });
  } finally {
    lines.splice(0, lines.length, ...allLines);
    people.splice(0, people.length, ...everybody);
    Math.random = random;
  }
  await world.time.settle();
}
When("a pretend viewer says {string} in chat", (world: World, text: string) => theySay(world, text, "a viewer"));
When("a pretend subscriber says {string} in chat", (world: World, text: string) => theySay(world, text, "a subscriber"));

// ------------------------------------------------------------ what it didn't send

const notSent = async (world: World): Promise<string[]> => {
  await world.time.settle();
  return (await (await world.client()).request("rehearsal.get", {})).notSent.map(({ what }) => what);
};
/** "Post to Discord" is listed as 'post to Discord: "Welcome!"'. */
const isListed = (all: string[], what: string): void => {
  if (!all.some((one) => one.toLowerCase().startsWith(what.toLowerCase()))) throw new Error(`The rehearsal lists: ${all.join(" · ") || "nothing"}`);
};
Then("the rehearsal lists {string} as not sent", async (world: World, what: string) => isListed(await notSent(world), what));
Then("the rehearsal lists what it didn't send:", async (world: World, { rows }: Under) => {
  const all = await notSent(world);
  for (const { what = "" } of rows) isListed(all, what);
  expect(all).toHaveLength(rows.length);
});

// ------------------------------------------------------------ panic

const panicIsOn = async (world: World): Promise<boolean> => panicIsSetOff(await (await world.client()).request("panic.get", {}));
/** With each of its steps done, or given up on. */
const setOff = async (world: World): Promise<void> => {
  await world.does((client) => client.request("panic.press", { from: "dashboard" }));
  await world.time.sees(async () => expect((await (await world.client()).request("panic.get", {})).phase).toBe("on"), 100, 60_000);
};
When("I set off panic", setOff);
When("I undo panic", async (world: World) => {
  expect(await panicIsOn(world)).toBe(true);
  await world.does((client) => client.request("panic.undo", { from: "dashboard" }));
  await world.time.sees(async () => expect((await (await world.client()).request("panic.get", {})).phase).toBe("undone"), 100, 60_000);
});
const HELD = { hold: "Hold them, and ask after Undo", drop: "Let them go" };
setting("Alerts that arrive while panic is on", {
  get: async (world) => HELD[(await (await world.client()).request("panic.get", {})).settings.dropHeld ? "drop" : "hold"],
  set: async (world, to) => {
    if (!Object.values(HELD).includes(to)) throw new Error(`They can be "${Object.values(HELD).join('" or "')}"`);
    const client = await world.client();
    return client.request("panic.saveSettings", { settings: { ...(await client.request("panic.get", {})).settings, dropHeld: to === HELD.drop } });
  },
});
Given("panic is {switch}", async (world: World, on: boolean) => {
  if (on) await setOff(world);
  expect(await panicIsOn(world)).toBe(on);
});
Then("panic is {switch}", async (world: World, on: boolean) => {
  await world.time.settle();
  expect(await panicIsOn(world)).toBe(on);
});
Given("my panic button switches to the scene {string}", async (world: World, scene: string) => {
  const { obs } = world;
  if (!obs.spokenOf) await obs.opens();
  await obs.does((it) => it.scenes.some(({ name }) => name === scene) || it.addScene(scene));
  const client = await world.client();
  const { settings } = await client.request("panic.get", {});
  const steps = settings.steps.map((step) => (step.kind === "scene" ? { ...step, on: true, scene } : step));
  await client.request("panic.saveSettings", { settings: { ...settings, steps } });
});

/** What a panic changes, as it is: on the overlay, in OBS, in my chat, and what viewers hear. */
const asItIs = async (world: World) => {
  const client = await world.client();
  await world.time.settle();
  const { obs } = world;
  return {
    alerts: (({ paused, held }) => ({ paused, held }))((await client.request("queues.getState", {})).lanes.find(({ id }) => id === "alerts")!),
    showing: world.overlay
      .shows()
      .map(({ names }) => names[0])
      .sort(),
    scene: obs.it.programSceneUuid,
    muted: obs.it.inputs.filter(({ muted }) => muted).map(({ name }) => name),
    shield: world.onTwitch.mode("Shield mode"),
    loud: world.music.viewersHear().loud,
  };
};
const beforePanic = new WeakMap<World, Awaited<ReturnType<typeof asItIs>>>();
beforeWhen(/^everything panic changed is put back$/, async (world) => {
  if (!beforePanic.has(world) && !(await panicIsOn(world))) beforePanic.set(world, await asItIs(world));
});
Then("everything panic changed is put back", async (world: World) => {
  // Undone on a key or by a rule, it takes a moment.
  await world.time.sees(async () => expect((await (await world.client()).request("panic.get", {})).phase).toBe("undone"), 100, 5_000);
  const { steps } = await (await world.client()).request("panic.get", {});
  expect(
    steps.filter(({ status }) => status === "done"),
    "what panic changed",
  ).not.toEqual([]);
  expect(
    steps.filter(({ status, undo }) => status === "done" && undo !== "done").map(({ title }) => title),
    "what wasn't put back",
  ).toEqual([]);
  expect(await asItIs(world)).toEqual(beforePanic.get(world));
});
