/** My channel in Discord, and what ShowSteward posts there (run/discord-world.ts). */
import { expect } from "vitest";
import type { FakePost } from "../../../../packages/core/src/discord/testing.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { ME } from "../../run/people.js";

Given("Discord is connected", (world: World) => world.discord.isConnected());
const hook = async (world: World): Promise<unknown> => {
  await world.time.settle();
  return (await (await world.client()).request("discord.get", {})).hook;
};
Then("Discord is connected", async (world: World) => expect(await hook(world)).not.toBeNull());
for (const Is of [Given, Then]) Is("Discord isn't connected", async (world: World) => expect(await hook(world)).toBeNull());
When("Discord can't be reached", (world: World) => void (world.discord.it.away = true));
/** It takes what it is sent, and says nothing of it. */
When("Discord doesn't answer", (world: World) => void (world.discord.it.silent = true));
When("Discord refuses, as {string}", (world: World, why: string) => {
  const status = Number(/^error (\d{3})$/.exec(why)?.[1]);
  if (!status) throw new Error(`Say how Discord refuses with "${why}", in steps/shared/discord.ts`);
  world.discord.it.down = status;
});
When("Discord answers again", ({ discord: { it } }: World) => void Object.assign(it, { away: false, silent: false, down: false }));
When("my webhook is deleted in Discord", (world: World) => world.discord.it.deleteWebhook(world.discord.mine!.id));
When("I connect/connected Discord with the webhook {string}", (world: World, name: string) => world.discord.isConnected(name));
When("I disconnect/disconnected Discord", (world: World) => world.does((client) => client.request("discord.disconnect", {})));

/** What stands before the words of a post that pings somebody. */
const PING = /^(@everyone|@here|<@&\d+>) /;
/** As it is read in Discord: what is escaped is a plain character there, and what keeps a name from being a link can't be seen. */
const read = (text: string): string => text.replace(/\u200b/g, "").replace(/\\([\\*_~`|<>[\]#-])/g, "$1");
const words = ({ body }: FakePost): string => read((body.content ?? "").replace(pings({ body } as FakePost) === "nobody" ? /^$/ : PING, ""));
/** Only what Discord is let do pings anybody, whatever the words say. */
function pings({ body: { content = "", allowed_mentions: allowed } }: FakePost): string {
  const [, before] = PING.exec(content) ?? [];
  // Left out, Discord pings whoever is named in it.
  if (!allowed) return `whoever is in "${content}"`;
  const role = /^<@&(\d+)>$/.exec(before ?? "")?.[1];
  if (role !== undefined && allowed.roles?.includes(role)) return "people with the role";
  // Let ping at all, everyone named anywhere in it is.
  if (/@everyone/.test(content) && allowed.parse?.includes("everyone")) return "everyone";
  if (before === "@here" && allowed.parse?.includes("everyone")) return "everyone online";
  return (allowed.parse?.length ?? 0) + (allowed.roles?.length ?? 0) + (allowed.users?.length ?? 0) === 0 ? "nobody" : `somebody in "${content}"`;
}
const field = ({ body }: FakePost, name: string): string | undefined => {
  const value = body.embeds?.[0]?.fields?.find((one) => one.name === name)?.value;
  return value === undefined ? undefined : read(value);
};
const LINKS: Readonly<Record<string, RegExp>> = {
  "my channel on Twitch": new RegExp(`^https://www\\.twitch\\.tv/${ME.login}$`),
  "the clip": /^https:\/\/clips\.twitch\.tv\/\S+$/,
};
const linksOf = ({ body }: FakePost): string[] => [
  ...(body.embeds?.[0]?.url ? [body.embeds[0].url] : []),
  ...((body.content ?? "").match(/https?:\/\/[^\s\u200b]+/g) ?? []),
];

/** What a post has, by what the scenarios call it: that it is `is`, or what it is instead. */
type Has = (post: FakePost, is: string) => string | undefined;
const inWords: Has = (post, is) => (words(post).includes(is) ? is : words(post));
const HAS: Record<string, Has> = {
  Message: (post) => words(post),
  Words: inWords,
  Title: (post, is) => (post.body.embeds?.[0]?.title === undefined ? inWords(post, is) : read(post.body.embeds[0].title)),
  Category: (post, is) => field(post, "Playing") ?? inWords(post, is),
  Link: (post, is) => {
    const wanted = LINKS[is];
    if (!wanted) throw new Error(`Say what link "${is}" is, in steps/shared/discord.ts`);
    return linksOf(post).some((link) => wanted.test(link)) ? is : linksOf(post).join(" · ");
  },
  Picture: (post) => (post.body.embeds?.[0]?.image?.url.includes(`live_user_${ME.login}`) ? "my stream" : (post.body.embeds?.[0]?.image?.url ?? "none")),
  Pings: (post, is) => {
    const who = pings(post);
    if (who === "people with the role" && is.startsWith(`${who} `)) return is;
    return who.toLowerCase() === is.toLowerCase() ? is : who;
  },
};
/** A part's own: "When" of a change to my schedule. */
export const inAPost = (what: string, has: Has): void => void (HAS[what] = has);

/** The one that has come since the last that was read. */
Then("Discord is sent:", async (world: World, { rows }: Under) => {
  // It goes in a turn of its own.
  await world.time.advance(100);
  const posts = world.discord.arrived();
  if (posts.length !== 1) throw new Error(`${posts.length} posts have come: ${posts.map(({ body }) => body.content).join(" · ") || "nothing"}`);
  const now = rows.map(({ what = "", is = "" }) => {
    const has = HAS[what];
    if (!has) throw new Error(`Say what "${what}" of a post is, with inAPost (steps/shared/discord.ts)`);
    return `${what}: ${has(posts[0]!, is)}`;
  });
  // As text, so that a failure says what was sent.
  expect(now.join("\n")).toBe(rows.map(({ what, is }) => `${what}: ${is}`).join("\n"));
});
Then("nothing is sent to Discord", async (world: World) => {
  // Longer than a post takes, and no longer than one waits to be tried again.
  await world.time.advance(1_000);
  expect(world.discord.arrived().map(({ body }) => body.content)).toEqual([]);
});
/** A name or a message of a viewer's is only words: each mark that would make it bold is escaped, and no address is whole. */
Then("Discord shows it as typed, with nothing bold and no link", (world: World) => {
  const { content = "", embeds = [] } = world.discord.posts().at(-1)!.body;
  const bare = content.replace(/\\[\\*_~`|<>[\]#-]/g, "");
  const seen = [...(bare.match(/[*_~`|<>[\]]/g) ?? []), ...(content.match(/https?:\/\/[^\s\u200b]+/g) ?? []), ...embeds.map(({ title = "a card" }) => title)];
  if (seen.length > 0) throw new Error(`In "${content}", Discord makes something of: ${seen.join(" ")}`);
});
Then("Discord has {int} post(s) from me", async (world: World, count: number) => {
  // Longer than a post takes.
  await world.time.advance(1_000);
  world.discord.arrived();
  expect(world.discord.posts().map(words)).toHaveLength(count);
});
