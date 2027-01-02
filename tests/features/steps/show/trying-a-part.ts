/** "Try this part" on its page: what it did, line by line. */
import { expect } from "vitest";
import type { ShowThing, ShowTryResult } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { at, Given, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { changeShow, myShow, partOf, thing, withPart } from "../shared/my-show.js";

const { Then } = at("core");

const tries = new WeakMap<World, { part: string; answer: ShowTryResult | null }>();
async function tryIt(world: World, whileLive: boolean): Promise<void> {
  const { show } = await myShow(world);
  // The page of the part a story is about is the first one's.
  const part = show.parts[0]!;
  const it: { part: string; answer: ShowTryResult | null } = { part: part.name, answer: null };
  tries.set(world, it);
  const client = await world.client();
  // A part can wait of its own accord: what comes meanwhile is the story's.
  const asked = client.request("shows.try", { show: show.id, part: part.id, whileLive }).then((answer) => {
    if (!answer.ok && answer.live)
      world.question = {
        asks: "You're live. Try this part anyway?",
        answers: { "Try it": () => tryIt(world, true), "Not now": () => Promise.resolve() },
      };
    else it.answer = answer;
  });
  for (let i = 0; i < 20 && !it.answer && !world.question; i++) await world.time.advance(100);
  asked.catch(() => undefined);
}
button("Try this part", (world) => tryIt(world, false));
alsoTold((world) => {
  const answer = tries.get(world)?.answer;
  if (!answer) return Promise.resolve([]);
  return Promise.resolve(answer.ok ? answer.lines.flatMap(({ text, done }) => (done === "failed" ? [text] : [])) : [answer.reason]);
});
const LOOK = { done: "done", listed: "not sent", failed: "didn't work" } as const;
Then("the list of what it did has:", async (world: World, { rows }: Under) => {
  await world.time.sees(() => expect(tries.get(world)?.answer).toMatchObject({ ok: true }));
  const { answer } = tries.get(world)!;
  const lines = answer?.ok ? answer.lines.map(({ text, done }) => ({ line: text, "how it went": LOOK[done] })) : [];
  const wanted = rows.map(({ what, why, ...rest }) => ({ line: why ? `${what}. ${why}` : what, "how it went": rest["how it went"] }));
  // Those the story speaks of, in its order.
  expect(lines.filter(({ line }) => wanted.some((one) => one.line === line))).toEqual(wanted);
});
Given("the part {string} also does:", async (world: World, name: string, { rows }: Under) => {
  const more: ShowThing[] = [];
  for (const { what = "", is = "" } of rows) more.push(await thing(world, what, is));
  await changeShow(world, (show) => withPart(show, name, (part) => ({ ...part, things: [...part.things, ...more] })));
});
Given("the part {string} has a message with no words yet", async (world: World, name: string) => {
  const nothing = await thing(world, "Send a message in chat", "");
  const { show } = await myShow(world);
  const there = show.parts.find((part) => part.name === name) ?? (await partOf(world, { part: name }));
  const part = { ...there, things: [nothing] };
  await changeShow(world, (it) => ({ ...it, parts: [...it.parts.filter(({ id }) => id !== part.id), part] }));
});
