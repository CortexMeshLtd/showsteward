/** The bars above my chat: shield mode, a shared chat, the pinned message and the one on stream. */
import { expect } from "vitest";
import { channelNames } from "../../../../apps/desktop/src/renderer/chat/chat-format.js";
import { timeOfDay } from "../../../../apps/desktop/src/renderer/clock.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import type { Person } from "../../run/people.js";
import { at, When, type Under } from "../../run/steps.js";
import { shownAt } from "../../run/shown-at.js";
import type { World } from "../../run/world.js";

const { Then } = at("core");

type Bar = Record<string, string> | null;
const BARS: Record<string, (world: World) => Promise<Bar>> = {
  "Shield mode": async (world) => {
    const { active, by, byYou, at: when } = await (await world.client()).request("shield.get", {});
    return active ? { "Turned on by": byYou ? "me" : (by ?? "nobody it knows"), At: when === null ? "" : timeOfDay(when) } : null;
  },
  "Shared chat": async (world) => {
    const { active, channels, showOthers } = await (await world.client()).request("chat.getShared", {});
    return active ? { With: channelNames(channels), "Show other channels": showOthers ? "on" : "off" } : null;
  },
  "Pinned message": async (world) => {
    const { pinned } = await (await world.client()).request("chat.getPinned", {});
    if (!pinned) return null;
    return { Says: pinned.entry.text, "Pinned by": pinned.by === "you" ? "me" : `my rule ${pinned.rule}`, At: timeOfDay(pinned.pinnedAt) };
  },
  "On stream": async (world) => {
    const { current } = await (await world.client()).request("chatHighlight.get", {});
    if (!current) return null;
    return { From: current.entry.user?.displayName ?? "", Says: current.entry.text, Where: shownAt.get(world) ?? "", Test: current.test ? "yes" : "no" };
  },
};
const bar = async (world: World, name: string): Promise<Bar> => {
  const reads = BARS[name];
  if (!reads) throw new Error(`There is no "${name}" above my chat. There are: ${Object.keys(BARS).join(" · ")}`);
  await world.client();
  await world.time.settle();
  return reads(world);
};
Then("above my chat, {string} has:", async (world: World, name: string, { rows }: Under) => {
  const now = (await bar(world, name)) ?? { "": "it isn't there" };
  expect(rows.map(({ what = "" }) => ({ what, is: now[what] ?? `nothing. It has: ${JSON.stringify(now)}` }))).toEqual(rows);
});
Then("above my chat, {string} {is} showing", async (world: World, name: string, is: boolean) =>
  expect({ bar: name, showing: (await bar(world, name)) !== null }).toEqual({ bar: name, showing: is }),
);
const Page = at("screen");
const SEEN_AS: Record<string, string> = { "Shield mode": ".chat-shieldbar", "Pinned message": ".chat-pinbar", "On stream": ".chat-onstream-wrap" };
Page.Then("above my chat, {string} {is} showing", async (world: World, name: string, is: boolean) => {
  const looks = SEEN_AS[name];
  if (!looks) throw new Error(`Say what "${name}" is on the page, in steps/chat/bars.ts`);
  const there = await world.windows.front().page.locator(looks).filter({ visible: true }).count();
  expect({ bar: name, showing: there > 0 }).toEqual({ bar: name, showing: is });
});

/** With a rule that does it to whatever is said next. */
When("my rule {string} pins {who}'s message", async (world: World, name: string, who: Person) => {
  const rows = [
    { what: "Starts when", is: "Someone chats" },
    { what: "Step", is: "Pin a chat message: the message that started the rule" },
  ];
  await world.rules.have(name, await world.rules.read(rows));
  await world.says(who, "it is my birthday");
});

setting("Shield mode", {
  get: async (world) => ((await (await world.client()).request("shield.get", {})).active ? "on" : "off"),
  set: async (world, to) => (await world.client()).request("shield.set", { on: to === "on" }),
});
aSwitch(
  "Show other channels",
  async (client) => (await client.request("chat.getShared", {})).showOthers,
  (client, show) => client.request("chat.setShowOthers", { show }),
);
button("Unpin", async (world) => (await world.client()).request("chat.unpin", {}));
button("Hide", async (world) => (await world.client()).request("chatHighlight.hide", {}));
