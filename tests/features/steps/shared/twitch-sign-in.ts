/** Signing in to Twitch from the first press to the answer: what it asks me to allow, and what I say on Twitch's own website. */
import { expect } from "vitest";
import { CORE_FEATURES, scopesFor, SLOT_FEATURES } from "../../../../packages/core/src/twitch-auth/scopes.js";
import { TWITCH_FEATURES, type TwitchAuthState, type TwitchFeature, type TwitchSlot } from "../../../../packages/protocol/src/index.js";
import { PERMISSION_ROWS, permissionRows } from "../../../../apps/desktop/src/renderer/connections/connections-format.js";
import { button, buttonWhile } from "../../run/by-name.js";
import { Given, Then, When } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const auth = async (world: World): Promise<TwitchAuthState> => (await world.client()).request("twitch.getAuth", {});

// ------------------------------------------------------------ the buttons (connections/twitch-page.tsx)

/** The code of the sign-in I asked for last, whether or not I went on with it. */
export const codeAsked = new WeakMap<World, string>();
export async function asks(world: World, slot: TwitchSlot, features?: readonly TwitchFeature[], switchAccount = false): Promise<void> {
  const client = await world.client();
  const { userCode } = await client.request("twitch.signIn", { slot, ...(features && { features: [...features] }), ...(switchAccount && { switchAccount }) });
  codeAsked.set(world, userCode);
}
for (const words of ["Connect Twitch", "Allow everything"]) button(words, (world) => asks(world, "broadcaster", TWITCH_FEATURES));
button("Connect with the basics only", (world) => asks(world, "broadcaster", []));
button("Use a different account", (world) => asks(world, "broadcaster", TWITCH_FEATURES, true));
/** On the Twitch page, beside each permission it hasn't. */
button("Ask now on …", async (world, permission) => {
  const row = permissionRows((await auth(world)).broadcaster).find(({ title }) => title === permission);
  if (row?.status !== "missing") throw new Error(`"${permission}" isn't one that can be asked for now`);
  return asks(world, "broadcaster", row.ask);
});
button("Connect bot account", (world) => asks(world, "bot"));
/** All of it at once, for a story that only needs it to be so. */
export async function connectsBot(world: World, name: string): Promise<void> {
  await asks(world, "bot");
  await world.onTwitch.answersTheCode("Authorise", name);
}
const waiting = async (world: World): Promise<TwitchSlot | null> => {
  const { broadcaster, bot } = await auth(world);
  return [broadcaster, bot].find(({ signIn }) => signIn)?.slot ?? null;
};
buttonWhile(
  "Cancel",
  async (world) => (await waiting(world)) !== null,
  async (world) => (await world.client()).request("twitch.cancelSignIn", { slot: (await waiting(world))! }),
);

// ------------------------------------------------------------ on Twitch's website

/** What came of it is said on the page: why a sign-in didn't finish. */
alsoTold(async (world) => {
  if (!world.isRunning || !world.story.some((line) => line.includes("Twitch's website") || line.includes('press "Connect'))) return [];
  const { broadcaster, bot } = await auth(world);
  return [broadcaster.reason, bot.reason];
});
/** Either of them ends what ShowSteward was let do; it isn't told. */
const ENDS_IT = ["Change password", "Disconnect"];
When("I press {string} on Twitch's website", (world: World, name: string) => {
  if (!ENDS_IT.includes(name)) return world.onTwitch.answersTheCode(name);
  world.twitch.revokeUser(world.onTwitch.me.id);
  world.onTwitch.isIn = false;
});
When("I press {string} on Twitch's website as {string}", (world: World, name: string, as: string) => world.onTwitch.answersTheCode(name, as));
Then("I am shown a code to approve", async (world: World) => {
  const { signIn } = (await auth(world)).broadcaster;
  expect(signIn).toMatchObject({
    userCode: expect.stringMatching(/^[A-Z0-9-]{8,}$/) as string,
    verificationUri: expect.stringContaining("twitch.tv/activate") as string,
  });
});

// ------------------------------------------------------------ what it asks me to allow

const EVERYTHING = scopesFor(SLOT_FEATURES.broadcaster);
const BASICS = scopesFor(CORE_FEATURES);
const WHAT: Record<string, readonly string[]> = {
  "everything ShowSteward can use": EVERYTHING,
  "chat, alerts and who is in chat": BASICS,
  "everything else ShowSteward can use": EVERYTHING.filter((scope) => !BASICS.includes(scope)),
  "sending chat messages": scopesFor(["chat-send"]),
};
Then("Twitch asked me {int} time(s) to allow {string}", (world: World, times: number, what: string) => {
  const scopes = WHAT[what];
  if (!scopes) throw new Error(`Say what "${what}" is, in steps/shared/twitch-sign-in.ts. There are: ${Object.keys(WHAT).join(" · ")}`);
  const all = [...scopes].sort();
  // Twitch is asked again for what it has let ShowSteward do already, so that it stays.
  const now = world.onTwitch.wantedSince.map(({ scopes: wanted, had }) =>
    (wanted.length === all.length ? wanted : wanted.filter((scope) => !had.includes(scope))).sort(),
  );
  expect(now).toEqual(Array.from({ length: times }, () => all));
});
Then("nothing in ShowSteward asks for a permission", async (world: World) => {
  await world.time.settle();
  const client = await world.client();
  const { broadcaster } = await auth(world);
  const { skipped } = await client.request("twitch.getConnection", {});
  expect({ missing: broadcaster.missing, asks: broadcaster.signIn, unheard: skipped.filter(({ feature }) => feature !== null) }).toEqual({
    missing: [],
    asks: null,
    unheard: [],
  });
});
Then("Twitch lets ShowSteward do everything but {string}", async (world: World, permission: string) =>
  expect(await world.onTwitch.granted()).toEqual(PERMISSION_ROWS.map(({ title }) => title).filter((title) => title !== permission)),
);
Given("Twitch is just renewing ShowSteward's sign-in", (world: World) => world.onTwitch.isRenewing());
Then("my bot account isn't connected", async (world: World) => expect((await auth(world)).bot).toMatchObject({ status: "signed-out", account: null }));

/** What my channel is to Twitch. */
const KINDS = { "a Partner": "partner", "an Affiliate": "affiliate", "neither an Affiliate nor a Partner": "" } as const;
Given("my channel on Twitch is {string}", (world: World, kind: string) => {
  if (!(kind in KINDS)) throw new Error(`A channel is ${Object.keys(KINDS).join(", ")}, and never "${kind}"`);
  world.onTwitch.type = KINDS[kind as keyof typeof KINDS];
});
Given("I signed in to Twitch on {string}", (world: World, day: string) => world.onTwitch.signedInOn(Date.parse(`${day} 12:00 UTC`)));

/** On the card that says Twitch can't be reached. */
buttonWhile(
  "Try now",
  async (world) => (await (await world.client()).request("twitch.getConnection", {})).state === "reconnecting",
  async (world) => (await world.client()).request("twitch.retry", {}),
);
