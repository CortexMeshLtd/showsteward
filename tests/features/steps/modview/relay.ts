/** What goes to the relay for the mod view, and what it keeps there (its own code runs here: run/mod-relay.ts). */
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { looksLikeZip, openZipFile } from "../../../../packages/core/src/zip/index.js";
import { EXPORT_PARTS } from "../../../../packages/protocol/src/index.js";
import { MOD_TICK_INFO, MOD_TICKS } from "../../../../packages/protocol/src/modview.js";
import { everybody, ME, type Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** ShowSteward asks it for the channels that I am a mod for as it starts, which says nothing of my own mods. */
Then("the relay knows nothing of my moderators", async (world: World) => {
  // Longer than it takes to claim a channel there, had it been going to.
  await world.time.advance(10_000);
  const relay = await world.mods.relay();
  expect(relay.channels.keeps(ME.login)).toEqual({});
  expect(world.mods.asked.filter((one) => !/^(POST \/v1\/mods\/tickets|GET \/v1\/mods\/channels)$/.test(one))).toEqual([]);
  expect(relay.carried.filter((one) => /mod(mina|otto)/i.test(one))).toEqual([]);
});
When("the relay can be reached again", async (world: World) => {
  await world.donations.comesBack("relay");
  // ShowSteward tries again by itself, a little later each time.
  const client = await world.client();
  await world.time.sees(async () => expect((await client.request("modView.get", {})).relay).toBe("connected"), 1_000, 120_000);
});
/** Everything it has of my channel now. */
const kept = async (world: World): Promise<Record<string, unknown>> => {
  await world.time.settle();
  return (await world.mods.relay()).channels.keeps(ME.login);
};
Then("the relay knows that {who} is {string}", async (world: World, who: Person, level: string) => {
  expect((await kept(world)).chosen).toMatchObject([{ user_id: who.id, level: level.toLowerCase() }]);
});
async function cantRead(world: World, names: string[]): Promise<void> {
  const { mods } = world;
  const [mine, theirs] = [(await mods.relay()).carried, mods.carried];
  const has = await kept(world);
  // It was given something: whom I chose, and once one of them is there, what is sealed, both ways.
  expect(has.chosen, "whom I chose, as the relay has it").not.toEqual([]);
  if (mods.anyPage()) for (const way of [mine, theirs]) expect(way.filter((one) => one.includes('"frame"')).length).toBeGreaterThan(0);
  const all = [...mine, ...theirs, JSON.stringify(has)];
  for (const one of names)
    expect(
      all.filter((said) => said.includes(one)),
      `"${one}" at the relay`,
    ).toEqual([]);
}
Then("the relay can't read {string}", (world: World, words: string) => {
  // Somebody is known by their id and login too.
  const who = everybody().find(({ name }) => name === words);
  return cantRead(world, [words, ...(who ? [who.login, `"${who.id}"`] : [])]);
});
/** By what ShowSteward calls each, and by its words. */
Then("the relay knows nothing of what I have ticked for her", (world: World) =>
  cantRead(world, [...MOD_TICKS, ...MOD_TICKS.map((tick) => MOD_TICK_INFO[tick].label)]),
);
Given("{who} has used my mod view today", async (world: World, who: Person) => {
  await world.does((client) => client.request("modView.setOn", { on: true }));
  await world.does((client) => client.request("modView.setMod", { userId: who.id, on: true }));
  await world.mods.opens(who);
  await world.mods.does(who, { type: "quotes.add", text: "I meant to do that", who: "", game: "" });
  expect(Object.keys(await kept(world))).toEqual(expect.arrayContaining(["link", "chosen", "devices"]));
});
Then("the relay keeps only my channel's name and how much it sent today", async (world: World) => {
  const all = await kept(world);
  expect(Object.keys(all).sort()).toEqual(["channel", "today"]);
  expect(all.channel).toBe(ME.login);
  expect(JSON.stringify(all.today)).not.toMatch(/[a-z]{12,}|200\d/i);
});
When("midnight UTC passes", async (world: World) => {
  const now = new Date(world.time.now());
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  await world.rules.whileTimePasses(midnight - now.getTime() + 2 * 3_600_000);
});
Then("the relay keeps nothing of my channel", async (world: World) => expect(await kept(world)).toEqual({}));

// ------------------------------------------------------------ the files I share

const FILES = ["My things.showsteward", "support.zip"] as const;
When("I make a set-up file and a support bundle", async (world: World) => {
  const disk = await world.disk();
  const folder = await disk.folder("My files");
  const saved = await world.puts((client) =>
    client.request("settings.exportProfile", { path: `${folder}/${FILES[0]}`, parts: [...EXPORT_PARTS], files: true }),
  );
  disk.called.set(FILES[0], saved.path);
  await world.puts((client) => client.request("diagnostics.saveBundle", { path: `${folder}/${FILES[1]}` }));
});
/** Each file in it, by its name; one alone when it isn't a zip. */
async function partsOf(world: World, name: string): Promise<Map<string, string>> {
  const file = await (await world.disk()).find(name);
  const whole = await readFile(file);
  if (!looksLikeZip(whole)) return new Map([[name, whole.toString("utf8")]]);
  const zip = await openZipFile(file, { maxFileBytes: 1e9, maxEntryBytes: () => 1e9 });
  try {
    const all = new Map<string, string>();
    for (const entry of zip.entries.keys()) all.set(entry, (await zip.read(entry)).toString("utf8"));
    return all;
  } finally {
    await zip.close();
  }
}
Then("neither file has anything of the mod view: not {who}, her level or her ticks", async (world: World, who: Person) => {
  for (const name of FILES) {
    const parts = await partsOf(world, name);
    expect([...parts.values()].join("").length).toBeGreaterThan(100);
    for (const [part, text] of parts)
      for (const words of [who.name, who.login, who.id, '"trusted"', "stream.polls", "panicAllowed", "takenAwayAt", "notAModSince"])
        if (text.includes(words))
          throw new Error(`${name} has "${words}" in ${part}: …${text.slice(Math.max(0, text.indexOf(words) - 80), text.indexOf(words) + 80)}…`);
  }
});
