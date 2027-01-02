/** Chat as a moderator sees it in my mod view, the links they let people post, and what they are shown of a viewer. */
import { expect } from "vitest";
import { PACE_MS } from "../../run/mods-world.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { gives } from "../shared/coins.js";
import { haveRole } from "../shared/roles.js";
import { wasHere } from "../viewers/people.js";

const Core = at("core");

/** The one of my moderators whose page is open. */
const mod = personCalled("ModMina");

Then("in my mod view, these messages are marked:", async (world: World, { rows }: Under) => {
  await world.time.advance(PACE_MS);
  const page = world.mods.page(mod);
  const lines = page.chat();
  expect(
    rows.map(({ who = "" }) => ({ who, marked: lines.findLast((line) => line.who === who)?.marks.join(", ") })),
    page.words,
  ).toEqual(rows);
});

/** In more of my streams than "Who is a regular" asks for. */
Given("{who} is a regular", async (world: World, who: Person) => {
  await wasHere(world, { name: who.name, "last here": "2 days ago", streams: "12", messages: "200" });
  // ShowSteward has a list of its own of everybody who has said something once.
  await world.says(who, "good evening");
});

// ------------------------------------------------------------ links

const isGone = (world: World, who: Person): Promise<void> => world.time.sees(() => expect(world.onTwitch.lastLineOf(who).there).toBe(false), 50, 3_000);
Given("{who}'s message with a link was deleted", async (world: World, who: Person) => {
  await world.says(who, "look at imgur.com/first");
  await isGone(world, who);
});
type Links = Record<"first" | "second", string>;
const posted = new WeakMap<World, Map<string, Links>>();
When("each of them posts {int} links within {time}", async (world: World, count: number, within: number) => {
  const them = ["Kettle_Kat", "SubSam", "VipVera"].filter((name) => world.story.some((said) => said.includes(name)));
  const became = new Map<string, Links>();
  const step = Math.floor(within / (count * them.length + 1));
  const said = new Map<string, string[]>();
  for (let i = 1; i <= count; i++)
    for (const name of them) {
      await world.says(personCalled(name), `see imgur.com/${name.toLowerCase()}-${i}`);
      said.set(name, [...(said.get(name) ?? []), world.onTwitch.lastLineOf(personCalled(name)).id]);
      await world.time.advance(step);
    }
  // Longer than ShowSteward takes to delete one, and to try again.
  await world.time.advance(3_000);
  const is = (id: string): string => (world.onTwitch.line(id) ? "stays" : "deleted");
  for (const [name, [first = "", second = ""]] of said) became.set(name, { first: is(first), second: is(second) });
  posted.set(world, became);
});
Then("their links are:", (world: World, { rows }: Under) => {
  const became = posted.get(world)!;
  expect([...became].map(([who, links]) => ({ who, ...links }))).toEqual(rows);
});

// ------------------------------------------------------------ a viewer's record

const facts = new WeakMap<World, Record<string, string>>();
Given(
  "{who} was first here in March, with {int} hours of watch time, {int} messages, {int} Coins and the role {string}",
  async (world: World, who: Person, hours: number, messages: number, coins: number, role: string) => {
    await haveRole(world, role);
    await wasHere(world, {
      name: who.name,
      "first seen": "3 Mar 2026",
      "last here": "today",
      roles: role,
      messages: String(messages),
      "watch time": `${hours} hours`,
    });
    await gives(world, who, coins, "Coins");
    facts.set(world, { "First seen": "3 Mar 2026", "Watch time": `${hours} h`, Messages: String(messages), Coins: String(coins), Roles: role });
  },
);
Given("I wrote the note {string} about {who}", (world: World, note: string, { id, login, name }: Person) =>
  world.puts((client) => client.request("regulars.setNote", { who: { id, login, name }, note })),
);
When("{who} looks up {who} in my mod view", (world: World, by: Person, who: Person) => world.mods.looksUp(by, who));
Core.Then("{who} sees all of that but {string}", (world: World, by: Person, note: string) => {
  const page = world.mods.page(by);
  const { Roles, ...tiles } = facts.get(world)!;
  expect(page.tiles()).toMatchObject(tiles);
  expect(page.words).toContain(Roles);
  expect(page.words).not.toContain(note);
});
