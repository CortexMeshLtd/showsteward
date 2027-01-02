/** The streamer's own roles, and what they know of one viewer: their card, and who the Viewers page lists. */
import { expect } from "vitest";
import { firstSeenTile, freeColour, lastHereTile, messagesTile, watchTile, type Tile } from "../../../../apps/desktop/src/renderer/regulars/regulars-format.js";
import { ROLE_COLOUR_WORDS, type RegularPerson, type RegularsShow } from "../../../../packages/protocol/src/index.js";
import type { Person } from "../../run/people.js";
import { at, Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const Page = at("screen");
const who = ({ id, login, name }: Person): { id: string; login: string; name: string } => ({ id, login, name });

// ------------------------------------------------------------ roles

const roles = async (world: World) => (await (await world.client()).request("regulars.get", {})).roles;
export async function roleId(world: World, name: string): Promise<string> {
  const all = await roles(world);
  const role = all.find((one) => one.name === name);
  if (!role) throw new Error(`I have no role "${name}". There are: ${all.map((one) => one.name).join(" · ") || "none"}`);
  return role.id;
}
When("I make the role {string}", (world: World, name: string) => world.does((client) => client.request("regulars.saveRole", { name, colour: "teal" })));
/** By their names, and by how many people have each where the table says so. */
Then("my roles are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const all = (await roles(world)).map(({ name, people }) => ({ name, people: String(people) }));
  expect(all.map(({ name, people }) => (rows[0] && "people" in rows[0] ? { name, people } : { name }))).toEqual(rows);
});
/** What it is, or everybody who has it. */
Then("the role {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const id = await roleId(world, name);
  if (rows[0] && "who" in rows[0]) {
    const { people } = await (await world.client()).request("regulars.list", { find: "", show: "all", role: id, order: "name" });
    return expect(people.map((one) => ({ who: one.name })).sort((a, b) => a.who.localeCompare(b.who))).toEqual(rows);
  }
  const it = (await roles(world)).find((one) => one.id === id)!;
  const has: Record<string, string> = { Called: it.name, Colour: ROLE_COLOUR_WORDS[it.colour].toLowerCase(), People: String(it.people) };
  expect(rows.map(({ what = "" }) => ({ what, is: has[what] ?? "no such part" }))).toEqual(rows);
});
/** Makes it, as its page does: with the first colour no other role has. */
export async function haveRole(world: World, name: string, colour?: string): Promise<string> {
  const all = await roles(world);
  const there = all.find((one) => one.name === name);
  if (there) return there.id;
  const made = await world.puts((client) => client.request("regulars.saveRole", { name, colour: (colour as undefined) ?? freeColour(all) }));
  return (made as { role: { id: string } }).role.id;
}
Given("I have the role {string}", (world: World, name: string) => haveRole(world, name));
Then("I have {int} role(s) called {string}", async (world: World, count: number, name: string) => {
  await world.time.settle();
  expect((await roles(world)).filter((one) => one.name === name)).toHaveLength(count);
});
When("I delete/deleted the role {string}", async (world: World, name: string) => {
  const id = await roleId(world, name);
  await world.does((client) => client.request("regulars.deleteRole", { id }));
});

Page.When("I open the role {string}", async (world: World, name: string) => {
  await world.windows.goTo("Viewers");
  await world.windows.front().press(name);
});

Given("{who} has the role {string}", async (world: World, person: Person, name: string) => {
  const role = await haveRole(world, name);
  await world.puts((client) => client.request("regulars.giveRole", { who: who(person), role, has: true }));
});
/** What roles somebody has, by name. */
async function rolesOf(world: World, person: Person): Promise<string[]> {
  await world.time.settle();
  const has = (await (await world.client()).request("regulars.person", { id: person.id })).person?.roles ?? [];
  return (await roles(world)).filter(({ id }) => has.includes(id)).map(({ name }) => name);
}
Then("{who} has the role {string}", async (world: World, person: Person, name: string) => expect(await rolesOf(world, person)).toContain(name));
Then("{who} doesn't have the role {string}", async (world: World, person: Person, name: string) => expect(await rolesOf(world, person)).not.toContain(name));

// ------------------------------------------------------------ their card

type Parts = Map<string, { says: string; under: string }>;
const tile = (it: Tile | null): { says: string; under: string } => ({ says: it?.value ?? "", under: it?.note ?? "" });

/** On the dashboard, by its list of who is there: those who have chatted, and those Twitch says are watching. */
Page.When("I open {who}'s card", async (world: World, person: Person) => {
  const dashboard = await world.windows.show("dashboard");
  await dashboard.press("Chatters");
  if (await dashboard.pressChatter(person.name)) return;
  world.twitch.route("GET /helix/chat/chatters", () => ({
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [{ user_id: person.id, user_login: person.login, user_name: person.name }], pagination: {}, total: 1 }),
  }));
  await dashboard.press("Refresh");
  expect(await dashboard.pressChatter(person.name)).toBe(true);
});
Core.When("I open {who}'s card", (world: World, person: Person) =>
  world.does(async (client) => client.request("chat.getUser", { user: { login: person.login } })),
);

Page.Then("{who}'s card opens", (world: World, person: Person) => world.windows.front().card(person.name));
Core.Then("{who}'s card has:", async (world: World, person: Person, under: Under) => {
  const { person: kept } = await (await world.client()).request("regulars.person", { id: person.id });
  if (!kept) throw new Error(`ShowSteward has nothing on ${person.name}`);
  const now = world.time.now();
  const notes = kept.modNotes ?? [];
  has(
    new Map([
      ["First seen", tile(firstSeenTile(kept, now))],
      ["Last here", tile(lastHereTile(kept, now))],
      ["Watch time", tile(watchTile(kept))],
      ["Messages", tile(messagesTile(kept))],
      ["Your roles", { says: (await rolesOf(world, person)).join(", "), under: "" }],
      ["Your note", { says: kept.note, under: "" }],
      ["Notes", { says: notes.map(({ text }) => text).join("\n"), under: notes.map(({ byName }) => `From ${byName}`).join("\n") }],
    ]),
    under,
  );
});
Page.Then("{who}'s card has:", async (world: World, person: Person, under: Under) => {
  await world.time.settle();
  has(await world.windows.front().card(person.name), under);
});
Page.Then("{who}'s card has no {string}", async (world: World, person: Person, part: string) =>
  expect([...(await world.windows.front().card(person.name)).keys()]).not.toContain(part),
);
/** "part, says, under it", or both in one as they stand there: "VIP, not banned", "Elden Ring key, 22 Dec · entered 2 giveaways". */
function has(parts: Parts, { rows }: Under): void {
  const now = rows.map((row) => {
    const [part, says] = "what" in row ? [row.what, row.is] : [row.part!, row.says];
    const it = parts.get(part);
    if (!it) throw new Error(`The card has no "${part}". It has: ${[...parts.keys()].join(" · ")}`);
    const together = [it.says, `${it.says}, ${it.under}`, `${it.says} · ${it.under}`];
    const shown = "under it" in row ? it.says : (together.find((one) => one === says) ?? together[2]!);
    return "what" in row ? { what: part, is: shown } : { ...row, part, says: shown, ...("under it" in row ? { "under it": it.under } : {}) };
  });
  expect(now).toEqual(rows);
}

// ------------------------------------------------------------ who the Viewers page lists

word<RegularsShow>("show", { '"Regulars only"': "regulars", '"Never chatted"': "never", '"From mods"': "mods", '"With a note"': "note" });
Core.Then("{who} is under {show}", async (world: World, person: Person, show: RegularsShow) => {
  await world.time.settle();
  const { people } = await (await world.client()).request("regulars.list", { find: "", show, role: null, order: "name" });
  expect(people.map(({ name }) => name)).toContain(person.name);
});
Page.Then("{who} is under {string}", async (world: World, person: Person, heading: string) =>
  expect(await world.windows.front().under(heading)).toContain(person.name),
);

// ------------------------------------------------------------ the mod view

/** What they may do there, as I chose it before the story. */
export async function isAModThere(world: World, { id, login, name }: Person, level: string): Promise<void> {
  const on = level !== "Not chosen";
  // Trusted is chosen on its page, which asks about the panic button then: I let them.
  const chosen = {
    ...{ userId: id, login, name, on, level: on ? level.toLowerCase() : "helper", ticks: [], panicAllowed: level === "Trusted" },
    ...{ lastUsedAt: null, takenAwayAt: null, notAModSince: null },
  };
  const mods = ({ mods = [] }: Record<string, unknown>): { userId: string }[] => (mods as { userId: string }[]).filter(({ userId }) => userId !== id);
  await world.keepInstead("mod-view", (kept) => ({ devices: {}, modsReadAt: world.time.now(), ...kept, on: true, mods: [...mods(kept), chosen] }));
  const view = await (await world.client()).request("modView.get", {});
  expect(view.mods.map((mod) => ({ name: mod.name, on: mod.on, level: mod.level }))).toContainEqual({ name, on, level: chosen.level });
}
Given("{who} is {string} in my mod view", isAModThere);

/** What is kept of them, or null. */
export async function kept(world: World, { id }: Person): Promise<RegularPerson | null> {
  await world.time.settle();
  return (await (await world.client()).request("regulars.person", { id })).person;
}
Then("{who} is on the Viewers page", async (world: World, person: Person) => expect((await kept(world, person))?.name).toBe(person.name));
for (const Is of [Given, Then]) Is("{who} isn't on the Viewers page", async (world: World, person: Person) => expect(await kept(world, person)).toBeNull());
