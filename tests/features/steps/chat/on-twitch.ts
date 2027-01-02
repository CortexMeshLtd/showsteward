/** What people do in my chat on Twitch itself: a moderator there, somebody's name, and what was on its way when it happened. */
import type { Person } from "../../run/people.js";
import { PACE_MS } from "../../run/mods-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import { asRead } from "../../run/twitch-sent.js";
import { MODES } from "../../run/twitch-world.js";
import type { World } from "../../run/world.js";
import { chatNotice } from "../shared/support.js";
import { expect } from "vitest";

/** What a moderator can choose for somebody there. */
const CHOICES: Record<string, (world: World, who: Person, by: Person) => unknown> = {
  "Delete message": ({ onTwitch }, who) => onTwitch.isDeleted(onTwitch.lastLineOf(who)),
  "Timeout 1m": ({ onTwitch }, who, by) => onTwitch.outs(who, 60, by),
  "Timeout 10m": ({ onTwitch }, who, by) => onTwitch.outs(who, 600, by),
  "Timeout 1h": ({ onTwitch }, who, by) => onTwitch.outs(who, 3_600, by),
  Ban: ({ onTwitch }, who, by) => onTwitch.outs(who, null, by),
  Pin: ({ onTwitch }, who) => void (onTwitch.pinned = onTwitch.lastLineOf(who).id),
  "Clear chat": ({ onTwitch }) => onTwitch.clears(),
  Allow: (world, who, by) => heldOf(world, who, by, true),
  Deny: (world, who, by) => heldOf(world, who, by, false),
};
function heldOf({ onTwitch }: World, who: Person, by: Person, allowed: boolean): void {
  const line = [...onTwitch.held.values()].findLast((one) => one.who.id === who.id);
  if (!line) throw new Error(`AutoMod holds nothing from ${who.name}`);
  onTwitch.answersHeld(line, allowed, by);
}
When("{who} chooses/chose {string} for {who} on Twitch", async (world: World, by: Person, choice: string, who: Person) => {
  await world.core();
  const chosen = CHOICES[choice];
  if (!chosen) throw new Error(`Nobody can choose "${choice}" on Twitch. There are: ${Object.keys(CHOICES).join(" · ")}`);
  await chosen(world, who, by);
  await world.time.settle();
});
When("{who} chooses {string} on Twitch", async (world: World, by: Person, choice: string) => {
  await world.core();
  if (choice !== "Clear chat") throw new Error(`"${choice}" is for somebody`);
  await CHOICES[choice]!(world, by, by);
  await world.time.settle();
});
/** "Slow mode", or "Slow mode, 10 seconds". */
When("{who} turns/turned {switch} {string} on Twitch", (world: World, by: Person, on: boolean, words: string) => {
  const [name = "", to = "on"] = words.split(", ");
  return world.onTwitch.setMode(name, on ? to : "off", by);
});

Given("{who} is called {string} on Twitch", (world: World, who: Person, name: string) => world.onTwitch.isCalled(who, name));
Given("Twitch has no account called {string}", (world: World, name: string) => world.onTwitch.hasNoAccount(name));
Given("my channel has no VIP places left", (world: World) => void (world.onTwitch.vipsAreFull = true));

When("{string}, which {who} said just before that, reaches ShowSteward", (world: World, text: string, who: Person) => world.onTwitch.isHeardLate(who, text));
When("{string}, which {who} said in {who}'s chat just before that, reaches ShowSteward", (world: World, text: string, who: Person, whose: Person) =>
  world.onTwitch.isHeardLate(who, text, whose),
);

When("AutoMod holds/held {string} from {who}", (world: World, text: string, who: Person) => world.onTwitch.holds(who, text));
/** "Bullying", or "your blocked term, the ending". */
When("AutoMod holds/held {string} from {who}, because of {string}", (world: World, text: string, who: Person, why: string) => {
  const [, term] = /^your blocked term, (.+)$/.exec(why) ?? [];
  if (!term)
    return world.onTwitch.holds(who, text, { reason: "automod", automod: { category: why.toLowerCase(), level: 2, boundaries: [] }, blocked_term: null });
  const start = text.indexOf(term);
  if (start < 0) throw new Error(`"${text}" hasn't "${term}" in it`);
  const { id, login, name } = world.onTwitch.me;
  const owner = { owner_broadcaster_user_id: id, owner_broadcaster_user_login: login, owner_broadcaster_user_name: name };
  const found = { term_id: "term-held", ...owner, boundary: { start_pos: start, end_pos: start + term.length - 1 } };
  return world.onTwitch.holds(who, text, { reason: "blocked_term", automod: null, blocked_term: { terms_found: [found] } });
});
When("Twitch lets the held message go", (world: World) => world.onTwitch.letsHeldGo());
Given("{who} is timed out for {duration}", async (world: World, who: Person, ms: number) => {
  await world.core();
  world.onTwitch.outs(who, ms / 1_000, world.onTwitch.me);
  await world.time.settle();
});
const DAY = 86_400_000;
/** "made 3 years ago", "since 10 days ago". */
const ago = (world: World, is: string): number => {
  const [, count = "", unit] = /(\d+) (day|year)s? ago$/.exec(is) ?? [];
  if (!unit) throw new Error(`When is "${is}"? In days or years`);
  return world.time.now() - Number(count) * (unit === "day" ? DAY : 365.25 * DAY);
};
const ABOUT: Record<string, (world: World, who: Person, is: string) => void> = {
  Account: (world, who, is) => void (world.onTwitch.of(who).joinedAt = ago(world, is)),
  "Follows me": (world, who, is) => void Object.assign(world.onTwitch.of(who), { follows: true, followedAt: ago(world, is) }),
  Subscribed: (world, who, is) => {
    world.onTwitch.of(who).badges.add("subscriber");
    world.onTwitch.of(who).tier = Number(is.replace("tier ", ""));
  },
  VIP: (world, who) => void world.onTwitch.of(who).badges.add("vip"),
};
Given("{who} on Twitch has:", (world: World, who: Person, { rows }: Under) => {
  for (const { what = "", is = "" } of rows) {
    if (!ABOUT[what]) throw new Error(`Say what "${what}" of somebody on Twitch is. There are: ${Object.keys(ABOUT).join(" · ")}`);
    ABOUT[what](world, who, is);
  }
});
Given("{who}'s name is almost black on Twitch", (world: World, who: Person) => void (world.onTwitch.of(who).colour = "#0A0A12"));
Then("nothing changes on Twitch", async (world: World) => {
  await world.core();
  await world.time.advance(1_000);
  expect(world.onTwitch.changedSince).toEqual([]);
});
Then("the other chat modes are as they were", async (world: World) => {
  await world.time.settle();
  const changed = world.onTwitch.changedSince.filter((what) => MODES.includes(what));
  expect(changed.length, `These have changed: ${changed.join(" · ")}`).toBeLessThanOrEqual(1);
});
Then("on Twitch, the pinned message is {string}", async ({ time, onTwitch }: World, text: string) => {
  await time.settle();
  expect(onTwitch.pinned === null ? "" : asRead(onTwitch.line(onTwitch.pinned)!.text)).toBe(text);
});
/** Bots look at how a message starts. */
Then("no bot takes the pinned message for a command", ({ onTwitch }: World) => {
  if (onTwitch.pinned === null) throw new Error("No message is pinned");
  expect(onTwitch.line(onTwitch.pinned)!.text).not.toMatch(/^!/);
});

// ------------------------------------------------------------ how much Twitch takes in a minute

When("Twitch takes only {int} more requests this minute", async (world: World, requests: number) => {
  await world.core();
  world.twitch.hasLeft(requests);
});

// ------------------------------------------------------------ chat I share

Given("I share chat with {who}", (world: World, who: Person) => world.onTwitch.shares([who], null));
When("{who} joins my shared chat", async (world: World, who: Person) => {
  await world.core();
  await world.onTwitch.shares([...world.onTwitch.sharedWith, who]);
});
When("I join {who}'s shared chat, beside {string}", async (world: World, host: Person, beside: string) => {
  await world.core();
  const { personCalled } = await import("../../run/people.js");
  await world.onTwitch.shares([host, ...(beside === "nobody" ? [] : [personCalled(beside)])], host);
});
When("{who} said {int} messages in {who}'s chat", async (world: World, who: Person, count: number, whose: Person) => {
  for (let i = 1; i <= count; i++) await world.onTwitch.says(who, `message ${i}`, whose);
});
/** Told in my chat while we share it, as something that came from theirs. */
const there = async (world: World, who: Person, whose: Person, notice: string, about: Record<string, unknown>): Promise<void> => {
  if (!world.onTwitch.sharedWith.includes(whose)) throw new Error(`I don't share chat with ${whose.name}`);
  const from = { source_broadcaster_user_id: whose.id, source_broadcaster_user_login: whose.login, source_broadcaster_user_name: whose.name };
  await chatNotice(world, who, `shared_chat_${notice}`, { ...from, [`shared_chat_${notice}`]: about });
};
/** Twitch tells nobody but them of a follow. */
When("{who} follows {who}", (_: World, who: Person, whose: Person) => expect(who.id).not.toBe(whose.id));
When("{who} subscribes to {who}", (world: World, who: Person, whose: Person) =>
  there(world, who, whose, "sub", { sub_tier: "1000", is_prime: false, duration_months: 1 }),
);
When("{who} raids {who}", (world: World, who: Person, whose: Person) =>
  there(world, who, whose, "raid", { user_id: who.id, user_login: who.login, user_name: who.name, viewer_count: 42 }),
);
When("my shared chat ends", (world: World) => world.onTwitch.shares([]));

/** From the page she has open in her browser, which ShowSteward does for her on Twitch. */
When("{who} presses {string} on {who}'s message in my mod view", async (world: World, by: Person, choice: string, who: Person) => {
  if (!world.mods.pages(by).length) await world.mods.opens(by);
  // What was said since is there a second later at most.
  await world.time.advance(PACE_MS);
  (await world.mods.pressesMessageOf(by, who)).press(choice);
  await world.time.settle();
});
