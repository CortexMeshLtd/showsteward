/** Gifts from my wishlist on Throne: what viewers buy, its picture on stream, what is no gift of mine, and that none of it counts as money. */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { dropDevelopmentVariables } from "../../../../apps/desktop/src/window/installed-environment.js";
import { alertLabel } from "../../../../apps/desktop/src/renderer/alerts/alerts-format.js";
import { moneyWords } from "../../../../apps/desktop/src/renderer/donations/donations-format.js";
import { servicesReadyFrom } from "../../../../packages/core/src/donations/service-environment.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import type { DonationProviderId, Recap } from "../../../../packages/protocol/src/index.js";
import type { Buys, Money, ThroneWay } from "../../run/donations-world.js";
import type { Person } from "../../run/people.js";
import { signedByAStranger } from "../../run/relay-half.js";
import { Given, shape, Then, When, type Under } from "../../run/steps.js";
import { ANOTHER_THRONE, itemOn, pictureOf, PICTURES_ARE, type ThroneBody } from "../../run/throne-site.js";
import type { World } from "../../run/world.js";
import { alertsIn, alsoReplays, type Alert } from "../shared/alerts.js";
import { longWords } from "../shared/overlay-looks.js";
import { playsWith } from "../shared/donations.js";
import { linked } from "./kofi.js";
import { barIs, hasBar } from "./goals.js";
// What a moderator sees of a gift.
import "../modview/page.js";

type Donor = { name: string };

// ------------------------------------------------------------ what viewers buy

const buys = (world: World, name: string, money: Money, service: DonationProviderId, what: Partial<Buys>, message?: string): Promise<void> =>
  world.donations.pays(service, { name, money, buys: { kind: "wishlist-gift", ...what }, ...(message === undefined ? {} : { message }) });
/** What something that is fully funded cost is never told: nobody has paid it. */
const ALL_OF_IT: Money = { value: 300, currency: "GBP" };
const NOBODY = "";

When("{donor} buys me {string} for {money} on {service}", (world: World, { name }: Donor, item: string, money: Money, service: DonationProviderId) =>
  buys(world, name, money, service, { item }),
);
When(
  "{donor} buys me {string} for {money} on {service}, with {string}",
  (world: World, { name }: Donor, item: string, money: Money, service: DonationProviderId, message: string) =>
    buys(world, name, money, service, { item }, message),
);
When(
  "{donor} buys me the surprise gift {string} for {money} on {service}",
  (world: World, { name }: Donor, item: string, money: Money, service: DonationProviderId) => buys(world, name, money, service, { item, isSurprise: true }),
);
When("{donor} puts {money} towards {string} on {service}", (world: World, { name }: Donor, money: Money, item: string, service: DonationProviderId) =>
  buys(world, name, money, service, { kind: "wishlist-chip-in", item }),
);
When(
  "{donor} puts {money} towards {string} on {service}, with {string}",
  (world: World, { name }: Donor, money: Money, item: string, service: DonationProviderId, message: string) =>
    buys(world, name, money, service, { kind: "wishlist-chip-in", item }, message),
);
/** Buy Me a Coffee says so with the payment itself. */
When(
  "{donor} puts {money} towards {string} on {service}, which pays for all of it",
  (world: World, { name }: Donor, money: Money, item: string, service: DonationProviderId) =>
    world.donations.pays(service, { name, money, buys: { kind: "wishlist-chip-in", item }, paysForAll: true }),
);
When("{string} is fully funded on {service}", (world: World, item: string, service: DonationProviderId) =>
  buys(world, NOBODY, ALL_OF_IT, service, { kind: "wishlist-funded", item }),
);
When("the surprise gift {string} is fully funded on {service}", (world: World, item: string, service: DonationProviderId) =>
  buys(world, NOBODY, ALL_OF_IT, service, { kind: "wishlist-funded", item, isSurprise: true }),
);
When(
  "somebody with a name of {int} letters buys me an item of {int} letters on {service}",
  (world: World, name: number, item: number, service: DonationProviderId) =>
    buys(world, longWords(world, `a name of ${name} letters`), { value: 9, currency: "GBP" }, service, {
      item: longWords(world, `an item of ${item} letters`),
    }),
);
When(
  "{donor} buys me {string} for {money} through my old {service} link",
  async (world: World, { name }: Donor, item: string, money: Money, service: DonationProviderId) => {
    const { had } = linked(world, service);
    if (had === "") throw new Error("I had no other link before");
    await world.donations.toThronesLink({ kind: "wishlist-gift", name, item, money }, { link: had });
  },
);

// ------------------------------------------------------------ what is no gift of mine

const DAY = 24 * 60 * 60_000;
const withData =
  (change: Record<string, unknown>, more: Partial<ThroneBody> = {}) =>
  (sent: ThroneBody): string =>
    JSON.stringify({ ...sent, ...more, data: { ...sent.data, ...change } });
/** Each but for one thing as a real one is. */
const NOT_MINE: Record<string, (world: World) => ThroneWay & { account?: typeof ANOTHER_THRONE }> = {
  "a pretend gift that Throne didn't sign": () => ({ signs: signedByAStranger }),
  "a real gift from Throne that is more than a day old": (world) => ({ at: world.time.now() - DAY - 1_000 }),
  "a real gift for another Throne account": () => ({ account: ANOTHER_THRONE }),
  "a real gift from Throne that says it was sent more than a day from now": (world) => ({ at: world.time.now() + DAY + 2_000 }),
  "a real gift whose price somebody changed on its way": () => ({ onItsWay: (body) => body.replace('"price":9000', '"price":100') }),
  "a gift from Throne that doesn't say whose wishlist it is from": () => ({ writes: withData({ creator_id: undefined }) }),
  "word from Throne that somebody chipped in, but not how much": () => ({ writes: withData({ price: undefined }, { event_type: "contribution_purchased" }) }),
  "word from Throne of something that is no gift": () => ({ writes: withData({}, { event_type: "wishlist_viewed" }) }),
  "something from Throne that can't be read": () => ({ writes: () => "{ this is no message" }),
};
/** The longest first, as one can begin like another. */
const oneOf = (all: string[]): RegExp => new RegExp(all.toSorted((one, other) => other.length - one.length).join("|"));
shape("notMine", oneOf(Object.keys(NOT_MINE)), (said) => said);
When("somebody sends {notMine} to my {service} link", async (world: World, what: string, service: DonationProviderId) => {
  const { account, ...how } = NOT_MINE[what]!(world);
  await world.donations.toThronesLink(
    { kind: "wishlist-gift", name: "Mossy Owl", item: "Pretend teapot", money: { value: 90, currency: "GBP" }, ...(account ? { account } : {}) },
    { link: linked(world, service).link, ...how },
  );
});

/** What Throne leaves out of a real gift, or has in an odd way. */
const ODD: Record<string, ReturnType<typeof withData>> = {
  "doesn't say whether it is a surprise": withData({ is_surprise_gift: undefined }),
  "doesn't say what it cost": withData({ price: undefined }),
  'says it cost "lots"': withData({ price: "lots" }),
  "doesn't say what it is": withData({ item_name: undefined }),
  "doesn't say who it is from": withData({ gifter_username: undefined }),
  "is only chipping in for a surprise": ({ data: { price, ...data }, ...sent }) =>
    JSON.stringify({ ...sent, event_type: "contribution_purchased", data: { ...data, amount: price, is_surprise_gift: true } }),
  "has a very long name for it": withData({ item_name: `Mug${" and saucer".repeat(25)}` }),
};
shape("odd", oneOf(Object.keys(ODD)), (said) => said);
When(
  "{donor} buys me {string} for {money} on {service}, and it {odd}",
  async (world: World, { name }: Donor, item: string, money: Money, _service: DonationProviderId, how: string) =>
    void (await world.donations.toThronesLink({ kind: "wishlist-gift", name, item, money }, { writes: ODD[how]! })),
);
/** Signed to the second, as Throne does. */
When(
  "{donor} buys me {string} for {money} on {service}, which takes {time} to send it",
  async (world: World, { name }: Donor, item: string, money: Money, _service: DonationProviderId, ms: number) =>
    void (await world.donations.toThronesLink({ kind: "wishlist-gift", name, item, money }, { at: Math.ceil(world.time.now() / 1_000) * 1_000 - ms })),
);

// ------------------------------------------------------------ its alert

alsoReplays("wishlist-gift", async (world, { name }) => {
  await world.donations.replays(name);
  return true;
});

Then("the {alert} alert plays with {string}", (world: World, alert: Alert, words: string) =>
  playsWith(world, { name: "Nobody in particular", isSomebody: true }, alert, words),
);
Given("I turned off the {alert} alert", async (world: World, alert: Alert) =>
  world.puts((client) => client.request("alerts.setEnabled", { id: STARTER_ALERT_IDS[alert], enabled: false })),
);
Then("viewers don't see any of these:", async (world: World, { rows }: Under) => {
  const all = (): string => JSON.stringify(alertsIn(world)) + world.overlay.inWords();
  expect(alertsIn(world), "the alerts since then").not.toEqual([]);
  for (let waited = 0; waited < 3_000; waited += 250) {
    for (const { words = "" } of rows) expect(all()).not.toContain(words);
    await world.time.advance(250);
  }
});

/** What the overlay gets when it asks for the picture its alert has; null where the alert has none. */
async function pictureOnStream(world: World): Promise<string | null> {
  const play = alertsIn(world).findLast(({ card }) => card?.alert === "wishlist-gift");
  if (!play) throw new Error("No wishlist gift alert has played");
  const address = play.card!.values.picture ?? "";
  if (address === "") return null;
  // From the overlay's own address, or the page would refuse to load it.
  expect(address).toMatch(/^\/[a-z-]+\/[\w-]+$/);
  const answer = await world.time.during(fetch(`http://127.0.0.1:${world.overlayPort}${address}`, { headers: { connection: "close" } }), 50);
  const drawn = itemOn(Buffer.from(await answer.arrayBuffer()));
  if (drawn === null) throw new Error("What the overlay gets there is no picture of Throne's");
  expect({ status: answer.status, type: answer.headers.get("content-type") }).toEqual({ status: 200, type: drawn.type });
  return drawn.item;
}
Then("viewers see the picture of {string}", async (world: World, item: string) => expect(await pictureOnStream(world)).toBe(item));
Then("viewers don't see the picture of {string}", async (world: World, item: string) => {
  expect(await pictureOnStream(world)).toBeNull();
  expect(world.donations.thronePictures.asked, "the pictures ShowSteward asked Throne for").not.toContain(pictureOf(item));
});
Given("{service}'s pictures can't be fetched", (world: World, _service: DonationProviderId) => void (world.donations.thronePictures.away = true));
When("{service}'s pictures can be fetched again", (world: World, _service: DonationProviderId) => void (world.donations.thronePictures.away = false));
shape("pictures", oneOf(PICTURES_ARE), (said) => said);
Given("{service}'s pictures are {pictures}", (world: World, _service: DonationProviderId, are: string) => void (world.donations.thronePictures.are = are));
Then("ShowSteward has asked for {int} of {service}'s pictures", (world: World, count: number, _service: DonationProviderId) =>
  expect(world.donations.thronePictures.asked).toHaveLength(count),
);
/** Which icon that is, is each theme's: here, that its HTML is told of an alert of this kind, with no picture to show. */
Then("viewers see a gift icon in place of the picture", async (world: World) => {
  expect(await pictureOnStream(world)).toBeNull();
  const now = world.overlay.shows().find(({ play }) => play?.card?.alert === "wishlist-gift")?.now;
  expect(now?.classes).toContain("wishlist-gift");
  expect(now?.texts.picture ?? "").toBe("");
});

/** Drawn by the theme's own HTML, on the real overlay page. */
Then("the {alert} alert has the item's picture on stream", async (world: World, _alert: Alert) => {
  const drawn = (await world.realOverlay.looksLike("img")).filter(({ parts }) => parts.some(({ picture }) => picture));
  expect(drawn, "the pictures viewers can see").not.toEqual([]);
});

// ------------------------------------------------------------ never money

/** Of the stream that has just ended. */
const recap = async (world: World): Promise<Recap> => {
  const client = await world.client();
  const { recaps } = await client.request("recaps.get", {});
  if (recaps.length === 0) throw new Error("I have no recap");
  return (await client.request("recaps.read", { id: recaps[0]!.id })).recap!;
};
Then("my recap thanks {who} for {string}", async (world: World, { name }: Person, item: string) =>
  expect((await recap(world)).thank).toContainEqual(expect.objectContaining({ name, words: item })),
);
Then("my recap's donations come to {money}", async (world: World, { value, currency }: Money) => {
  const { money } = await recap(world);
  const sum = { value: money.find((one) => one.currency === currency)?.value ?? 0, currency };
  expect(moneyWords(sum)).toBe(moneyWords({ value, currency }));
  expect(
    money.filter((one) => one.currency !== currency),
    "money in any other currency",
  ).toEqual([]);
});
Given("{string} counts donations, and is at {string}", async (world: World, name: string, total: string) => {
  const [soFar = "", target = ""] = total.split(" of ");
  await hasBar(world, name, [
    { what: "Counts", is: "Donations" },
    { what: "So far", is: soFar },
    { what: "Target", is: target },
  ]);
  await barIs(world, name, total);
});

// ------------------------------------------------------------ what there is of it on this PC

/** Everything ShowSteward has written there, its password store too, and what its windows are told. */
Then("{string} is nowhere on my PC", async (world: World, words: string) => {
  await world.closeShowSteward();
  const data = path.join(await world.dir(), "data");
  const files = (await readdir(data, { recursive: true, withFileTypes: true })).filter((one) => one.isFile()).map((one) => path.join(one.parentPath, one.name));
  const has = async (what: string): Promise<string[]> => {
    const found = await Promise.all(files.map(async (file) => ((await readFile(file)).includes(what) ? [path.relative(data, file)] : [])));
    return found.flat();
  };
  // The gift itself is there, or this would say nothing.
  expect(await has("wishlist-gift"), "the files that have the gift").not.toEqual([]);
  expect(await has(words)).toEqual([]);
  expect([...world.passwords.entries.values()].join("\n")).not.toContain(words);
  expect(world.donations.toSeal.join("\n"), "what the relay has sealed").not.toContain(words);
});

// ------------------------------------------------------------ trying it before it is ready

/** What is set for each copy, as `pnpm dev` and a test do, and whether it is a packaged one. */
const COPIES: Record<string, { env: NodeJS.ProcessEnv; packaged: boolean }> = {
  "run from source, with sign-ins of its own": { env: { SHOWSTEWARD_DATA_DIR: "D:\\dev-data", SHOWSTEWARD_SECRET_STORE: "dev" }, packaged: false },
  "run from source, with the sign-ins I stream with": { env: {}, packaged: false },
  "the one I installed": { env: { SHOWSTEWARD_DATA_DIR: "D:\\data", SHOWSTEWARD_SECRET_STORE: "memory" }, packaged: true },
};
shape("aCopy", oneOf(Object.keys(COPIES)), (said) => said);
/** The app's own two looks at it: what it drops as it starts, and what it takes of the rest. */
Given("my ShowSteward is {aCopy}, and is told to try {service}", (world: World, copy: string, service: DonationProviderId) => {
  if (world.isRunning) throw new Error("ShowSteward has started without being told");
  const { env, packaged } = COPIES[copy]!;
  const now = { ...env, SHOWSTEWARD_SERVICES_READY: service };
  dropDevelopmentVariables(now, packaged);
  world.donations.tried = servicesReadyFrom(now) ?? {};
});

// ------------------------------------------------------------ a set-up from before it

/** The one before had no such alert, and no note that it had been offered. */
const WISHLIST = STARTER_ALERT_IDS["wishlist-gift"];
Given("my set-up is from the version before Throne", async (world: World) => {
  await world.client();
  await world.closeShowSteward();
  await world.rewrite("starter-rules", (data) => ({ ...data, offered: (data.offered as string[]).filter((id) => id !== WISHLIST) }));
  await world.rewrite("rules", (data) => {
    const all = data as { rules: { id: string }[] };
    const rules = all.rules.filter(({ id }) => id !== WISHLIST);
    expect(rules, "the rules without that alert").toHaveLength(all.rules.length - 1);
    return { ...all, rules };
  });
});

Then("my alerts have {string}, switched {switch}", async (world: World, label: string, on: boolean) => {
  const client = await world.client();
  const { alerts } = await client.request("alerts.list", {});
  const info = (await client.request("alerts.catalogue", {})).types.find((one) => one.label === label)!;
  const alert = alerts.find((one) => one.id === STARTER_ALERT_IDS[info.key]);
  // As the Alerts page names it.
  expect(alert && { label: alertLabel(alert, info), on: alert.enabled }).toEqual({ label, on });
});
