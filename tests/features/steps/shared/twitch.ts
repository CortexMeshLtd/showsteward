/** My Twitch account: being signed in, what I have allowed, Twitch away, slow or refusing, and what it is sent (run/twitch-world.ts). */
import { expect } from "vitest";
import type { Person } from "../../run/people.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

Given("I am signed in to Twitch", (world: World) => world.onTwitch.isSignedIn());
Given("I am signed in to Twitch as {string}", (world: World, name: string) => world.onTwitch.isSignedIn(name));
Given("I sign/signed in to Twitch as {string}", (world: World, name: string) => world.onTwitch.isSignedIn(name));
Given("I am not signed in to Twitch", (world: World) => world.onTwitch.isSignedOut());
Then("I am signed in to Twitch", async (world: World) => expect(await world.onTwitch.signedInAs()).toBe(world.onTwitch.me.name));
Then("I am signed in to Twitch as {string}", async (world: World, name: string) => expect(await world.onTwitch.signedInAs()).toBe(name));
Then("I am not signed in to Twitch", async (world: World) => expect(await world.onTwitch.signedInAs()).toBeNull());
When("I connect/connected my bot account {string}", (world: World, name: string) => world.onTwitch.connectBot(name));
When("I sign/signed in to Twitch as {string}", (world: World, name: string) => world.onTwitch.signIn(name));
When("I disconnect/disconnected Twitch", (world: World) => world.onTwitch.signOut());

Given("Twitch has not let ShowSteward {string}", (world: World, permission: string) => world.onTwitch.hasNotLet(permission));
When("I let ShowSteward {string} on Twitch", (world: World, permission: string) => world.onTwitch.lets(permission));

Given("{who} is a subscriber", (world: World, who: Person) => void world.onTwitch.of(who).badges.add("subscriber"));
for (const Is of [Given, When]) Is("Twitch no longer lets ShowSteward {string}", (world: World, permission: string) => world.onTwitch.hasNotLet(permission));
/** As when I change my password there, or take ShowSteward off my account. */
When("Twitch ends ShowSteward's sign-in", (world: World) => world.onTwitch.endsSignIn());

for (const Is of [Given, When]) {
  Is("Twitch can't be reached", (world: World) => world.onTwitch.isAway());
  Is("Twitch doesn't answer", (world: World) => world.onTwitch.answersNever(false));
}
/** Until the next thing it does or that happens there. */
When("Twitch takes a while to answer", async (world: World) => {
  await world.core();
  world.onTwitch.isSlow(true);
});
When("Twitch does as it is asked, but doesn't answer", (world: World) => world.onTwitch.answersNever(true));
When("Twitch refuses, as {string}", (world: World, why: string) => world.onTwitch.refuses(why));
When("Twitch answers again", (world: World) => world.onTwitch.answersAgain());

// ------------------------------------------------------------ what Twitch is sent, since the last When

const settled = async (world: World): Promise<{ what: string; is: string[] }[][]> => {
  await world.core();
  await world.time.settle();
  return world.onTwitch.sentSince.map(({ rows }) => rows.map(({ what, is }) => ({ what, is: [is].flat() })));
};
Then("Twitch is sent:", async (world: World, { rows }: Under) => {
  const sent = await settled(world);
  const now = rows.map(({ what = "", is }) => {
    const all = sent.flat().filter((one) => one.what === what);
    if (all.length === 0 && is === "") return { what, is };
    if (all.length === 0) return { what, is: `nothing. It was sent: ${JSON.stringify(sent.map((one) => one.map((row) => `${row.what}: ${row.is[0]}`)))}` };
    // Once for each time the scenario says it, and no more.
    if (all.length !== rows.filter((row) => row.what === what).length) return { what, is: all.map((one) => one.is[0]).join(" · ") };
    return is === undefined ? { what } : { what, is: all.some((one) => one.is.includes(is)) ? is : all.map((one) => one.is[0]).join(" · ") };
  });
  const said = (all: { what?: string; is?: string }[]): string => all.map(({ what = "", is = "" }) => `${what}: ${is}`).join("\n  ");
  if (said(now) !== said(rows)) throw new Error(`It was sent:\n  ${said(now)}\nnot:\n  ${said(rows)}`);
  const more = sent.filter((one) => !one.some(({ what }) => rows.some((row) => row.what === what)));
  if (more.length > 0)
    throw new Error(
      `It was also sent this, which the scenario says nothing of:\n  ${more.map((one) => said(one.map(({ what, is }) => ({ what, is: is[0]! })))).join("\n  ")}`,
    );
});
const times = async (world: World, what: string): Promise<number> => (await settled(world)).flat().filter((one) => one.what === what).length;
/** Longer than anything that is sent straight away takes. */
const A_WHILE = 1_000;
/** As long as ShowSteward takes to give up on a silent Twitch and try again; and no more of them after that. */
Then("Twitch is sent {string} {int} time(s)", async (world: World, what: string, count: number) => {
  const now = async (): Promise<void> => expect({ what, times: await times(world, what) }).toEqual({ what, times: count });
  await world.time.sees(now, 1_000, 60_000);
  await world.time.advance(A_WHILE);
  await now();
});
Then("Twitch isn't sent {string}", async (world: World, what: string) => {
  await world.core();
  await world.time.advance(A_WHILE);
  expect({ what, times: await times(world, what) }).toEqual({ what, times: 0 });
});
Then("nothing is sent to Twitch", async (world: World) => {
  await world.core();
  await world.time.advance(A_WHILE);
  expect((await settled(world)).map((rows) => rows.map(({ what, is }) => `${what}: ${is[0]}`))).toEqual([]);
  expect(world.onTwitch.polls, "how often it asked whether I had approved a code").toBe(0);
});

const ads = (world: World): number => world.onTwitch.sentSince.filter(({ request }) => request.startsWith("POST /helix/channels/commercial")).length;
Then("an ad runs", async (world: World) => {
  await world.time.settle();
  expect(ads(world)).toBe(1);
});
Then("no ad runs", async (world: World) => {
  await world.time.advance(A_WHILE);
  expect(ads(world)).toBe(0);
});
