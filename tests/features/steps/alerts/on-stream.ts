/** What the alert that is on stream now says to viewers, line by line. */
import { expect } from "vitest";
import { DONATION_PROVIDERS } from "../../../../packages/protocol/src/index.js";
import { PEOPLE } from "../../run/people.js";
import { plain } from "../../run/seeing.js";
import { Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertOnStream } from "../shared/on-stream.js";

/** Each of these is all of a line of its own, one after the other. What else it says is for another sentence. */
Then("the alert on stream says:", async (world: World, { rows }: Under) => {
  const lines = (await alertOnStream(world)).lines.map(({ words }) => plain(words));
  const wanted = rows.map(({ words = "" }) => plain(words));
  expect(lines.filter((line) => wanted.includes(line))).toEqual(wanted);
});
Then("the alert on stream names {int} people", async (world: World, count: number) => {
  const { words } = await alertOnStream(world);
  const named = [...words.matchAll(/[\w-]+/g)].map(([word]) => word).filter((word) => /^Follower_\d+$/.test(word) || word in PEOPLE);
  if (new Set(named).size !== count) throw new Error(`It names ${new Set(named).size}: ${words}`);
});
/** On the list of what came in, with why no alert of it was seen. */
Then("the donation from {donor} is only listed, as {string}", (world: World, { name }: { name: string }, why: string) =>
  world.time.sees(
    async () => {
      const client = await world.client();
      const lists = DONATION_PROVIDERS.map((provider) => client.request("donations.recent", { provider, limit: 50 }));
      const theirs = (await Promise.all(lists)).flatMap(({ events }) => events).filter(({ donorName }) => donorName === name);
      expect(theirs.map(({ outcome, reason }) => ({ outcome, reason }))).toEqual([{ outcome: "listed", reason: why }]);
    },
    500,
    10_000,
  ),
);
