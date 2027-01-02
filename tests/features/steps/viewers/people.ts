/** Who the Viewers page has and what is kept of them, my notes on them, and my own roles. Giving one role is in steps/shared/roles.ts. */
import { expect } from "vitest";
import { viewerRecordsArea, type KeptPerson } from "../../../../packages/core/src/regulars/area.js";
import { agoWords, awayLabel, firstSeenCell, lastHereCell, watchShort } from "../../../../apps/desktop/src/renderer/regulars/regulars-format.js";
import type { RegularPerson, RegularsShow, RoleColour } from "../../../../packages/protocol/src/index.js";
import { aSwitch, setting } from "../../run/by-name.js";
import { listed, type Fields, reads } from "../../run/fields.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { standsFor, wordsIn } from "../shared/a-file.js";
import { haveRole, kept, roleId } from "../shared/roles.js";
import { msOf } from "../shared/words.js";

const Core = at("core");
const who = ({ id, login, name }: Person): { id: string; login: string; name: string } => ({ id, login, name });
const state = async (world: World) => (await world.client()).request("regulars.get", {});

// ------------------------------------------------------------ how they were before the story

/** "38 hours 20 minutes", in minutes. */
const minutesOf = (said: string): number => [...said.matchAll(/\d+ \w+/g)].reduce((sum, [part]) => sum + msOf(part) / 60_000, 0);
/** "today", "today 20:31", "5 weeks ago", "13 months ago", "3 Mar 2026". */
function when(world: World, said: string): number {
  const now = new Date(world.time.now());
  const [, clock] = /^today(?: (\d+:\d+))?$/.exec(said) ?? [];
  if (clock) {
    const [hours = 0, minutes = 0] = clock.split(":").map(Number);
    return new Date(now).setHours(hours, minutes, 0, 0);
  }
  if (said === "today") return now.getTime() - 60_000;
  const [, months] = /^(\d+) months ago$/.exec(said) ?? [];
  if (months) return now.setMonth(now.getMonth() - Number(months));
  const [, ago] = /^(\d+ \w+) ago$/.exec(said) ?? [];
  if (ago) return now.getTime() - msOf(ago);
  const date = Date.parse(said);
  if (Number.isNaN(date)) throw new Error(`"${said}" is no day that a viewer was here`);
  return date;
}
/** What Twitch tells of them after that. */
const SINCE: Record<string, (world: World, person: Person) => Promise<void>> = {
  "timed out for 10 minutes": (world, person) => banned(world, person, 10),
  "banned, and unbanned today": async (world, person) => {
    await banned(world, person, null);
    // Twitch lets them back in, and ShowSteward doesn't ask to be told of it.
  },
};
const user = ({ id, login, name }: Person): Record<string, string> => ({ user_id: id, user_login: login, user_name: name });
const byMe = ({ onTwitch: { me } }: World): Record<string, string> => ({
  moderator_user_id: me.id,
  moderator_user_login: me.login,
  moderator_user_name: me.name,
});
const banned = (world: World, person: Person, minutes: number | null): Promise<void> =>
  world.happens("channel.ban", {
    ...{ ...user(person), ...byMe(world), reason: "", banned_at: new Date(world.time.now()).toISOString() },
    ...{ ends_at: minutes === null ? null : new Date(world.time.now() + minutes * 60_000).toISOString(), is_permanent: minutes === null },
  });

const HEADINGS = [
  ...["name", "your note", "roles", "first seen", "last here", "streams", "streams chatted in", "watch time", "watch time this stream"],
  ...["messages", "messages this stream", "since then"],
  ...["note from ModMina"],
];
async function asKept(world: World, row: Record<string, string>): Promise<KeptPerson> {
  const odd = Object.keys(row).find((heading) => !HEADINGS.includes(heading));
  if (odd !== undefined) throw new Error(`Say what "${odd}" of a viewer is, in steps/viewers/people.ts. There are: ${HEADINGS.join(" · ")}`);
  const lastHere = when(world, row["last here"] || "today");
  const chatStreams = Number(row["streams chatted in"] || (row.messages === "0" ? 0 : row.streams || 1));
  const roles = [];
  for (const name of listed(row.roles ?? "")) roles.push(await haveRole(world, name));
  const [, before, seen] = /^(before dates were kept, )?(.*)$/.exec(row["first seen"] ?? "")!;
  const firstSeen = seen ? when(world, seen) : lastHere;
  return {
    ...{ ...who(personCalled(row.name!)), note: row["your note"] ?? "", roles, before: before !== undefined, banned: false },
    ...{ firstSeen, lastHere, previous: null, firstChat: chatStreams > 0 ? firstSeen : null },
    ...{ streams: Math.max(Number(row.streams || 1), chatStreams), chatStreams, lastStream: null },
    ...{ watchMinutes: minutesOf(row["watch time"] ?? ""), messages: Number(row.messages || chatStreams) },
    ...{ streamMinutes: minutesOf(row["watch time this stream"] ?? ""), streamMessages: Number(row["messages this stream"] || 0) },
    ...(row["note from ModMina"] ? { modNotes: [aNoteFrom(personCalled("ModMina"), row["note from ModMina"], lastHere)] } : {}),
  };
}
const aNoteFrom = ({ id, login, name }: Person, text: string, at: number): NonNullable<KeptPerson["modNotes"]>[number] => ({
  ...{ byUserId: id, byLogin: login, byName: name },
  ...{ text, at },
});
/** So many of them, all alike but for the name. */
export async function wereHere(world: World, count: number, row: Record<string, string>): Promise<void> {
  const one = await asKept(world, { name: "Kettle_Kat", "last here": "2 weeks ago", ...row });
  await keptThem(
    world,
    Array.from({ length: count }, (_, i) => ({ ...one, id: String(600_001 + i), login: `someone_${i + 1}`, name: `someone_${i + 1}` })),
  );
}
/** Put where ShowSteward keeps them: they were here before it was started. */
async function keptThem(world: World, people: KeptPerson[]): Promise<void> {
  const { id: channel } = world.onTwitch.me;
  const stream = await world.isLive();
  await world.keepInstead(
    "viewer-records",
    (kept) => {
      const channels = (kept.channels ?? []) as { channel: string; startedAt: number; people: KeptPerson[] }[];
      const mine = channels.find((one) => one.channel === channel) ?? {
        channel,
        startedAt: Math.min(...people.map(({ firstSeen }) => firstSeen!)),
        people: [],
      };
      const others = mine.people.filter(({ id }) => !people.some((one) => one.id === id));
      return { ...kept, channels: [...channels.filter((one) => one !== mine), { ...mine, people: [...others, ...people] }] };
    },
    viewerRecordsArea.version,
  );
  expect(await world.isLive()).toBe(stream);
}
/** One of them, by the headings of the table below. */
export async function wasHere(world: World, row: Record<string, string>): Promise<void> {
  await world.core();
  await keptThem(world, [await asKept(world, row)]);
}
Given("these people are on the Viewers page:", async (world: World, { rows }: Under) => {
  await world.core();
  const people = [];
  for (const row of rows) people.push(await asKept(world, row));
  await keptThem(world, people);
  for (const { name = "", "since then": since } of rows) if (since) await SINCE[since]!(world, personCalled(name));
});
Given("{int} people are on the Viewers page", async (world: World, count: number) => {
  await world.core();
  await wereHere(world, count, {});
});
Given("{who} is on the Viewers page", async (world: World, person: Person) => {
  await world.core();
  await keptThem(world, [await asKept(world, { name: person.name })]);
});

// ------------------------------------------------------------ who is there

const people = async (world: World, show: RegularsShow = "all"): Promise<RegularPerson[]> => {
  await world.time.settle();
  const { people: found, found: count } = await (await world.client()).request("regulars.list", { find: "", show, role: null, order: "name" });
  if (count > found.length) throw new Error(`The page has ${count} people: too many to look at them all`);
  return found;
};
Then("nobody is on the Viewers page", async (world: World) => expect((await people(world)).map(({ name }) => name)).toEqual([]));
Then("only these people are on the Viewers page:", async (world: World, { rows }: Under) => {
  const has: Record<string, (one: RegularPerson) => string> = { name: ({ name }) => name, "your note": ({ note }) => note };
  const headings = Object.keys(rows[0] ?? {});
  const now = (await people(world)).map((one) => Object.fromEntries(headings.map((heading) => [heading, has[heading]!(one)])));
  const byName = (all: Record<string, string>[]): Record<string, string>[] => [...all].sort((a, b) => a.name!.localeCompare(b.name!));
  expect(byName(now)).toEqual(byName(rows));
});
Core.Then("{who} isn't under {show}", async (world: World, person: Person, show: RegularsShow) =>
  expect((await people(world, show)).map(({ name }) => name)).not.toContain(person.name),
);

/** One of them, as the page's row and their card word it. Whole minutes and hours are said in full here. */
const parts = (world: World, roles: { id: string; name: string }[]): Fields<RegularPerson> => {
  const now = world.time.now();
  const is = (get: (one: RegularPerson) => string) => ({ get, set: (one: RegularPerson) => one });
  return {
    "Your note": is(({ note }) => note),
    Roles: is((one) => roles.flatMap(({ id, name }) => (one.roles.includes(id) ? [name] : [])).join(", ") || "None"),
    "First seen": is((one) => firstSeenCell(one, now)),
    "Last here": is((one) => (one.lastHere === null ? lastHereCell(one, now) : agoWords(one.lastHere, now))),
    Streams: is(({ streams }) => String(streams)),
    Messages: is(({ messages }) => String(messages)),
    "Watch time": is(({ watchMinutes }) => (watchMinutes % 60 === 0 && watchMinutes > 60 ? watchShort(watchMinutes) : `${watchMinutes} minutes`)),
  };
};
Then("{who} is on the Viewers page with:", async (world: World, person: Person, { rows }: Under) => {
  const it = await kept(world, person);
  if (!it) throw new Error(`${person.name} isn't on the Viewers page`);
  reads(parts(world, (await state(world)).roles), it, rows);
});
Then("{string} is nowhere in what ShowSteward keeps about {who}", async (world: World, words: string, person: Person) => {
  // What they were kept with is on the disk once it has closed.
  await world.closeShowSteward();
  const { channels } = await world.keeps<{ channels: { people: KeptPerson[] }[] }>("viewer-records");
  const record = channels.flatMap(({ people: all }) => all).find(({ id }) => id === person.id);
  await world.startShowSteward();
  expect(record?.name).toBe(person.name);
  expect(JSON.stringify(record)).not.toContain(words);
});

// ------------------------------------------------------------ what I do with them

When("I write the note {string} about {who}", (world: World, note: string, person: Person) =>
  world.does((client) => client.request("regulars.setNote", { who: who(person), note })),
);
When("I delete everything about {who}", (world: World, { id }: Person) => world.does((client) => client.request("regulars.forget", { id })));
When("{who} chats under the new name {string}", async (world: World, person: Person, name: string) => {
  await world.says({ ...person, login: name.toLowerCase(), name }, "hello");
});
When("I sign in to {int} other channels, where people chat", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) {
    await world.onTwitch.signIn(`Channel_${i}`);
    await world.says(personCalled("SubSam"), "hello");
  }
});

// ------------------------------------------------------------ who is a regular

const saves = async (world: World, change: Partial<Awaited<ReturnType<typeof state>>["settings"]>): Promise<unknown> =>
  (await world.client()).request("regulars.saveSettings", { settings: { ...(await state(world)).settings, ...change } });
aSwitch(
  "Tell me when a regular comes back",
  async (client) => (await client.request("regulars.get", {})).settings.tellMe,
  async (client, tellMe) => client.request("regulars.saveSettings", { settings: { ...(await client.request("regulars.get", {})).settings, tellMe } }),
);
setting("How long away", {
  get: async (world) => awayLabel((await state(world)).settings.awayWeeks),
  set: (world, to) => saves(world, { awayWeeks: Number(/\d+/.exec(to)?.[0]) }),
});
setting("Who is a regular", {
  get: async (world) => String((await state(world)).settings.regularAfter),
  set: (world, to) => saves(world, { regularAfter: Number(to) }),
});

// ------------------------------------------------------------ my roles

/** Every command that a role lets somebody use, mine and ShowSteward's own, by the ids of those roles. */
async function forRoles(world: World): Promise<{ command: string; roles: string[] }[]> {
  await world.time.settle();
  const client = await world.client();
  const { commands: builtIn } = await client.request("builtinCommands.list", {});
  return [...(await world.commands.all()), ...builtIn].flatMap(({ name, roles = [] }) => (roles.length > 0 ? [{ command: `!${name}`, roles }] : []));
}
Then("the role {string} can use:", async (world: World, name: string, { rows }: Under) => {
  const id = await roleId(world, name);
  expect((await forRoles(world)).flatMap(({ command, roles }) => (roles.includes(id) ? [{ command }] : []))).toEqual(rows);
});
Then("no command is for a role that is gone", async (world: World) => {
  const mine = (await state(world)).roles.map(({ id }) => id);
  expect((await forRoles(world)).filter(({ roles }) => roles.some((id) => !mine.includes(id)))).toEqual([]);
});
Then("my role {string} is in the file {string}", async (world: World, role: string, name: string) => {
  const texts = [...(await wordsIn(world, name)).values()];
  expect(
    texts.some((text) => text.includes(JSON.stringify(role))),
    `"${role}" in the ${name}`,
  ).toBe(true);
});
standsFor("how long anybody watched", () => ['"watchMinutes"']);
standsFor("how many messages anybody sent", () => ['"streamMessages"']);

Given("I have {int} roles", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await haveRole(world, `Role ${i}`);
});
Then("I have {int} roles", async (world: World, count: number) => expect((await state(world)).roles).toHaveLength(count));
Then("there is no role {string}", async (world: World, name: string) => expect((await state(world)).roles.map((one) => one.name)).not.toContain(name));
When("I change the role {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const id = await roleId(world, name);
  const { colour } = (await state(world)).roles.find((one) => one.id === id)!;
  const to = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  await world.does((client) => client.request("regulars.saveRole", { id, name: to.Called ?? name, colour: (to.Colour ?? colour) as RoleColour }));
});
const gives = (has: boolean) => async (world: World, one: string | Person, other: string | Person) => {
  const [person, name] = (typeof one === "string" ? [other, one] : [one, other]) as [Person, string];
  const role = await roleId(world, name);
  await world.does((client) => client.request("regulars.giveRole", { who: who(person), role, has }));
};
When("I give {who} the role {string}", gives(true));
When("I take the role {string} off {who}", gives(false));
