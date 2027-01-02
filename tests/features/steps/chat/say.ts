/** What I type in the chat box and what I do from there, and a chat with a great deal said in it. */
import { expect } from "vitest";
import { personCalled } from "../../run/people.js";
import { at, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { panel } from "./messages.js";

const Core = at("core");

/** Words of a usual length, as many as fit in so many characters. Neither 500 nor 1,000 of them end where a word does. */
const ORDINARY = "a good long message about the bridge that we are building over the river tonight ";
const ordinary = (long: number): string =>
  ORDINARY.repeat(Math.ceil(long / ORDINARY.length))
    .slice(0, long)
    .replace(/ $/, ".");
/** What I typed last. */
const typed = new WeakMap<World, string>();
Core.When("I say {int} characters of ordinary words in chat", (world: World, long: number) =>
  world.does(async (client) => {
    typed.set(world, ordinary(long));
    const answer = await client.request("chat.send", { text: ordinary(long) });
    for (const id of answer.messageIds) world.onTwitch.typed.add(id);
    return answer;
  }),
);
/** One after the other, the parts are what I typed. */
Then("no word is cut in half", async (world: World) => {
  await world.time.settle();
  const parts = world.chat.posted.filter(({ messageId }) => world.onTwitch.typed.has(messageId)).map(({ text }) => text);
  expect(parts.join(" ")).toBe(typed.get(world));
});

Core.When("I announce {string} in chat", (world: World, message: string) =>
  world.does((client) => client.request("chat.moderate", { action: "announce", message })),
);
Core.When("I time out {string} by name", (world: World, login: string) =>
  world.does((client) => client.request("chat.moderate", { action: "timeout", user: { login }, seconds: 600 })),
);

// ------------------------------------------------------------ a great deal of it

let said = 0;
When("{int} messages are/were said in chat", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.says(personCalled(`viewer_${(i % 20) + 1}`), `message ${i}`);
  said = count;
});
Core.Then("my chat has only the newest {int} of them", async (world: World, count: number) =>
  expect((await panel(world)).map(({ text }) => text)).toEqual(Array.from({ length: count }, (_, i) => `message ${said - count + i + 1}`)),
);
