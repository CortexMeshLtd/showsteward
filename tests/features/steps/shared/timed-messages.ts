/** Timed messages of mine, which the Automation page calls timers. */
import { expect } from "vitest";
import { inATimedMessage } from "../../run/commands-world.js";
import { whole } from "../../run/rules-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const isOn = (is: string): boolean => {
  if (is !== "on" && is !== "off") throw new Error(`A switch is on or off, and never "${is}"`);
  return is === "on";
};
for (const heading of ["Message", "message"]) inATimedMessage(heading, (_world, is) => ({ messages: is.split(", ") }));
for (const heading of ["Posts every", "posts every"]) inATimedMessage(heading, (_world, is) => ({ intervalMinutes: Number(is) }));
inATimedMessage("Only after", (_world, is) => ({ minChatLines: Number(is) }));
inATimedMessage("Only while I'm live", (_world, is) => ({ onlyWhenLive: isOn(is) }));
inATimedMessage("Also post when the stream starts, whatever the chat lines", (_world, is) => ({ atStreamStart: isOn(is) }));
/** How long until it posts, when nothing else is waited for: for one that is off, nothing is said. */
inATimedMessage("next", (_world, is) => {
  if (is === "") return {};
  const minutes = /^(\d+) minutes?$/.exec(is)?.[1];
  if (!minutes) throw new Error(`A timed message posts next in so many minutes, and never "${is}"`);
  return { intervalMinutes: Number(minutes), minChatLines: 0, onlyWhenLive: false };
});
inATimedMessage("switched", (_world, is) => ({ enabled: isOn(is) }));

Given("I have the timed message {string}", (world: World, name: string) => world.timers.have(name));
Given("I have the timed message {string}, with:", (world: World, name: string, { rows }: Under) => world.timers.have(name, rows));
/** "posts "Mine"", and what a rule can do as well, which the page of a timed message can't: "posts "Mine", and switches scene". */
const DOES = /^posts "(.*)"(, and switches scene)?$/;
inATimedMessage("does", (_world, is) => {
  const [, words] = DOES.exec(is) ?? [];
  if (words === undefined) throw new Error(`A timed message 'posts "…"' or 'posts "…", and switches scene', and never '${is}'`);
  return { messages: [words] };
});
const SWITCHES = "obs.scene";
Given("I have these timed messages:", async (world: World, { rows }: Under) => {
  const client = await world.client();
  for (const { name = "", ...row } of rows) {
    await world.timers.have(name, [row]);
    if (!DOES.exec(row.does ?? "")?.[2]) continue;
    const { rule } = await client.request("rules.get", { id: (await world.timers.now(name)).id });
    const actions = {
      type: "sequence" as const,
      stopOnError: false,
      steps: [rule.actions, whole({ type: "action", action: SWITCHES, params: { scene: "Be right back" } })],
    };
    await client.request("rules.save", { rule: { ...rule, actions } });
  }
});
/** All of them, and of each only what the table has a column for. */
Then("my timed messages are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const client = await world.client();
  const is = [];
  for (const { id, name, messages, intervalMinutes, enabled } of await world.timers.all()) {
    const { rule } = await client.request("rules.get", { id });
    const switches = JSON.stringify(rule.actions).includes(`"${SWITCHES}"`) ? ", and switches scene" : "";
    is.push({
      name,
      does: `posts ${messages.map((one) => `"${one}"`).join(", ")}${switches}`,
      "posts every": String(intervalMinutes),
      switched: enabled ? "on" : "off",
    });
  }
  // A cell left empty says nothing.
  const said = (one: Record<string, string>, i: number) =>
    Object.fromEntries(Object.entries(one).filter(([what]) => rows[i]?.[what] !== "" && rows[i]?.[what] !== undefined));
  expect(is.map(said)).toEqual(rows.map((row, i) => said(row, i)));
});
Given("I have no timed messages", async (world: World) => {
  const client = await world.client();
  for (const { id } of await world.timers.all()) await client.request("timedMessages.remove", { id });
});
When("I make/made the timed message {string}, with:", (world: World, name: string, { rows }: Under) => world.timers.make(name, rows));
When("I change/changed the timed message {string} to have:", (world: World, name: string, { rows }: Under) => world.timers.change(name, rows));
Then("the timed message {string} has:", (world: World, name: string, { rows }: Under) => world.timers.has(name, rows));
Then("there is no timed message {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await world.timers.named(name)).toBeNull();
});
