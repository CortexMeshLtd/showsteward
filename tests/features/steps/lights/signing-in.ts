/** My Home Assistant: its address, its own certificate, and signing in on its own page in my browser. */
import { expect } from "vitest";
import type { HaCertificate } from "../../../../packages/protocol/src/index.js";
import type { FakeHomeAssistant } from "../../../../packages/core/src/home-assistant/testing.js";
import { OWN_CERTS } from "../../run/sites-cert.js";
import { at, Given, justBefore, Then, When } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const Core = at("core");

/** What its page has in hand between one press and the next: the address I chose, and a certificate shown there. */
interface Page {
  chosen: string | null;
  offer: { address: string; typed: string; certificate: HaCertificate } | null;
}
const pages = new WeakMap<World, Page>();
const pageOf = (world: World): Page => {
  const page = pages.get(world) ?? { chosen: null, offer: null };
  pages.set(world, page);
  return page;
};
const state = async (world: World) => (await world.client()).request("homeAssistant.get", {});

export async function looksForHome(world: World): Promise<unknown> {
  const answer = await (await world.client()).request("homeAssistant.find", {});
  await world.time.sees(async () => expect((await state(world)).finding.phase).toBe("done"));
  return answer;
}

// ------------------------------------------------------------ its address, and what its page does with it

/** "Next", as ha-page.tsx has it: the one in use is moved to first, and anything else is looked at. */
export async function nextTo(world: World, address: string): Promise<{ reason?: string | null; message?: string }> {
  const page = pageOf(world);
  const client = await world.client();
  Object.assign(page, { offer: null, chosen: null });
  const refused = (result: { reason: string | null; address?: string | null; certificate: HaCertificate | null }) => {
    if (!result.certificate) return { reason: result.reason };
    page.offer = { address: result.address ?? address, typed: address, certificate: result.certificate };
    return {};
  };
  if ((await state(world)).auth) {
    const moved = await client.request("homeAssistant.moveTo", { address });
    if (!moved.ok) return refused(moved);
    if (moved.same) return { message: "You're still signed in." };
  }
  const result = await client.request("homeAssistant.check", { address });
  if (!result.ok) return refused(result);
  page.chosen = result.address ?? address;
  return {};
}
/** "Trust this certificate", of the one shown. One that has changed since is shown in its place. */
export async function trusts(world: World): Promise<unknown> {
  const page = pageOf(world);
  // Where the story hasn't said that I looked, I have: this is the button under what I was shown.
  if (!page.offer) await nextTo(world, await world.lights.myHomeAt());
  const { offer } = page;
  if (!offer) throw new Error("I am shown no certificate to trust");
  const { address, typed, certificate } = offer;
  const result = await (await world.client()).request("homeAssistant.trust", { address, fingerprint: certificate.fingerprint });
  if (!result.ok) {
    page.offer = result.certificate ? { ...offer, certificate: result.certificate } : null;
    return { reason: result.reason };
  }
  return nextTo(world, typed);
}
/** "Don't trust it", and "Keep the one I have". */
export const leaves = (world: World): void => void Object.assign(pageOf(world), { offer: null, chosen: null });
export const isShown = (world: World): boolean => pageOf(world).offer !== null;

/** "Sign in with Home Assistant", "Sign in again" and "Open the page again". */
export async function opensSignIn(world: World): Promise<unknown> {
  const page = pageOf(world);
  const { address, signingIn } = await state(world);
  const to = page.chosen ?? signingIn?.address ?? address;
  if (to === null) throw new Error("I have chosen no Home Assistant to sign in to");
  const { url, reason } = await (await world.client()).request("homeAssistant.signIn", { address: to });
  if (url === null) return { reason };
  world.computer.opened.push(url);
  return {};
}
alsoTold(async (world) => (world.part === "lights" && world.isRunning ? [(await state(world)).signInProblem] : []));

async function isConnected(world: World, user?: string): Promise<void> {
  await world.time.sees(async () => {
    const { health, auth } = await state(world);
    expect({ health, user: auth?.user }).toEqual({ health: "connected", user: user ?? auth?.user });
  });
}
async function isNot(world: World): Promise<void> {
  // Longer than a sign-in takes to come back.
  await world.time.advance(2_000);
  expect((await state(world)).auth).toBeNull();
}
Given("Home Assistant is connected", (world: World) => world.lights.signsIn());
Given("Home Assistant is connected as {string}", (world: World, user: string) => world.lights.signsIn(user));
Then("Home Assistant is connected as {string}", isConnected);
Given("Home Assistant isn't connected", async (world: World) => expect((await state(world)).auth).toBeNull());
Then("Home Assistant isn't connected", isNot);

// ------------------------------------------------------------ in my browser

/** The oldest first. */
const signInPages = (world: World): string[] => world.computer.opened.filter((url) => url.includes("/auth/authorize"));
/** On its page, which is the one that opened last. */
async function signsInAs(world: World, name: string, url: string | undefined): Promise<void> {
  if (url === undefined) throw new Error("No sign-in page of Home Assistant's has opened");
  const { lights } = world;
  const at = new URL(url).origin;
  const home = [...lights.homes].find(([address]) => address === at)?.[1];
  if (!home) throw new Error(`There is no Home Assistant at ${at}`);
  home.user = name;
  const before = home.signIns().length;
  await lights.browser(url);
  if (home.signIns().length > before) lights.home = home;
}
When("I sign in to Home Assistant as {string}", (world: World, name: string) => signsInAs(world, name, signInPages(world).at(-1)));
When("I sign in to Home Assistant on the page that opened first", (world: World) => signsInAs(world, "Sam", signInPages(world)[0]));
Then("my browser says {string}", (world: World, words: string) => expect(world.lights.browserSays.replaceAll("&#39;", "'")).toContain(words));
Core.Then("{string} opens in my browser", async (world: World, name: string) => {
  if (name !== "Home Assistant's own sign-in page") throw new Error(`Say what "${name}" is, in steps/lights/signing-in.ts`);
  await world.time.settle();
  expect(signInPages(world).map((url) => new URL(url).origin)).toEqual([await world.lights.myHomeAt()]);
});
Then("nothing opens in my browser", async (world: World) => {
  await world.time.settle();
  expect(world.computer.opened).toEqual([]);
});
Given("ShowSteward waits for me to sign in to Home Assistant", async (world: World) => {
  const address = await world.lights.myHomeAt();
  await world.lights.homeAt(address);
  await world.does(() => nextTo(world, address));
  await world.does(() => opensSignIn(world));
  await waits(world);
});
const waits = async (world: World): Promise<void> => {
  await world.time.settle();
  expect((await state(world)).signingIn).not.toBeNull();
};
Then("ShowSteward waits for me to sign in to Home Assistant", waits);

// ------------------------------------------------------------ where it is

Given("my Home Assistant's address is {string}", async (world: World, address: string) => {
  const { lights } = world;
  // Where a story has it connected already, it was here: LightsWorld.myHomeAt reads this sentence.
  if (!(await state(world)).auth) await lights.homeAt(address);
  expect(await lights.myHomeAt()).toBe(address);
});
Then("my Home Assistant's address is {string}", async (world: World, address: string) => {
  await world.time.settle();
  expect((await state(world)).address).toBe(address);
});
const WHOSE: Record<string, (world: World, address: string) => Promise<void>> = {
  "the same Home Assistant": async ({ lights }, address) => lights.isAt(address, lights.home!, await lights.home!.serveAlso()),
  "another Home Assistant": async ({ lights }, address) => void (await lights.homeAt(address)),
};
Given("{string} is {string}", async (world: World, address: string, whose: string) => {
  const is = WHOSE[whose];
  if (!is) throw new Error(`What is at "${address}" is one of these: ${Object.keys(WHOSE).join(" · ")}`);
  await is(world, address);
});
/** The way in ShowSteward has, and what that way in gives it: neither has come to the one at this address since I last did something. */
const askedBefore = new WeakMap<World, Map<FakeHomeAssistant, number>>();
const wayIn = (home: FakeHomeAssistant): number => home.asked().filter((one) => one.with !== "code").length;
Then("my sign-in isn't sent to {string}", async (world: World, address: string) => {
  await world.time.advance(2_000);
  const home = world.lights.homes.get(address);
  if (!home) throw new Error(`There is no Home Assistant at ${address}`);
  // The same one as the one in use is asked at its own address meanwhile: that isn't about this one.
  const before = askedBefore.get(world)?.get(home) ?? 0;
  expect({ [address]: wayIn(home) - before }).toEqual({ [address]: 0 });
});
/** From here on. */
const marksWayIn = (world: World): void => {
  askedBefore.set(world, new Map([...world.lights.homes.values()].map((home) => [home, wayIn(home)])));
};
justBefore(/^I connect to "https?:/, marksWayIn);

// ------------------------------------------------------------ its own certificate

/** By how its fingerprint begins. */
const ownCalled = (begins: string): (typeof OWN_CERTS)["AB:12"] | (typeof OWN_CERTS)["CD:34"] => {
  if (!(begins in OWN_CERTS)) throw new Error(`A certificate of its own is one of these: ${Object.keys(OWN_CERTS).join(" · ")}`);
  return OWN_CERTS[begins as keyof typeof OWN_CERTS];
};
When("Home Assistant's own certificate is {string}", async (world: World, begins: string) => {
  const { lights } = world;
  lights.ownCertificate = ownCalled(begins);
  const address = await lights.myHomeAt();
  marksWayIn(world);
  const home = await lights.homeAt(address);
  home.useCertificate(lights.ownCertificate);
  lights.home ??= home;
  if (!(await state(world)).auth) return;
  // It lost the one it had, and has been there again.
  const comesBack = ["connected", "checking", "not-answering"];
  await world.time.sees(async () => expect(comesBack).not.toContain((await state(world)).health), 250, 30_000);
});
When("Home Assistant's own certificate ends", async (world: World) => {
  (await world.lights.homeAt(await world.lights.myHomeAt())).useCertificate("endedOther");
});
Given(
  "{string} has a certificate of its own making",
  async (world: World, address: string) => void (await world.lights.homeAt(address, { certificate: "home" })),
);
Core.Then("I am shown the certificate {string}", async (world: World, begins: string) => {
  await world.time.settle();
  expect(pageOf(world).offer?.certificate.fingerprint).toBe(ownCalled(begins).fingerprint);
});
Core.Then("I am shown no certificate", async (world: World) => {
  await world.time.settle();
  expect(pageOf(world).offer).toBeNull();
});

// ------------------------------------------------------------ away and back

const mine = (world: World): FakeHomeAssistant => {
  const { home } = world.lights;
  if (!home) throw new Error("I have no Home Assistant");
  return home;
};
/** One that has another address as well is still there: nobody gets to it by the one my rules use. */
When("Home Assistant can't be reached", async (world: World) => {
  const { lights } = world;
  const home = mine(world);
  if ([...lights.homes.values()].filter((one) => one === home).length < 2) return void (home.down = true);
  lights.around.takesAway(await lights.myHomeAt());
  home.dropSessions();
});
When("Home Assistant answers again", (world: World) => void (mine(world).down = false));
When("Home Assistant refuses, as {string}", (world: World, words: string) => void (mine(world).refuses = words));
Given("Home Assistant ends a sign-in that isn't used for {int} days", (world: World, days: number) => {
  mine(world).unusedFor = days * 24 * 60 * 60_000;
});
/** On my profile's Security tab. */
When("Home Assistant no longer accepts ShowSteward", async (world: World) => {
  mine(world).endSignIns();
  await world.time.settle();
});
When("I disconnect Home Assistant", (world: World) => world.does((client) => client.request("homeAssistant.disconnect", {})));
for (const [words, there] of [
  ["lists", true],
  ["doesn't list", false],
] as const)
  Then(`my profile's Security tab in Home Assistant ${words} ShowSteward`, async (world: World) => {
    // It may still be asked to end it.
    await world.time.advance(5_000);
    expect(mine(world).signIns().length > 0).toBe(there);
  });
