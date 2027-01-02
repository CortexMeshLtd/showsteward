/** Wheels of mine: what is on each, and what spins it. */
import { commandText, whoWords } from "../../../../apps/desktop/src/renderer/wheels/wheels-format.js";
import { COUNTER_ROLES, type Wheel, type WheelEntry } from "../../../../packages/protocol/src/index.js";
import { changed, isOn, listed, onOff, type Field, type Fields } from "../../run/fields.js";
import { Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { msOf } from "./words.js";

/** "No armour", "No sprinting (2 shares)", "One heart (off)". */
const choice = (said: string, at: number): Wheel["choices"][number] => {
  const [, label = said, how = ""] = /^(.*?)(?: \(([^)]*)\))?$/.exec(said) ?? [];
  const shares = /^(\d+) shares?$/.exec(how);
  if (how !== "" && how !== "off" && !shares) return { id: `wc-choice${at + 10}`, label: said, shares: 1, off: false };
  return { id: `wc-choice${at + 10}`, label, shares: Number(shares?.[1] ?? 1), off: how === "off" };
};
const choiceSays = ({ label, shares, off }: Wheel["choices"][number]): string => `${label}${off ? " (off)" : shares > 1 ? ` (${shares} shares)` : ""}`;

const command: Field<Wheel> = {
  get: (wheel) => (wheel.command.on ? commandText(wheel.command) : "off"),
  set(wheel, to) {
    if (to === "off") return { ...wheel, command: { ...wheel.command, on: false } };
    const [, name = "", , who, , wait] = /^!(\w+)( · ([^,]+)(, once in (.+))?)?$/.exec(to) ?? [];
    if (!name) throw new Error(`A wheel's command is "off", "!spin" or "!spin · everyone, once in 5 minutes", and never "${to}"`);
    const role = COUNTER_ROLES.find((one) => whoWords(one) === who);
    if (who && !role) throw new Error(`Nobody is called "${who}" on a wheel's page`);
    return {
      ...wheel,
      command: { on: true, word: name, who: role ?? wheel.command.who, waitSeconds: wait ? msOf(wait) / 1_000 : wheel.command.waitSeconds },
    };
  },
};
/** A wheel's parts, by the words of its page. */
export const WHEEL: Fields<Wheel> = {
  Choices: {
    get: ({ choices }) => choices.map(choiceSays).join(", "),
    // A number: that many of them.
    set: (wheel, to) => ({ ...wheel, choices: (/^\d+$/.test(to) ? Array.from({ length: Number(to) }, (_, i) => `Choice ${i + 1}`) : listed(to)).map(choice) }),
  },
  Shares: {
    get: ({ choices }) => choices.map(({ shares }) => shares).join(", "),
    set: (wheel, to) => ({ ...wheel, choices: wheel.choices.map((one, i) => ({ ...one, shares: Number(listed(to)[i]) })) }),
  },
  Command: command,
  "A command": command,
  "Say it in chat": {
    get: ({ say }) => (say.on ? say.text : "off"),
    set: (wheel, to) => ({ ...wheel, say: { on: to !== "off", text: to === "on" || to === "off" ? wheel.say.text : to } }),
  },
  "Take that choice off until you reset it": { get: ({ takeOff }) => onOff(takeOff), set: (wheel, to) => ({ ...wheel, takeOff: isOn(to) }) },
  Switched: { get: ({ on }) => onOff(on), set: (wheel, to) => ({ ...wheel, on: isOn(to) }) },
};

export async function wheelCalled(world: World, name: string): Promise<WheelEntry> {
  const { wheels } = await (await world.client()).request("wheels.get", {});
  const found = wheels.find(({ wheel }) => wheel.name === name);
  if (!found) throw new Error(`I have no wheel "${name}". There are: ${wheels.map(({ wheel }) => wheel.name).join(" · ") || "none"}`);
  return found;
}
export async function haveWheel(world: World, name: string, rows: Under["rows"] = []): Promise<void> {
  await world.puts((client) => client.request("wheels.create", { name }));
  const { wheel, rev } = await wheelCalled(world, name);
  const usual = changed(WHEEL, wheel, [{ what: "Choices", is: "No armour, No sprinting" }]);
  await world.puts((client) => client.request("wheels.save", { rev, wheel: changed(WHEEL, usual, rows) }));
}
Given("I have the wheel {string}", (world: World, name: string) => haveWheel(world, name));
Given("I have the wheel {string}, with:", (world: World, name: string, { rows }: Under) => haveWheel(world, name, rows));
When("I delete the wheel {string}", async (world: World, name: string) => {
  const { wheels } = await (await world.client()).request("wheels.get", {});
  const at = wheels.findIndex(({ wheel }) => wheel.name === name);
  const { wheel } = await wheelCalled(world, name);
  await world.does((client) => client.request("wheels.remove", { id: wheel.id }));
  world.undo = (client) => client.request("wheels.restore", { wheel, at });
});
