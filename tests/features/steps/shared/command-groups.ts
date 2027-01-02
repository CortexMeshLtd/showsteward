/** Commands in groups: a group's who, cooldown and On, and which commands are in it. */
import { rm } from "node:fs/promises";
import { expect } from "vitest";
import { EXPORT_PARTS, type CommandGroupMessage, type ExportPart } from "../../../../packages/protocol/src/index.js";
import type { Row } from "../../run/rules-world.js";
import { beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { secondsOf, WHO } from "./commands.js";

const bare = (name: string): string => name.replace(/^!/, "");
async function all(world: World): Promise<CommandGroupMessage[]> {
  return (await (await world.client()).request("commands.list", {})).groups ?? [];
}
async function group(world: World, name: string): Promise<CommandGroupMessage> {
  const groups = await all(world);
  const found = groups.find((one) => one.name === name);
  if (!found) throw new Error(`I have no command group "${name}". There are: ${groups.map((one) => one.name).join(" · ") || "none"}`);
  return found;
}
/** What the commands in it are, by name. */
const inIt = async (world: World, { id }: CommandGroupMessage): Promise<string[]> =>
  (await world.commands.all()).filter((command) => command.group === id).map(({ name }) => `!${name}`);

/** What a table says of a group. A command it names that isn't there yet is one of mine. */
async function read(world: World, rows: Row[]) {
  const said: { group: Partial<CommandGroupMessage>; commands?: string[] } = { group: {} };
  for (const { what = "", is = "" } of rows) {
    if (what === "Who can use them") said.group.permission = WHO[is as keyof typeof WHO];
    else if (what === "Cooldown") said.group.cooldownSeconds = secondsOf(is);
    else if (what === "On") said.group.enabled = is === "on";
    else if (what === "Commands in it") {
      said.commands = [];
      for (const name of is.split(", ")) {
        if (!(await world.commands.named(name))) await world.commands.have(name);
        said.commands.push((await world.commands.now(name)).id);
      }
    } else throw new Error(`Say what "${what}" is in a command group`);
  }
  return said;
}
export async function haveGroup(world: World, name: string, rows: Row[] = []): Promise<void> {
  const said = await read(world, rows);
  await (await world.client()).request("commands.saveGroup", { group: { name, ...said.group }, ...(said.commands ? { commands: said.commands } : {}) });
}

Given("I have the command group {string}", (world: World, name: string) => haveGroup(world, name));
Given("I have the command group {string}, with:", (world: World, name: string, { rows }: Under) => haveGroup(world, name, rows));
Given("I have {int} command groups", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await haveGroup(world, `Group ${i}`);
});
When("I make the command group {string}", (world: World, name: string) => world.does((client) => client.request("commands.saveGroup", { group: { name } })));
When("I change the command group {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const { id } = await group(world, name);
  const said = await read(world, rows);
  await world.does((client) => client.request("commands.saveGroup", { group: { id, ...said.group }, ...(said.commands ? { commands: said.commands } : {}) }));
});
When("I turn {switch} the command group {string}", async (world: World, enabled: boolean, name: string) => {
  const { id } = await group(world, name);
  await world.does((client) => client.request("commands.setGroupEnabled", { id, enabled }));
});
When("I delete the command group {string}", async (world: World, name: string) => {
  const { id } = await group(world, name);
  await world.does((client) => client.request("commands.removeGroup", { id }));
});
Then("there is no command group {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect((await all(world)).map((one) => one.name)).not.toContain(name);
});
/** All that is in it, whichever number ShowSteward has given it. */
const content = async (world: World, name: string): Promise<unknown> => {
  const { id: _id, ...is } = await group(world, name);
  return { ...is, commands: await inIt(world, await group(world, name)) };
};
const left = new WeakMap<World, Map<string, unknown>>();
beforeWhen(/^the command group "(.*)" is as I left it$/, async (world, name) => {
  const mine = left.get(world) ?? new Map<string, unknown>();
  // Only how it was when it was first there counts: what comes later is an assistant's.
  if (!mine.has(name) && (await all(world)).some((one) => one.name === name)) left.set(world, mine.set(name, await content(world, name)));
});
Then("the command group {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  const was = left.get(world)?.get(name);
  if (!was) throw new Error(`I had no command group "${name}"`);
  expect(await content(world, name)).toEqual(was);
});
Then("the command group {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const it = await group(world, name);
  const { group: said, commands } = await read(world, rows);
  expect(it).toMatchObject(said);
  if (commands)
    expect(await inIt(world, it)).toEqual(
      rows
        .find(({ what }) => what === "Commands in it")!
        .is!.split(", ")
        .map((one) => `!${bare(one)}`),
    );
});
/** Nothing of mine is there but the file. */
export async function onAnotherComputer(world: World, hasNothing: () => Promise<void>, parts: readonly ExportPart[] = EXPORT_PARTS): Promise<void> {
  const folder = await (await world.disk()).folder("My USB stick");
  const { path } = await world.puts((client) => client.request("settings.exportProfile", { path: `${folder}/my set-up`, parts: [...parts], files: true }));
  await world.closeShowSteward();
  await rm(`${await world.dir()}/data`, { recursive: true });
  await world.startShowSteward();
  await hasNothing();
  const { profile } = await world.puts((client) => client.request("settings.importProfile", { path, viewers: true, shared: true }));
  // It comes in as a set-up beside the one that is there.
  await world.puts((client) => client.request("profiles.use", { id: profile!.id, allow: [] }));
}
When("I bring in my set-up file on another computer", (world: World) => onAnotherComputer(world, async () => expect(await all(world)).toEqual([])));
