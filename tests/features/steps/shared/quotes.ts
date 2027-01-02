/** My quote book. */
import { expect } from "vitest";
import { quoteDate, type QuotesOrder, type QuotesState, type QuoteView } from "../../../../packages/protocol/src/index.js";
import { list, setting, aSwitch } from "../../run/by-name.js";
import { personCalled } from "../../run/people.js";
import type { Row } from "../../run/rules-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { lengthOf } from "./commands.js";
import { roleId } from "./roles.js";

const ORDERS: Record<string, QuotesOrder> = { "Newest first": "newest", "Oldest first": "oldest", "By number": "number", "Who said it, A to Z": "by" };
/** The page's own: no quote is moved by it. */
const order = new WeakMap<World, string>();
setting("Order", {
  get: (world) => Promise.resolve(order.get(world) ?? "Newest first"),
  set: (world, to) => {
    if (!ORDERS[to]) throw new Error(`The order of quotes is one of these, and never "${to}": ${Object.keys(ORDERS).join(" · ")}`);
    return Promise.resolve(order.set(world, to));
  },
});

/** What a table says a quote has. */
const PARTS: Record<string, { set?: (is: string) => Partial<QuoteView>; get: (quote: QuoteView) => string }> = {
  words: { set: (is) => ({ text: lengthOf(is) }), get: ({ text }) => text },
  "who said it": { set: (by) => ({ by }), get: ({ by }) => by },
  game: { set: (game) => ({ game }), get: ({ game }) => game },
  // At noon: the day it was said is all a quote says.
  date: { set: (is) => ({ at: is === "" ? null : Date.parse(`${is} 12:00`) }), get: ({ at }) => quoteDate(at) },
  "added by": { get: ({ addedBy }) => addedBy },
};
const part = (what: string) => {
  const name = what === "The words" ? "words" : what.toLowerCase();
  const found = Object.hasOwn(PARTS, name) ? PARTS[name] : undefined;
  if (!found) throw new Error(`Say what "${what}" is in a quote. There are: ${Object.keys(PARTS).join(" · ")}`);
  return found;
};

const all = async (world: World): Promise<QuoteView[]> =>
  (await (await world.client()).request("quotes.list", { find: "", order: ORDERS[order.get(world) ?? "Newest first"]!, limit: 20_000 })).quotes;
async function quote(world: World, number: number): Promise<QuoteView> {
  const quotes = await all(world);
  const found = quotes.find(({ id }) => id === number);
  if (!found) throw new Error(`I have no quote ${number}. There are: ${quotes.map(({ id }) => id).join(" · ") || "none"}`);
  return found;
}
/** What the Quotes page asks for: a "no" is what I am told. */
async function asks(answer: Promise<{ ok: boolean; reason?: string | undefined }>): Promise<{ message?: string | undefined }> {
  const { reason } = await answer;
  return reason === undefined ? {} : { message: reason };
}
const must = async (answer: Promise<{ ok: boolean; reason?: string | undefined }>): Promise<void> => {
  const { ok, reason } = await answer;
  if (!ok) throw new Error(`The quote book doesn't take that: ${reason}`);
};

/** My book has these and no others. A number is only ever the next one: what isn't said between them was deleted. */
async function have(world: World, rows: Row[]): Promise<void> {
  const client = await world.client();
  for (const { id } of await all(world)) await must(client.request("quotes.remove", { id }));
  const said = rows.map((row, i) => ({ number: Number(row.number ?? i + 1), row })).sort((a, b) => a.number - b.number);
  const spare: number[] = [];
  let next = 1;
  for (const { number, row } of said) {
    for (; next < number; next++) {
      await must(client.request("quotes.add", { text: "Deleted since.", by: "", game: "", at: null }));
      spare.push(next);
    }
    const { number: _, "added by": addedBy, ...parts } = row;
    const has = {
      text: `Quote ${number}`,
      by: "",
      game: "",
      at: null,
      ...Object.assign({}, ...Object.entries(parts).map(([what, is]) => part(what).set!(is))),
    } as Pick<QuoteView, "text" | "by" | "game" | "at">;
    if (addedBy) {
      // Who added it is whoever did, in chat. The rest was put right on the page.
      await world.onTwitch.says(personCalled(addedBy), "!quote add To be put right.");
      await world.time.sees(async () => expect((await all(world)).map(({ id }) => id)).toContain(number));
      await must(client.request("quotes.edit", { id: number, ...has }));
    } else await must(client.request("quotes.add", has));
    next++;
  }
  for (const id of spare) await must(client.request("quotes.remove", { id }));
  await world.time.settle();
}

Given("I have no quotes", (world: World) => have(world, []));
Given("I have {int} quote(s)", (world: World, count: number) =>
  have(
    world,
    Array.from({ length: count }, () => ({})),
  ),
);
Given("I have these quotes:", (world: World, { rows }: Under) => have(world, rows));
/** In the book of another channel, which I am signed in to only for as long as that takes. */
Given("I have these quotes for {string}:", async (world: World, channel: string, { rows }: Under) => {
  const before = await world.onTwitch.signedInAs();
  if (before !== channel) await world.onTwitch.signIn(channel);
  await have(world, rows);
  if (before !== null && before !== channel) await world.onTwitch.signIn(before);
});
Given("I have the quotes {string}", (world: World, numbers: string) =>
  have(
    world,
    numbers.split(", ").map((number) => ({ number })),
  ),
);
Given("I have the quote {string}", (world: World, words: string) => have(world, [{ words }]));
Given("I have the quote {string}, with:", (world: World, number: string, { rows }: Under) =>
  have(world, [{ number, ...Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is])) }]),
);

When("I add/make the quote {string}", (world: World, text: string) =>
  world.does((client) => asks(client.request("quotes.add", { text, by: "", game: "", at: world.time.now() }))),
);
When("I delete the quote {string}", (world: World, number: string) => world.does((client) => asks(client.request("quotes.remove", { id: Number(number) }))));
When("I close the gaps in the numbers", (world: World) => world.does((client) => asks(client.request("quotes.closeGaps", {}))));
When("I save my quotes as CSV", async (world: World) => {
  const file = (await world.disk()).real("D:\\Downloads\\quotes.csv");
  await (await world.disk()).folder("D:\\Downloads");
  await world.does((client) => client.request("quotes.saveCsv", { path: file }));
});

const Core = at("core");
Then("I have {int} quote(s)", async (world: World, count: number) => {
  await world.time.settle();
  expect(await all(world)).toHaveLength(count);
});
Then("I have the quotes {string}", async (world: World, numbers: string) => {
  await world.time.settle();
  expect((await all(world)).map(({ id }) => String(id)).sort()).toEqual(numbers.split(", ").sort());
});
Core.Then("my quotes are in the order {string}", async (world: World, numbers: string) => {
  await world.time.settle();
  expect((await all(world)).map(({ id }) => id).join(", ")).toBe(numbers);
});
Then("my quotes are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const byNumber = (await all(world)).sort((a, b) => a.id - b.id);
  expect(
    byNumber.map((one) => Object.fromEntries(Object.keys(rows[0] ?? {}).map((what) => [what, what === "number" ? String(one.id) : part(what).get(one)]))),
  ).toEqual(rows);
});
Then("the quote {string} has:", async (world: World, number: string, { rows }: Under) => {
  await world.time.settle();
  const one = await quote(world, Number(number));
  expect(rows.map(({ what = "" }) => ({ what, is: part(what).get(one) }))).toEqual(rows);
});
Then("I can't close the gaps in the numbers, as {string}", async (world: World, why: string) => {
  await world.does((client) => asks(client.request("quotes.closeGaps", {})));
  expect(world.answered).toEqual([why]);
});

// ------------------------------------------------------------ how it answers

const settings = async (world: World): Promise<QuotesState["settings"]> => (await (await world.client()).request("quotes.get", {})).settings;
async function save(world: World, change: Partial<QuotesState["settings"]>): Promise<void> {
  await must((await world.client()).request("quotes.saveSettings", { settings: { ...(await settings(world)), ...change } }));
}
aSwitch(
  "Quote commands on",
  async (client) => (await client.request("quotes.get", {})).settings.on,
  async (client, on) => must(client.request("quotes.saveSettings", { settings: { ...(await client.request("quotes.get", {})).settings, on } })),
);
setting("Wait between quotes", {
  get: async (world) => String((await settings(world)).waitSeconds),
  set: (world, to) => save(world, { waitSeconds: Number(to) }),
});
/** The other names !quote answers to. */
const aliases = async (world: World): Promise<string[]> => (await settings(world)).aliases;
const bare = (word: string): string => word.replace(/^!/, "");
list("Also works as", {
  has: async (world) => (await aliases(world)).map((word) => `!${word}`),
  add: async (world, words) => {
    const client = await world.client();
    return asks(client.request("quotes.saveSettings", { settings: { ...(await settings(world)), aliases: [...(await aliases(world)), bare(words)] } }));
  },
  takeOff: async (world, words) => save(world, { aliases: (await aliases(world)).filter((word) => word !== bare(words)) }),
});
setting("Showing a quote", {
  get: async (world) => (await settings(world)).replies.show,
  set: async (world, show) => save(world, { replies: { ...(await settings(world)).replies, show } }),
});
const LEVELS: Record<string, QuotesState["settings"]["addBy"]> = {
  Everyone: "everyone",
  Followers: "followers",
  Subs: "subscribers",
  VIPs: "vips",
  Mods: "moderators",
};
setting("Who can add quotes", {
  get: async (world) => {
    const { addBy } = await settings(world);
    return Object.keys(LEVELS).find((name) => LEVELS[name] === addBy) ?? addBy;
  },
  set: (world, to) => {
    if (!LEVELS[to]) throw new Error(`Who can add quotes is one of these, and never "${to}": ${Object.keys(LEVELS).join(" · ")}`);
    return save(world, { addBy: LEVELS[to] });
  },
});
setting("Or anyone with", {
  get: async (world) => {
    const { addRoles } = await settings(world);
    const { roles } = await (await world.client()).request("regulars.get", {});
    return roles.flatMap(({ id, name }) => (addRoles.includes(id) ? [name] : [])).join(", ");
  },
  set: async (world, to) => save(world, { addRoles: await Promise.all(to.split(", ").map((name) => roleId(world, name))) }),
});

Then("ShowSteward says one of these in chat:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const said = world.saidInChat();
  expect(said).toHaveLength(1);
  expect(rows.map(({ words }) => words)).toContain(said[0]);
});
Then("ShowSteward says it in one message of {int} characters, ending with {string}", async (world: World, letters: number, end: string) => {
  await world.time.settle();
  const said = world.saidInChat();
  expect(said.map((one) => [...one].length)).toEqual([letters]);
  expect(said[0]!.slice(-end.length)).toBe(end);
});
