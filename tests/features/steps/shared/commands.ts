/** Chat commands of mine: made, changed, switched, deleted and tested, and what is in one. Steps and triggers: rule-parts.ts. */
import { expect } from "vitest";
import { commandPriceShortLine, type CommandPrice } from "../../../../packages/protocol/src/index.js";
import { inACommand, type CommandPart } from "../../run/commands-world.js";
import { personCalled } from "../../run/people.js";
import { actionStep } from "../../run/rules-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { soundCalled } from "./alerts.js";
import { reads, roleCalled } from "./rule-parts.js";
import { msOf } from "./words.js";

/** As its page writes it, or as a column of "I have these commands:" does. */
const said = (headings: string[], make: Parameters<typeof inACommand>[1]): void => {
  for (const heading of headings) inACommand(heading, make);
};
/** Names in a row, or so many of them: "11 names". */
const names = (is: string): string[] => {
  const many = Number(/^(\d+) names$/.exec(is)?.[1] ?? 0);
  if (many > 0) return Array.from({ length: many }, (_, i) => `name${i + 1}`);
  return is === "" || is === "none" ? [] : is.split(", ");
};
const isOn = (is: string): boolean => {
  const on = ({ on: true, yes: true, off: false, no: false } as Record<string, boolean>)[is.toLowerCase()];
  if (on === undefined) throw new Error(`A switch is on or off, and never "${is}"`);
  return on;
};
/** "501 characters" are so many of them. */
export const lengthOf = (is: string): string => is.replace(/^(\d+) characters$/, (_, many: string) => "a".repeat(Number(many)));
/** "10", "2 min", "30 seconds" or "None", in seconds. */
export const secondsOf = (is: string): number => {
  if (/^none$/i.test(is)) return 0;
  if (/^\d+$/.test(is)) return Number(is);
  const [count = "", unit = ""] = is.split(" ");
  const seconds = msOf(`${count} ${({ s: "second", min: "minute", h: "hour" } as Record<string, string>)[unit] ?? unit}`) / 1_000;
  if (Number.isNaN(seconds)) throw new Error(`"${is}" is no length of time`);
  return seconds;
};

const replies = (is: string): CommandPart => {
  const reply = lengthOf(is);
  return { form: { reply }, step: actionStep("chat.command-reply", { text: reply }) };
};
said(["Reply in chat", "Reply", "replies"], (_world, is) => replies(is));
said(["Steps"], (_world, is) => {
  if (is !== "none") throw new Error('"Steps" is only ever "none": say each as a "Step"');
  return { form: { steps: [] } };
});
said(["Also works as", "also works as"], (_world, is) => ({ form: { aliases: names(is).map((name) => name.replace(/^!/, "")) } }));
export const WHO = {
  Everyone: "everyone",
  Followers: "followers",
  Subs: "subscribers",
  VIPs: "vips",
  "VIPs and mods": "vips",
  Mods: "moderators",
  "Only me": "broadcaster",
} as const;
said(["Who can use it", "who can use it"], (_world, is) => {
  if (!Object.hasOwn(WHO, is)) throw new Error(`Who can use a command is "${Object.keys(WHO).join('", "')}", and never "${is}"`);
  return { form: { permission: WHO[is as keyof typeof WHO] } };
});
said(["Or anyone with", "or anyone with"], async (world, is) => ({ form: { roles: await Promise.all(names(is).map((name) => roleCalled(world, name))) } }));
said(["Cooldown", "cooldown", "Wait between uses", "wait"], (_world, is) => {
  const [length = "", but] = is.split(", but ");
  if (but !== undefined && but !== "not for moderators") throw new Error(`A cooldown can be "not for moderators", and not "${but}"`);
  return { form: { cooldownSeconds: secondsOf(length), ...(but ? { modsSkipCooldown: true } : {}) } };
});
said(["Cooldown for each viewer"], (_world, is) => ({ form: { userCooldownSeconds: secondsOf(is) } }));
said(["Mods skip the cooldown"], (_world, is) => ({ form: { modsSkipCooldown: isOn(is) } }));
said(["Only while I'm live"], (_world, is) => ({ form: { liveOnly: isOn(is) } }));
said(["On", "switched"], (_world, is) => ({ form: { enabled: isOn(is) } }));
said(["Hotkey", "hotkey"], (_world, is) => ({ hotkey: is === "" ? null : is }));

/** "50", "100 Gems" or "off". Left unsaid, it is in the points I have. */
async function price(world: World, is: string, name: string): Promise<CommandPrice | null> {
  // "100 Coins, and quiet when short": its "Words when short" are empty.
  const [cost = "", quiet] = is.split(", and quiet when short");
  if (is === "off" || is === "") return null;
  const [amount = "", ...of] = cost.split(" ");
  const { currencies } = await (await world.client()).request("points.get", {});
  const currency = of.length === 0 ? currencies[0]! : currencies.find((one) => one.name === of.join(" "));
  if (!currency) throw new Error(`I have no "${of.join(" ")}". There are: ${currencies.map((one) => one.name).join(" · ")}`);
  return { on: true, amount: Number(amount.replaceAll(",", "")), currency: currency.id, short: quiet === undefined ? commandPriceShortLine(name) : "" };
}
said(["Costs points", "costs", "Cost", "Price"], async (world, is, name) => ({ form: { price: await price(world, is, name) } }));

/** An animation in my library by its name. */
export async function animationCalled(world: World, name: string): Promise<string> {
  const { animations } = await (await world.client()).request("animations.list", {});
  const found = animations.find((one) => one.name === name);
  if (found) return found.id;
  throw new Error(`There is no animation "${name}". There are: ${animations.map((one) => one.name).join(" · ")}`);
}
said(["Animation", "Play an animation", "Plays"], async (world, is) => {
  const animation = await animationCalled(world, is);
  return {
    form: { animation },
    step: actionStep("overlay.animation", { animation, lane: "effects", sound: { source: "animation", volume: 1 }, wait: false }),
  };
});
said(["Sound"], async (world, is) => {
  const sound = await soundCalled(world, is);
  return { form: { sound }, step: actionStep("sound.play", { sound, volume: 1 }) };
});
said(["Read aloud"], (_world, is) => ({ form: { readAloud: reads(is) }, step: actionStep("read-aloud", reads(is)) }));
said(["Group"], async (world, is) => {
  if (is === "None") return { form: { group: null } };
  const client = await world.client();
  const { groups = [] } = await client.request("commands.list", {});
  // One that isn't there yet is one of mine.
  const group = groups.find(({ name }) => name === is) ?? (await client.request("commands.saveGroup", { group: { name: is } }));
  return { form: { group: group.id } };
});
said(["Uses"], () => ({ shown: ({ uses = 0 }) => String(uses) }));
said(["Last used"], () => ({ shown: ({ lastUsed }) => lastUsed?.by ?? "" }));

Given("I have the command {string}", (world: World, name: string) => world.commands.have(name));
Given("I have the command {string}, with:", (world: World, name: string, { rows }: Under) => world.commands.have(name, rows));
Given("I have the command {string}, which has been used {int} times", async (world: World, name: string, times: number) => {
  await world.commands.have(name);
  for (let i = 0; i < times; i++) await world.says(personCalled("NewHere"), name);
  expect((await world.commands.now(name)).uses).toBe(times);
});
Given("I have these commands:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...row } of rows) await world.commands.have(name, [row]);
});
/** So many of them, the list of commands among them. */
export const hasCommands = async (world: World, count: number, name: (i: number) => string): Promise<void> => {
  const client = await world.client();
  const have = (await world.commands.all()).length;
  for (let i = have + 1; i <= count; i++) await client.request("commands.save", { command: { name: name(i), reply: "Hi" } });
};
Given("I have {int} commands", (world: World, count: number) => hasCommands(world, count, (i) => `command${i}`));
Then("I have {int} commands", async (world: World, count: number) => {
  await world.time.settle();
  expect(await world.commands.all()).toHaveLength(count);
});
Given("I have no commands", async (world: World) => {
  const client = await world.client();
  for (const { id } of await world.commands.all()) await client.request("commands.remove", { id });
});
Given("the command {string} is {switch}", async (world: World, name: string, on: boolean) => {
  if ((await world.commands.isOn(name)) !== on) await world.commands.turn(name, on);
});
When("I make/made the command {string}", (world: World, name: string) => world.commands.make(name));
When("I make/made the command {string}, with:", (world: World, name: string, { rows }: Under) => world.commands.make(name, rows));
When("I change/changed the command {string} to have:", (world: World, name: string, { rows }: Under) => world.commands.change(name, rows));
When("I turn/turned {switch} the command {string}", (world: World, on: boolean, name: string) => world.commands.turn(name, on));
When("I delete/deleted the command {string}", (world: World, name: string) => world.commands.remove(name));
/** "Run" beside it on the Commands page. */
When("I run the command {string} by hand", async (world: World, name: string) => {
  const { id } = await world.commands.now(name);
  await world.does((client) => client.request("rules.runNow", { id }));
});
When("I test/tested the command {string}", (world: World, name: string) => world.commands.test(name));
When("the command {string} is changed in another window", (world: World, name: string) => world.commands.changedElsewhere(name));

Then("there is no command {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await world.commands.named(name)).toBeNull();
});
Then("the command {string} has:", (world: World, name: string, { rows }: Under) => world.commands.has(name, rows));
Then("the command {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await world.time.settle();
  expect(await world.commands.isOn(name)).toBe(on);
});
Then("the command {string} is as I left it", (world: World, name: string) => world.commands.isAsILeftIt(name));
Then("the command {string} is as the other window left it", (world: World, name: string) => world.commands.isAsTheOtherLeftIt(name));

const Page = at("screen");
Page.Given("I have the command {string} open", async (world: World, name: string) => {
  if (await world.commands.opensBuiltIn(name)) return;
  if (!(await world.commands.named(name))) await world.commands.have(name);
  await world.windows.goTo("Commands", name);
});
