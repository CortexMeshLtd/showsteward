/** What Activity has of one stream, and how much of it a moderator is shown. */
import { expect } from "vitest";
import { asksTo } from "../../run/assistant-asks.js";
import { PEOPLE, type Person } from "../../run/people.js";
import { Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { isOpen } from "../shared/obs-itself.js";

asksTo(/^Run (!\w+)$/, "run_action", async (world, _rows, name) => ({
  args: { action: "commands.run", target: (await world.commands.now(name)).id },
}));
/** Each, and the words of its line. */
const HAPPENS: Record<string, { does: (world: World) => Promise<unknown>; line: RegExp }> = {
  "Kettle_Kat subscribes": {
    does: (world) => {
      const { id: user_id, login: user_login, name: user_name } = PEOPLE.Kettle_Kat!;
      return world.happens("channel.subscribe", { user_id, user_login, user_name, tier: "1000", is_gift: false });
    },
    line: /^Kettle_Kat subscribed/,
  },
  "ModOtto adds a quote": {
    does: (world) => world.mods.does(PEOPLE.ModOtto!, { type: "quotes.add", text: "I meant to do that", who: "", game: "" }),
    line: /^ModOtto added/,
  },
  "I run !brew on my Loupedeck": { does: (world) => world.decks.loupedeck.press("Run !brew"), line: /^!brew · from the Loupedeck$/ },
  "an AI assistant runs !brew": {
    does: async (world) => {
      await world.assistant.isConnected();
      await world.assistant.asks("Run !brew");
    },
    line: /^!brew · from the AI assistant /,
  },
  "I start recording": {
    does: async (world) => {
      await isOpen(world);
      await world.does((client) => client.request("obs.setRecording", { recording: true }));
    },
    line: /^Recording started · you pressed/,
  },
  "I send myself a test alert": { does: async (world) => (await world.client()).request("alerts.test", { kind: "follow" }), line: /follow/ },
};
interface Line {
  id: string;
  words: string;
}
const lines = async (world: World): Promise<Line[]> => {
  await world.time.settle();
  const { entries } = await (await world.client()).request("activity.get", {});
  return entries.map(({ id, words }) => ({ id, words: words.map(({ text }) => text).join("") }));
};
const since = new WeakMap<World, { had: Set<string>; what: string[] }>();
const news = async (world: World): Promise<Line[]> => (await lines(world)).filter(({ id }) => !since.get(world)!.had.has(id));

When("these happen:", async (world: World, { rows }: Under) => {
  if (rows.some(({ what }) => what?.includes("!brew"))) await world.commands.have("!brew");
  // His coming in is a line of its own, and none of these.
  if (rows.some(({ what }) => what?.startsWith("ModOtto"))) await world.mods.opens(PEOPLE.ModOtto!);
  since.set(world, { had: new Set((await lines(world)).map(({ id }) => id)), what: rows.map(({ what = "" }) => what) });
  for (const { what = "" } of rows) {
    const it = HAPPENS[what];
    if (!it) throw new Error(`Say how "${what}" happens, in steps/modview/activity.ts. There are: ${Object.keys(HAPPENS).join(" · ")}`);
    await it.does(world);
    await world.time.settle();
  }
});
Then("Activity has a line of each", async (world: World) => {
  const now = await news(world);
  const missing = since.get(world)!.what.filter((what) => !now.some(({ words }) => HAPPENS[what]!.line.test(words)));
  expect({ missing, now: missing.length > 0 ? now.map(({ words }) => words) : [] }).toEqual({ missing: [], now: [] });
});
Then("{who} sees only these of them in my mod view:", async (world: World, who: Person, { rows }: Under) => {
  const all = await news(world);
  const { entries } = await world.mods.sees(who, "activity");
  const sees = all.filter(({ id }) => entries.some((one) => one.id === id)).map(({ words }) => words);
  const expected = rows.map(({ what = "" }) => all.find(({ words }) => HAPPENS[what]!.line.test(words))?.words ?? `nothing of "${what}"`);
  expect([...sees].sort()).toEqual([...expected].sort());
});
