/** Messages the chat filters caught before the story begins, or in the middle of it. */
import { expect } from "vitest";
import type { ChatCaught } from "../../../../packages/protocol/src/index.js";
import { personCalled } from "../../run/people.js";
import { at, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { until } from "../shared/stream.js";

/** What a table says was done, of what ShowSteward has of it. */
function isDone(done: string, { status, timeoutSeconds }: ChatCaught): boolean {
  if (done === "not deleted") return status === "failed";
  const [, minutes = "0"] = /^timed out for (\d+) minutes?$/.exec(done) ?? [];
  if (minutes === "0" && done !== "deleted") throw new Error(`Say what "${done}" is of a caught message, in steps/chat/caught-before.ts`);
  return status === "deleted" && timeoutSeconds === Number(minutes) * 60;
}
/** Each said by whoever wrote it, and dealt with before the next: with the time-out a table gives them as the first step. */
async function areCaught(world: World, rows: Record<string, string>[]): Promise<void> {
  const client = await world.client();
  const get = async () => client.request("chatFilters.get", {});
  const { settings } = await get();
  // Nothing is said in chat about them, as nothing in the story is.
  await client.request("chatFilters.save", { links: { on: true }, capitals: { on: true }, sayWhy: "never" });
  for (const { who = "", says = "", done = "", time } of rows) {
    // Nothing happens in between, so it is passed over: with a page open, a minute walked is half a second.
    if (time) await world.rules.whileTimePasses(until(world, time));
    const [, minutes = "0"] = /^timed out for (\d+) minutes?$/.exec(done) ?? [];
    await client.request("chatFilters.save", { steps: [Number(minutes) * 60, ...settings.steps.slice(1)] as typeof settings.steps });
    const person = personCalled(who);
    await world.says(person, says);
    await world.time.sees(
      async () => {
        const [newest] = (await get()).caught.newest;
        expect(newest).toMatchObject({ userId: person.id });
        if (!isDone(done, newest!)) throw new Error(`${who}'s message is ${newest!.status}, and not ${done}`);
      },
      100,
      60_000,
    );
  }
  await client.request("chatFilters.save", { steps: settings.steps, sayWhy: settings.sayWhy });
  // ShowSteward tells its pages five times a second at most.
  await world.time.advance(1_000);
}
When("these messages were caught:", (world: World, { rows }: Under) => areCaught(world, rows));
const SAID: Record<string, string> = { links: "imgur.com/a", "a link": "imgur.com/a", capitals: "THIS IS THE BEST STREAM" };
/** The others are caught first, one from each of as many people. */
at("screen").When("{int} messages are caught this stream, the newest being:", async (world: World, count: number, { rows }: Under) => {
  const others = Array.from({ length: count - rows.length }, (_, i) => ({ who: `visitor_${i}`, says: SAID.links!, done: "deleted" }));
  const newest = rows.map(({ for: what = "", ...row }) => {
    if (!SAID[what]) throw new Error(`Say what ${what} is, in steps/chat/caught-before.ts`);
    return { ...row, says: SAID[what] };
  });
  await areCaught(world, [...others, ...newest.reverse()]);
});
/** By as many people as the table says, who are nobody else's of the same table. */
When("these messages were/are caught within 1 minute:", async (world: World, { rows }: Under) => {
  const client = await world.client();
  // Nothing is said in chat about them, as nothing in the story is.
  await client.request("chatFilters.save", { links: { on: true }, capitals: { on: true }, sayWhy: "never" });
  const { total } = (await client.request("chatFilters.get", {})).caught;
  let first = 0;
  let count = 0;
  for (const { for: what = "", "how many": many, "from how many people": people } of rows) {
    if (!SAID[what]) throw new Error(`Say what ${what} are, in steps/chat/caught-before.ts. There are: ${Object.keys(SAID).join(" · ")}`);
    for (let i = 0; i < Number(many); i++) await world.says(personCalled(`visitor_${first + (i % Number(people))}`), SAID[what]);
    first += Number(people);
    count += Number(many);
  }
  await world.time.sees(
    async () => {
      const { caught } = await client.request("chatFilters.get", {});
      expect(caught.total).toBe(total + count);
      expect(caught.newest.filter(({ status }) => status !== "deleted")).toEqual([]);
    },
    100,
    60_000,
  );
});
