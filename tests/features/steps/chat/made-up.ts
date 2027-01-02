/** Somebody who was never there: the test chat lines, and the pretend audience of a rehearsal. */
import { expect } from "vitest";
import type { Person } from "../../run/people.js";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { openMenu } from "../shared/chat-lines.js";
import { seen } from "./lines-on-screen.js";
import { lineOf } from "../../run/chat-line.js";
import { choose, newestOf, panel } from "./messages.js";

const Core = at("core");
const Page = at("screen");

Given("I sent the test {string}", async (world: World, name: string) => {
  expect(name).toBe("Chat lines");
  const { added } = await world.puts((client) => client.request("chat.testLines", {}));
  expect(added).toBeGreaterThan(0);
});

const pretend = new WeakMap<World, Person>();
const them = (world: World): Person => {
  const it = pretend.get(world);
  if (!it) throw new Error("No pretend viewer has chatted");
  return it;
};
Given("a pretend viewer has chatted", async (world: World) => {
  await world.time.sees(
    async () => {
      const user = (await panel(world)).findLast(
        (one) => one.rehearsal && one.user && one.user.id !== world.onTwitch.me.id && one.text !== "" && !one.event,
      )?.user;
      if (!user) throw new Error("Nobody has chatted in the rehearsal");
      pretend.set(world, { id: user.id, login: user.login, name: user.displayName || user.login, badges: [] });
    },
    1_000,
    120_000,
  );
});
Core.When("I press {string} on the pretend viewer's message", (world: World, choice: string) => choose(world, choice, them(world)));
Page.When("I open the menu of the pretend viewer's message", (world: World) => openMenu(world, them(world)));
Core.Then("I am told that they were timed out for 1 minute, with {string} after it", (world: World, mark: string) =>
  expect(world.answered).toContain(`Timed out ${them(world).name} for 1 minute ${mark}`),
);
Core.Then("the pretend viewer's message is marked {string}", async (world: World, mark: string) =>
  expect(lineOf(await newestOf(world, them(world))).marks).toContain(mark),
);
Page.Then("the pretend viewer's message is marked {string}", async (world: World, mark: string) =>
  expect((await seen(world.windows.front())).findLast(({ who }) => who === them(world).name)?.became).toContain(mark),
);
