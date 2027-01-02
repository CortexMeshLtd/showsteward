/** What becomes of a message in my chat, on Twitch: deleted or left there, and who is timed out for it. */
import { expect } from "vitest";
import { personCalled, type Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const last = (world: World, who: Person, there: boolean): void => {
  const line = world.onTwitch.lastLineOf(who);
  if (line.there !== there) throw new Error(`"${line.text}" is ${line.there ? "still in chat" : "deleted"}`);
};
Then("{who}'s message is deleted", async (world: World, who: Person) => {
  // It goes to Twitch and back.
  await world.time.sees(() => last(world, who, false), 50, 2_000);
});
Then("{who}'s message stays in chat", async (world: World, who: Person) => {
  // Longer than ShowSteward takes to delete one, and to try again.
  await world.time.advance(3_000);
  last(world, who, true);
});
Then("no message is deleted", async (world: World) => {
  await world.time.advance(3_000);
  // What ShowSteward has said is as much a message as anybody's.
  const said = [...world.onTwitch.spoken, ...world.chat.posted.map(({ messageId, text }) => ({ id: messageId, text }))];
  expect(said.filter(({ id }) => !world.onTwitch.line(id)).map(({ text }) => text)).toEqual([]);
});
for (const Is of [Given, Then])
  Is("{who} isn't timed out", async (world: World, who: Person) => {
    await world.time.settle();
    expect(world.onTwitch.outFor(who)).toBe(0);
  });
Then("{who} is timed out for {time}", async (world: World, who: Person, ms: number) => {
  await world.time.settle();
  expect(world.onTwitch.outFor(who)).toBe(ms);
});

// ------------------------------------------------------------ how often, this stream

/** A link each time, as long after the last as it takes for them to be able to chat again. */
Given("{who} has been caught {int} time(s) this stream", async (world: World, who: Person, count: number) => {
  const client = await world.client();
  if (!(await client.request("chatFilters.get", {})).settings.links.on) await client.request("chatFilters.save", { links: { on: true } });
  for (let i = 1; i <= count; i++) {
    await world.says(who, `imgur.com/before-${i}`);
    await world.time.sees(() => last(world, who, false), 50, 2_000);
    const out = world.onTwitch.outFor(who);
    if (out > 0) await world.time.leap(out + 1_000);
  }
});
Then("{int} message(s) has/have been caught this stream", async (world: World, count: number) => {
  await world.core();
  await world.time.settle();
  expect((await (await world.client()).request("chatFilters.get", {})).caught.total).toBe(count);
});
Then("ShowSteward no longer knows what {who} said", async (world: World, who: Person) => {
  const said = world.onTwitch.spoken.findLast((line) => line.who.id === who.id);
  if (!said) throw new Error(`${who.name} has said nothing`);
  await world.time.settle();
  expect(await (await world.client()).request("chatFilters.said", { messageId: said.id })).toEqual({ text: null });
});

// ------------------------------------------------------------ mine, and ShowSteward's

Then("my message stays in chat", async (world: World) => {
  await world.time.advance(3_000);
  const mine = world.chat.posted.findLast(({ messageId }) => world.onTwitch.typed.has(messageId));
  if (!mine) throw new Error("I have said nothing in my chat");
  if (!world.onTwitch.line(mine.messageId)) throw new Error(`"${mine.text}" is deleted`);
});
/** Quicker than ShowSteward: Twitch gives it to them both, and theirs is first. */
When("{who} deletes it on Twitch before ShowSteward can", async (world: World, _: Person) => {
  const { id } = world.onTwitch.spoken.at(-1)!;
  const line = world.onTwitch.line(id);
  if (!line) throw new Error("ShowSteward was quicker: say first that Twitch takes a while to answer");
  await world.onTwitch.isDeleted(line);
  await world.onTwitch.catchesUp();
});

// ------------------------------------------------------------ many at once

const SITE = "imgur.com/a";
/** Each from somebody else, spread over the time. */
async function flood(world: World, count: number, ms: number): Promise<void> {
  await world.core();
  const at = world.onTwitch.spoken.length;
  for (let i = 1; i <= count; i++) {
    await world.onTwitch.says(personCalled(`bot_${at + i}`), SITE);
    if (i % Math.max(1, Math.round(count / 20)) === 0) await world.time.advance(ms / 20);
  }
}
When("{int} links are/were posted within {time}", (world: World, count: number, ms: number) => flood(world, count, ms));
/** Besides the four that Twitch is being asked about, and hasn't answered yet: it does as soon as something else happens. */
When("{int} caught messages are waiting to be deleted", async (world: World, count: number) => {
  await world.core();
  world.onTwitch.isSlow(false);
  await flood(world, count + 4, 0);
});
When("Twitch deletes the messages only after that", (world: World) => world.onTwitch.catchesUp());
Then("{int} of the messages are left in Twitch chat", async (world: World, count: number) => {
  await world.onTwitch.catchesUp();
  const left = (): number => world.onTwitch.spoken.filter(({ id }) => world.onTwitch.line(id)).length;
  await world.time.sees(() => expect(left()).toBe(count), 1_000, 60_000);
  // And no more of them go.
  await world.time.advance(5_000);
  expect(left()).toBe(count);
});
