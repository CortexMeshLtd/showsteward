/** Whether a viewer follows is asked of Twitch once a minute for each viewer, however often they type (REL-03). */
import { expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { createFollowerCheck, FOLLOWER_ANSWER_MS } from "./follower-check.js";

it("shares an ask under way, keeps an answer for a minute, and never keeps one Twitch couldn't give or another channel's", async () => {
  const time = createFakeTime();
  const asked: string[] = [];
  let answer: boolean | undefined = true;
  let channel = "1";
  const follows = createFollowerCheck({
    ask: (id) => {
      asked.push(id);
      return Promise.resolve(answer);
    },
    channel: () => channel,
    clock: time.clock,
  });
  expect(await Promise.all([follows("ann"), follows("ann"), follows("bob")])).toEqual([true, true, true]);
  await time.advance(FOLLOWER_ANSWER_MS - 1);
  await follows("ann");
  expect(asked).toEqual(["ann", "bob"]);
  await time.advance(1);
  answer = undefined;
  expect([await follows("ann"), await follows("ann")]).toEqual([undefined, undefined]);
  answer = false;
  expect(await follows("ann")).toBe(false);
  expect(asked).toHaveLength(5);
  channel = "2";
  await follows("ann");
  expect(asked).toHaveLength(6);
});
