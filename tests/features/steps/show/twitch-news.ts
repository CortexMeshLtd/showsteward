/** What Twitch tells of: gifts in whichever order it likes, milestones viewers share, what moderators do, and what I change on its own site. */
import { expect } from "vitest";
import { ME, personCalled, type Person } from "../../run/people.js";
import { at, Given, When, type Under } from "../../run/steps.js";
import { says } from "../../run/seeing.js";
import type { World } from "../../run/world.js";
import { activity } from "../shared/told.js";
import { chatNotice, cheers, giftIsTold, gifts, isGiven, nobody, withoutName } from "../shared/support.js";
import { msOf } from "../shared/words.js";

const { Then } = at("core");

// ------------------------------------------------------------ gifts, one thing at a time

/** Nobody a story names. */
const viewers = (world: World, count: number): Person[] => {
  const from = given.get(world) ?? 0;
  given.set(world, from + count);
  return Array.from({ length: count }, (_, i) => ({ id: `7${from + i}`, login: `viewer_${from + i}`, name: `Viewer_${from + i}`, badges: [] }));
};
const given = new WeakMap<World, number>();
When("Twitch says, in this order:", async (world: World, { rows }: Under) => {
  for (const { what = "", "how far apart": apart = "" } of rows) {
    const each = apart === "" || apart === "at once" ? 0 : msOf(apart);
    const [, who, count] = /^(\w+) gifts (\d+) subs?$/.exec(what) ?? [];
    const got = /^(\w+) gets a gifted sub$/.exec(what)?.[1];
    const many = /^(\d+) viewers get a gifted sub$/.exec(what)?.[1];
    if (who) await giftIsTold(world, personCalled(who), Number(count));
    else if (got) await isGiven(world, personCalled(got));
    else if (many)
      for (const one of viewers(world, Number(many))) {
        if (each > 0) await world.time.advance(each);
        await isGiven(world, one);
      }
    else throw new Error(`Say what "${what}" is, in steps/show/twitch-news.ts`);
  }
});

When("an anonymous viewer cheers {int} bits", (world: World, bits: number) => cheers(world, nobody, bits));
When("an anonymous viewer gifts {int} subs", async (world: World, count: number) => {
  const who = personCalled("Kettle_Kat");
  withoutName(world, who);
  await gifts(world, who, count);
});

// ------------------------------------------------------------ what viewers share

When("{who} keeps a gifted sub going", (world: World, who: Person) =>
  chatNotice(world, who, "gift_paid_upgrade", { gift_paid_upgrade: { gifter_is_anonymous: true, gifter_user_id: null, gifter_user_name: null } }),
);
When("{who} turns a Prime sub into a paid one", (world: World, who: Person) =>
  chatNotice(world, who, "prime_paid_upgrade", { prime_paid_upgrade: { sub_tier: "1000" } }),
);
When("{who} shares being a mod for {int} month(s)", (world: World, who: Person, months: number) =>
  chatNotice(world, who, "modiversary", { modiversary: { months } }),
);
When("{who} shares a bits badge of {int}", (world: World, who: Person, tier: number) =>
  chatNotice(world, who, "bits_badge_tier", { bits_badge_tier: { tier } }),
);
Given("nothing has happened yet", async (world: World) => {
  const all = await activity(world);
  if (all.length > 0) throw new Error(`Activity has: ${all.join(" / ")}`);
});

// ------------------------------------------------------------ what moderators do

When("{who} times {who} out for {time}", async (world: World, by: Person, who: Person, ms: number) => {
  await world.client();
  world.onTwitch.outs(who, ms / 1_000, by);
  await world.time.settle();
});
/** Each a line of its own, somebody's who had just said it. */
When("{who} deletes {int} messages", async (world: World, _by: Person, count: number) => {
  for (let i = 0; i < count; i++) {
    const who = personCalled("Rookwood");
    world.onTwitch.isSaying(who, `line ${i}`);
    await world.onTwitch.isDeleted(world.onTwitch.spoken.at(-1)!);
  }
});
Then("Activity lists the newest {int} things moderators did", async (world: World, count: number) => {
  const all = (await activity(world)).filter((line) => line === "A message from Rookwood was deleted");
  if (all.length !== count) throw new Error(`It lists ${all.length} of them`);
});

// ------------------------------------------------------------ my channel, and others

When("I change {string} to {string} on Twitch's own site", (world: World, what: string, to: string) => {
  if (what === "Title") return world.changeChannel({ title: to });
  if (what === "Category") return world.changeChannel({ category: to });
  if (what === "Language") return world.changeChannel({});
  throw new Error(`Say what "${what}" of my channel is, in steps/show/twitch-news.ts`);
});
When("Twitch says once that I am not live", (world: World) => {
  world.onTwitch.saysOnce.set("/helix/streams", {
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: [], pagination: {} }),
  });
});
/** Which of the two of "Title and category" it won't have. */
When("Twitch refuses the new {string}", (world: World, what: string) => {
  if (what === "title") return world.onTwitch.takesNext("PATCH /helix/channels", "refuses");
  if (what !== "category") throw new Error(`Say what "${what}" of my channel is, in steps/show/twitch-news.ts`);
  world.onTwitch.saysOnce.set("/helix/search/categories", {
    status: 400,
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ error: "Bad Request", status: 400, message: "No." }),
  });
});
When("{who} says {string} in chat, with a title of {int} characters", (world: World, who: Person, command: string, many: number) =>
  world.says(who, `${command} ${"a".repeat(many)}`),
);
Then("my title is {int} characters long", async (world: World, many: number) => {
  await world.time.settle();
  expect(world.stats.state.title).toHaveLength(many);
});
/** The name tag of who set an animation off: the page has one box for it, in that corner (packages/protocol/src/look-kinds/name-tag.ts). */
Then("viewers see {string} at the bottom left", (world: World, words: string) => {
  const tags = world.overlay.called("Name tag");
  if (!tags.some((one) => says(one.words, words))) throw new Error(`No name tag says "${words}". On stream now:\n  ${world.overlay.inWords()}`);
});
When("{who} shouts me out", (world: World, { id, login, name }: Person) =>
  world.happens("channel.shoutout.receive", {
    broadcaster_user_id: ME.id,
    from_broadcaster_user_id: id,
    from_broadcaster_user_login: login,
    from_broadcaster_user_name: name,
    viewer_count: 860,
    started_at: new Date(world.time.now()).toISOString(),
  }),
);
When("my category is emptied", (world: World) => world.changeChannel({ category: "" }));
/** Where a word goes that I press beside the lines: the one the keyboard was in, and is in again. */
at("screen").Then("the words {string} are in the line I was typing", async (world: World, words: string) => {
  const now = await world.windows
    .front()
    .page.evaluate(() => (globalThis as unknown as { document: { activeElement: { value?: string } | null } }).document.activeElement?.value ?? null);
  expect(now).toContain(words);
});
