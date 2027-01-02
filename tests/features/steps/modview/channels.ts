/** The channels I moderate for, whose streamers have a ShowSteward of their own and gave me their mod view. */
import { expect } from "vitest";
import { ME, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const Screen = at("screen");

export const moderates = (world: World, who: Person, channel: Person): void => {
  const { alsoMods } = world.mods;
  alsoMods.set(who.id, [...(alsoMods.get(who.id) ?? []), channel]);
};
/** ShowSteward asks the relay for them as it starts, and every hour. */
export const untilAskedAgain = async (world: World): Promise<void> => {
  await world.time.leap(3_600_000);
  await world.time.settle();
};
Given("I am a moderator for {who} on Twitch", (world: World, channel: Person) => moderates(world, ME, channel));
When("{who} gives me the mod view, as {string}", (world: World, owner: Person, level: string) => world.mods.gives(owner, ME, level));
Then("the channels I mod for are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { channels } = await (await world.client()).request("modView.get", {});
  expect(channels.channels.map(({ name }) => ({ channel: name }))).toEqual(rows);
});
/** As its window does: a session with the relay as me, and then it says that it is open. */
Core.When("I open the mod view of {who}", async (world: World, owner: Person) => {
  const { newKeyPair } = await import("../../../../packages/protocol/src/modview-crypto.js");
  const { publicKey } = await newKeyPair(false);
  const client = await world.client();
  const answer = await world.time.during(client.request("modView.windowSession", { channel: owner.login, publicKey }));
  expect(answer).toMatchObject({ ok: true });
  await client.request("modView.reportWindows", { open: [owner.login] });
});
/** By the shield in my dashboard, as a person does. */
Screen.When("I open the mod view of {who}", async (world: World, owner: Person) => {
  const dashboard = await world.windows.show("dashboard");
  await dashboard.press("Channels you mod for");
  await dashboard.press(`Open ${owner.name}'s mod view`);
  await world.moment();
  expect(world.windows.modding(owner.login), "its window").not.toBeNull();
});
Screen.When("{who} takes the mod view away from me", async (world: World, owner: Person) => {
  await world.mods.gives(owner, ME, null);
  await untilAskedAgain(world);
});
Screen.Then("the mod view of {who} is closed", async (world: World, owner: Person) => {
  await world.moment();
  expect(world.windows.modding(owner.login), "its window").toBeNull();
  expect((await (await world.client()).request("modView.get", {})).channels.open).not.toContain(owner.login);
});
/** In a window of its own, already signed in: no page of it says anything of signing in. */
Screen.Then("the mod view of {who} is open", async (world: World, owner: Person) => {
  await world.moment();
  const it = world.windows.modding(owner.login);
  if (!it) throw new Error(`The mod view of ${owner.name} has no window`);
  expect(
    await it.page
      .getByRole("button", { name: /sign in/i })
      .filter({ visible: true })
      .count(),
  ).toBe(0);
});
Core.Then("the mod view of {who} is open", async (world: World, owner: Person) => {
  await world.time.settle();
  expect((await (await world.client()).request("modView.get", {})).channels.open).toEqual([owner.login]);
});
When("I sign out of Twitch", (world: World) => world.onTwitch.signOut());
