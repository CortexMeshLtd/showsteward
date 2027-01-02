/** My bot account, which says what ShowSteward says by itself, and the messages that wait for their turn. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { at, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

When("my bot account can't chat, as {string}", (world: World, why: string) => world.onTwitch.botCannotChat(why));
Given("my bot account can't send {int} message(s), as {string}", (world: World, count: number, why: string) => world.onTwitch.botCannotChat(why, count));
/** Twitch only tells of it to a ShowSteward with the mod view on. */
When("my bot is made a moderator, with the mod view on", async (world: World) => {
  await world.puts((client) => client.request("modView.setOn", { on: true }));
  await world.onTwitch.isMadeModerator(world.onTwitch.myBot);
});

When("the timed message {string} runs", async (world: World, name: string) => {
  const { id } = await world.timers.now(name);
  await world.does((client) => client.request("timedMessages.postNow", { id }));
});

/** Each a rule of mine, which the same thing starts. */
const due = async (world: World, count: number): Promise<string[]> => {
  const all = Array.from({ length: count }, (_, i) => `Message ${i + 1}`);
  for (const text of all)
    await world.rules.have(text, { triggers: [{ event: "twitch.follow" }], steps: [{ type: "action", action: "chat.send", params: { text } }] });
  await world.happens("channel.follow", {
    user_id: "2009",
    user_login: "cosybuilder",
    user_name: "CosyBuilder",
    followed_at: new Date(world.time.now()).toISOString(),
  });
  return all;
};
const DUE = new WeakMap<World, string[]>();
When("{int} messages are due in chat at once", async (world: World, count: number) => void DUE.set(world, await due(world, count)));
/** Twitch hasn't answered about the first of them yet. */
Given("{int} messages are waiting to be said in chat", async (world: World, count: number) => {
  await world.core();
  world.onTwitch.isSlow(true);
  await due(world, count);
  const { lanes } = await (await world.client()).request("queues.getState", {});
  const { running, queued } = lanes.find(({ id }) => id === "chat")!;
  expect({ waiting: running.length + queued.length }).toEqual({ waiting: count });
});
Then("all {int} are said in chat, in order", async (world: World, count: number) => {
  const all = DUE.get(world) ?? [];
  expect(all).toHaveLength(count);
  await world.time.sees(() => expect(world.onTwitch.said("then")).toEqual(all), 1_000, 120_000);
});
Then("no more than {int} of them are said within any {int} seconds", (world: World, most: number, seconds: number) => {
  const at = world.chat.posted.filter(({ text }) => DUE.get(world)?.includes(text)).map((one) => one.at);
  const together = at.map((from) => at.filter((one) => one >= from && one < from + seconds * 1_000).length);
  expect(Math.max(...together)).toBeLessThanOrEqual(most);
});

/** In the files that go with a report: the page shows only the first words of each line. */
Then("the log says {string}", async (world: World, words: string) => {
  const logs = path.join(await world.dir(), "data", "logs");
  await world.time.sees(async () => {
    const files = (await readdir(logs)).filter((name) => /\.(log|jsonl)$/.test(name));
    const lines = (await Promise.all(files.map((name) => readFile(path.join(logs, name), "utf8")))).join("\n").split("\n").filter(Boolean);
    if (!lines.some((line) => line.includes(words))) throw new Error(`The log says:\n  ${lines.slice(-20).join("\n  ")}`);
  });
});

const Page = at("screen");
Page.Then("the line under the chat box is one line, and ends in {string}", async (world: World, end: string) => {
  const words = world.windows.front().page.locator(".chat-sentas-words");
  const { tall, line, isCut, ends } = await words.evaluate((el) => {
    const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { lineHeight: string; textOverflow: string } };
    const one = el as unknown as { getBoundingClientRect(): { height: number }; scrollWidth: number; clientWidth: number };
    const { lineHeight, textOverflow } = getComputedStyle(el);
    return { tall: one.getBoundingClientRect().height, line: parseFloat(lineHeight), isCut: one.scrollWidth > one.clientWidth, ends: textOverflow };
  });
  expect({ oneLine: tall < line * 2, ends: isCut && ends === "ellipsis" ? "…" : "as it is" }).toEqual({ oneLine: true, ends: end });
});
/** Of what the mouse is over. */
Page.Then("the tip says {string}", async (world: World, words: string) => {
  const tip = await world.windows.front().tip();
  if (!tip.includes(words)) throw new Error(`The tip says: ${tip || "nothing"}`);
});
