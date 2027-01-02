/** Connecting my channel in Discord, and what is posted there: my clips, my schedule, and the recap of a stream. */
import { expect } from "vitest";
import type { FakePost } from "../../../../packages/core/src/discord/testing.js";
import { personCalled } from "../../run/people.js";
import { previews } from "../../run/previews.js";
import { actionStep } from "../../run/rules-world.js";
import { secretsAre } from "../../run/secrets.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { inAPost } from "../shared/discord.js";
import { raids } from "../shared/support.js";

const Core = at("core");
const Page = at("screen");
const SECOND = 1_000;
const MINUTE = 60_000;

/** How a post looks in Discord, on the page where I write its words. */
previews.push(async (world, words) => {
  const { page } = world.windows.front();
  const all = page.locator(".dsc-msg-text").filter({ visible: true });
  if ((await all.count()) === 0) return false;
  // Where I type them it has one of its own, over the page's.
  const typing = page.locator("dialog:modal .dsc-msg-text").filter({ visible: true });
  const post = (await typing.count()) > 0 ? typing : all;
  // It is drawn a moment after the last letter.
  await world.moment();
  expect((await post.innerText()).trim()).toBe(words);
  return true;
});

// ------------------------------------------------------------ connecting it

const ADDRESSES: Record<string, (world: World) => string> = {
  "a YouTube video": () => "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  "a webhook that was deleted": ({ discord: { it } }) => {
    const { id, address } = it.addWebhook("Gone");
    it.deleteWebhook(id);
    return address;
  },
  "a webhook, while I am offline": (world) => {
    world.discord.it.away = true;
    return world.discord.makeWebhook().address;
  },
  "my webhook": (world) => world.discord.makeWebhook().address,
  "another webhook": (world) => world.discord.makeWebhook("Another").address,
};
Core.When("I connect Discord with the address of {string}", (world: World, what: string) => {
  const address = ADDRESSES[what];
  if (!address) throw new Error(`Say what the address of "${what}" is, in steps/show/discord.ts`);
  return world.does((client) => client.request("discord.connect", { address: address(world) }));
});
/** Whoever has the address can post in my channel: all of it, and the part of it that nobody could guess. */
secretsAre(({ discord: { mine } }, words) =>
  Promise.resolve(words === "my webhook's address" ? [mine?.address ?? ""] : words === "my webhook's secret" ? [mine?.token ?? ""] : null),
);
Page.When("I type my webhook's address in {string}", async (world: World, box: string) => world.windows.front().type(world.discord.makeWebhook().address, box));
Page.Then("the page shows only the last 4 letters of my webhook's address", async (world: World) => {
  const { token } = world.discord.mine!;
  const shown = await world.windows.front().page.locator("body").innerText();
  expect(shown).toContain(`…${token.slice(-4)}`);
  expect(shown).not.toContain(token.slice(-5));
});
Given("Discord is told when I go live", async (world: World) => {
  await world.discord.isConnected();
  await (await world.client()).request("discord.save", { post: { post: "live", on: true } });
});

// ------------------------------------------------------------ clips

const CLIP = "Make a clip";
const MADE_BY: Record<string, (world: World) => Promise<unknown>> = {
  "my deck button": (world) => world.decks.phone.press(CLIP),
  "my hotkey": (world) => world.decks.keyboard.press(CLIP),
  "my own !clip in chat": (world) => world.says(personCalled("me"), "!clip"),
  "a viewer's !clip in chat": (world) => world.says(personCalled("SubSam"), "!clip"),
  "a rule, when I get a raid": async (world) => {
    await world.rules.have("Clip the raid", { triggers: [{ event: "twitch.raid" }], steps: [actionStep("twitch.clip", {})] });
    await raids(world, personCalled("OtherStreamer"), 42);
  },
};
Core.When("a clip is made by {string}", async (world: World, how: string) => {
  const makes = MADE_BY[how];
  if (!makes) throw new Error(`Say how "${how}" makes a clip, in steps/show/discord.ts`);
  const before = world.onTwitch.clips.length;
  await makes(world);
  // Twitch takes a few seconds over one, and ShowSteward asks whether it is done.
  await world.time.advance(5 * SECOND);
  // A rehearsal makes none, which its story says.
  const { on } = await (await world.client()).request("rehearsal.get", {});
  expect(world.onTwitch.clips).toHaveLength(before + (on ? 0 : 1));
});

// ------------------------------------------------------------ the recap

const GAVE = /^(\S+) from (.+) each$/;
/** What has happened in it since it began, an hour or so ago. */
Core.Given("my stream so far has:", async (world: World, { rows }: Under) => {
  const said = new Map(rows.map(({ what = "", is = "" }) => [what, is]));
  const known = ["Length", "Category", "New followers", "Subs", "Donations"];
  expect([...said.keys()].filter((what) => !known.includes(what))).toEqual([]);
  const [, hours = "0", minutes = "0"] = /^(?:(\d+) hours? )?(\d+) minutes$/.exec(said.get("Length") ?? "0 minutes") ?? [];
  const length = (Number(hours) * 60 + Number(minutes)) * MINUTE;
  await world.changeChannel({ category: said.get("Category") ?? "" });
  await world.goLive(length - 10 * MINUTE);
  const ends = world.time.now() + 10 * MINUTE;
  for (let i = 1; i <= Number(said.get("New followers") ?? 0); i++) {
    const { id, login, name } = personCalled(`follower_${i}`);
    await world.happens("channel.follow", { user_id: id, user_login: login, user_name: name, followed_at: new Date(world.time.now()).toISOString() });
  }
  for (const name of said.get("Subs")?.split(", ") ?? []) {
    const { id, login } = personCalled(name);
    await world.happens("channel.subscribe", { user_id: id, user_login: login, user_name: name, tier: "1000", is_gift: false, is_free_trial: false });
  }
  const [, amount = "", names = ""] = GAVE.exec(said.get("Donations") ?? "") ?? [];
  if (said.has("Donations")) expect(amount).toMatch(/^£\d+\.\d\d$/);
  for (const name of names.split(/, | and /).filter(Boolean))
    await world.donations.pays("kofi", { name, money: { value: Number(amount.slice(1)), currency: "GBP" } });
  await world.time.advance(ends - world.time.now());
});
Core.When("my stream has just ended", async (world: World) => {
  // It began now: one that began before the last had ended would be the same stream.
  await world.goLive();
  await world.time.advance(MINUTE);
  await world.goOffline();
});
/** All of it, 10 minutes after it ended: until then the stream may come back. */
Core.When("the recap of my real stream is ready", async (world: World) => {
  await world.time.advance(world.offlineSince + 10 * MINUTE + SECOND - world.time.now());
  const { ready, live, recaps } = await (await world.client()).request("recaps.get", {});
  if (!ready) throw new Error(`It isn't ready. Live: ${live}; there are ${recaps.length}`);
});

const content = ({ body }: FakePost): string => body.content ?? "";
/** As it is read: what keeps a name from being a link can't be seen. */
const seen = (post: FakePost): string =>
  content(post)
    .replace(/\u200b/g, "")
    .replace(/\\([\\*_~`|<>[\]#-])/g, "$1");
inAPost("Length", (post, is) => (seen(post).includes(is) ? is : seen(post)));
inAPost("New followers", (post) => /(\d+|no) new followers?/.exec(seen(post))?.[1]);
inAPost("Thanks", (post) => /Thank you to (.+)!$/.exec(seen(post))?.[1]?.replace(/ and (?=[^ ]+$)/, ", "));
// Discord makes one of any address it finds whole.
inAPost("Links", (post, is) => {
  const address = is.replace(/^none to /, "");
  return content(post).includes(address) ? `one to ${address}` : is;
});
inAPost("Money", (post) => (/[£$€]|\d[.,]\d\d\b/.test(seen(post)) ? seen(post) : "not said"));

// ------------------------------------------------------------ my schedule

const STAMP = /<t:(\d+):F>/;
inAPost("When", (post, is) => {
  const said = seen(post);
  const [, at] = STAMP.exec(said) ?? [];
  if (!said.includes("every week")) return at ? "only that day" : said;
  if (!is.includes(" from ")) return "every week";
  return at ? `every week from ${new Date(Number(at) * SECOND).toLocaleDateString("en-GB", { weekday: "long", timeZone: "Europe/London" })}` : said;
});
inAPost("Time", (post) => (STAMP.test(content(post)) ? "shown in each reader's own time" : `not said in "${seen(post)}"`));

// ------------------------------------------------------------ connected, and what became of it

Given("I have just connected Discord", (world: World) => world.discord.isConnected());
/** ShowSteward hears of it with the next post. */
Given("my webhook was deleted in Discord", async (world: World) => {
  const { discord } = world;
  await discord.isConnected();
  discord.it.deleteWebhook(discord.mine!.id);
  const { ok } = await world.time.during((await world.client()).request("discord.test", {}));
  expect(ok).toBe(false);
});
