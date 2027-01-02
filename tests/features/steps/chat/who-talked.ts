/** Who is in my chat and who has talked, as Chatters and Viewers count them. */
import { expect } from "vitest";
import { aList } from "../../run/by-name.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("core");

const talked = async (world: World) => (await world.client()).request("regulars.talkedThisStream", { find: "" });
aList("Chatters", async (world) => (await talked(world)).people.map(({ name, messages }) => ({ who: name, messages: String(messages) })));
aList("Viewers", async (world) => {
  const { people } = await (await world.client()).request("regulars.list", { find: "", show: "all", role: null, order: "messages" });
  return people.map(({ name, streamMessages }) => ({ who: name, "messages this stream": String(streamMessages) }));
});
Then("{int} people are in my chat", async (world: World, count: number) => {
  expect(await (await world.client()).request("chat.getChatters", {})).toMatchObject({ ok: true, total: count });
});
Then("{int} person/people has/have talked this stream", async (world: World, count: number) => {
  await world.time.settle();
  expect((await talked(world)).total).toBe(count);
});
