/** Sending my viewers on a raid: who is live, my favourites, the countdown, and the raids I sent. */
import { expect } from "vitest";
import { cardChips } from "../../../../apps/desktop/src/renderer/raids/raid-format.js";
import {
  CONTENT_LABELS,
  MATURE_GAME_LABEL,
  STREAM_LANGUAGES,
  type RaidChannel,
  type RaidList,
  type RaidSent,
  type RaidsState,
} from "../../../../packages/protocol/src/index.js";
import { aList, button } from "../../run/by-name.js";
import { listed } from "../../run/fields.js";
import { ME } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { refusedAs } from "../../run/twitch-world.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const COUNTDOWN_MS = 90_000;
const state = async (world: World): Promise<RaidsState> => (await world.client()).request("raids.get", {});

// ------------------------------------------------------------ who is there

/** What a table says of a channel. One that isn't in it is as for most: somebody live, playing what I play. */
When("these channels are live:", (world: World, { rows }: Under) => {
  const { stats, time, raids } = world;
  for (const row of rows) {
    const { channel: name = "", category = "Minecraft", title = "Live now", tags, viewers = "50", label } = row;
    const one = raids.channel(name);
    const labels = listed(label ?? "").map((words) => {
      const known = CONTENT_LABELS.find((it) => it.label === words);
      if (!known) throw new Error(`Twitch has no label "${words}". There are: ${CONTENT_LABELS.map((it) => it.label).join(" · ")}`);
      return known.id;
    });
    Object.assign(one, { game: category, gameId: stats.categoryId(category), tags: tags ? listed(tags) : null, labels });
    one.stream = { viewers: Number(viewers), title, startedAt: new Date(time.now() - 3_600_000).toISOString() };
    if (row["I follow"] === "yes") raids.it.state.follows.push(one.id);
  }
});
Given("{string} is a channel that isn't live", (world: World, name: string) => void world.raids.channel(name));
const LABELS = [...CONTENT_LABELS, { id: MATURE_GAME_LABEL, label: "Mature-rated game" }];
Given("my stream on Twitch has:", async (world: World, { rows }: Under) => {
  // My tags and labels are kept with the other channels.
  expect(world.raids.it.state.channels.length).toBeGreaterThan(0);
  for (const { what, is = "" } of rows) {
    if (what === "Title") await world.changeChannel({ title: is });
    else if (what === "Content labels") world.raids.labels = LABELS.filter(({ label }) => listed(is).includes(label)).map(({ id }) => id);
    else if (what === "Category") await world.changeChannel({ category: is });
    else if (what === "Language") world.raids.language = STREAM_LANGUAGES.find(({ name }) => name === is)!.code;
    else if (what === "Tags") world.raids.tags = listed(is);
    else throw new Error(`Say what "${what}" of my stream is, in steps/show/raids.ts`);
  }
});

// ------------------------------------------------------------ the lists

const looked = new WeakMap<World, RaidList>();
Core.When("I look for a channel to raid", (world: World) => world.does((client) => client.request("raids.suggestions", {})));
Core.When("I search Twitch for {string}", (world: World, query: string) =>
  world.does(async (client) => {
    const found = await client.request("raids.search", { query });
    looked.set(world, found);
    return found;
  }),
);
const cards = (list: RaidList | undefined): Record<string, string>[] => {
  if (!list?.ok) throw new Error(`Twitch gave none: ${list?.reason ?? "nothing was asked"}`);
  return list.channels.map((one: RaidChannel) => ({ channel: one.name, mark: cardChips(one).find(({ label }) => label === "Exact match")?.label ?? "" }));
};
for (const [words, key] of [
  ["Following", "following"],
  ["Similar streams", "similar"],
  ["Favourites", "favourites"],
] as const)
  aList(words, async (world) => {
    const all = await world.time.during((await world.client()).request("raids.suggestions", {}));
    if (!all.ok) throw new Error(all.reason);
    return cards(all[key]);
  });
aList("Search results", (world) => Promise.resolve(cards(looked.get(world))));
const ended = ({ outcome, viewers }: RaidSent): string =>
  outcome === "sent" ? `${viewers} viewers` : outcome === "cancelled" ? "cancelled" : "no word from Twitch";
aList("Raids you sent", async (world) => (await state(world)).history.map((raid) => ({ channel: raid.to.name, "how it ended": ended(raid) })));

// ------------------------------------------------------------ favourites

const favour = (world: World, name: string): Promise<void> => {
  const { id, login, name: called } = world.raids.channel(name).who;
  return world.does((client) => client.request("raids.favourite", { channel: { id, login, name: called }, on: true }));
};
When("I make {string} a favourite", favour);
Given("I have {int} favourites, none of them live", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await favour(world, `Favourite${i}`);
  expect((await state(world)).favourites).toHaveLength(count);
});

// ------------------------------------------------------------ a raid

const start = (world: World, name: string): Promise<void> => {
  const { login } = world.raids.channel(name).who;
  return world.does((client) => client.request("raids.start", { channel: login }));
};
When("I start a raid on {string}", start);
button("Cancel raid", async (world) => (await world.client()).request("raids.cancel", {}));
Given("the raid on {string} has {time} left", async (world: World, name: string, left: number) => {
  if ((await state(world)).raid?.to.name !== name) await start(world, name);
  const { raid } = await state(world);
  if (raid) await world.time.advance(raid.endsAt - world.time.now() - left);
});
Then("the raid on {string} has {time} left", async (world: World, name: string, left: number) => {
  // To the second, as its countdown is.
  await world.time.sees(async () => {
    const { raid } = await state(world);
    expect(raid && { on: raid.to.name, left: Math.ceil((raid.endsAt - world.time.now()) / 1_000) }).toEqual({ on: name, left: left / 1_000 });
  });
});
Core.Then("no raid is counting down", async (world: World) => {
  await world.time.settle();
  const there = world.raids.it.state.raid;
  expect({ here: (await state(world)).raid, onTwitch: there && world.time.now() - there.createdAt < COUNTDOWN_MS ? there : null }).toEqual({
    here: null,
    onTwitch: null,
  });
});
/** Twitch sends them: at once when somebody pressed its own button, or when the time is up. */
When("my raid on {string} goes with {int} viewers", async (world: World, name: string, viewers: number) => {
  const { who } = world.raids.channel(name);
  world.raids.it.state.raid = null;
  await world.happens("channel.raid", {
    from_broadcaster_user_id: ME.id,
    from_broadcaster_user_login: ME.login,
    from_broadcaster_user_name: ME.name,
    to_broadcaster_user_id: who.id,
    to_broadcaster_user_login: who.login,
    to_broadcaster_user_name: who.name,
    viewers,
  });
});
refusedAs("more than 10 raids were asked for in 10 minutes", 429, "The broadcaster exceeded the number of raid requests that they may make.");
for (const words of ["that channel takes no raids from you", "BlockByBlockBea does not accept raids from your channel."])
  refusedAs(words, 400, "The targeted channel doesn't accept raids from this broadcaster.");
