/** Money: the services it comes through, connected and away; who gives it; and the alert it plays. */
import { expect } from "vitest";
import { DONATION_PROVIDERS, DONATION_PROVIDER_WORDS, EXPORT_PARTS, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import { isPasted, type Money, type Reached } from "../../run/donations-world.js";
import { PEOPLE, shownAs } from "../../run/people.js";
import { at, Given, shape, Then, When, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { allPlayed, alsoReplays, alsoWaits, setsOff, type Alert } from "./alerts.js";

const Core = at("core");
const Page = at("screen");

word<DonationProviderId>("service", Object.fromEntries(Object.entries(DONATION_PROVIDER_WORDS).map(([id, name]) => [name, id as DonationProviderId])));

const SIGNS: Record<string, string> = { "£": "GBP", "€": "EUR", US$: "USD", CA$: "CAD", AU$: "AUD", NZ$: "NZD" };
const MONEY = /(?:£|€|(?:US|CA|AU|NZ)\$)\d[\d,]*(?:\.\d+)?/;
/** "£5.00", "US$80". */
export function moneyOf(said: string): Money {
  const sign = Object.keys(SIGNS).find((one) => said.startsWith(one));
  if (!sign || MONEY.exec(said)?.[0] !== said) throw new Error(`"${said}" is no amount of money`);
  return { value: Number(said.slice(sign.length).replaceAll(",", "")), currency: SIGNS[sign]! };
}
shape<Money>("money", MONEY, moneyOf);

/** Whoever gives something: one of the names, a name of their own ("Aunt Mary"), or somebody, whose name nobody asks. */
interface Donor {
  name: string;
  isSomebody: boolean;
}
const donor = (said: string): Donor => (said === "somebody" ? { name: "Mossy Owl", isSomebody: true } : { name: said.replaceAll('"', ""), isSomebody: false });
const STRANGERS = 'somebody|"[^"]*"';
shape<Donor>("donor", new RegExp(`${STRANGERS}|${Object.keys(PEOPLE).join("|")}`), donor);
// What is said of everybody with a name is said in the sentences for {who}.
shape<Donor>("stranger", new RegExp(STRANGERS), donor);

// ------------------------------------------------------------ connected, and away

Given("{service} is connected", (world: World, service: DonationProviderId) => world.donations.connect(service));
Then("{service} is connected", async (world: World, service: DonationProviderId) =>
  world.time.sees(async () => expect(await world.donations.state(service)).toMatchObject({ status: "on", problem: null }), 1_000, 60_000),
);
Given("{service} isn't connected", async (world: World, service: DonationProviderId) => {
  // Twitch's own comes with my sign-in, where Twitch lets ShowSteward.
  if (service === "twitch-charity") await (await world.client()).request("donations.disconnect", { provider: service });
  expect(await world.donations.state(service)).toMatchObject({ status: "off" });
});
Then("{service} isn't connected", async (world: World, service: DonationProviderId) =>
  expect(await world.donations.state(service)).toMatchObject({ status: "off" }),
);

/** What the services with a link of mine send comes through the relay: when one can't be reached, that is what is away. */
const wayTo = (service: DonationProviderId): Reached => {
  if (isPasted(service)) return "relay";
  if (service === "twitch-charity" || service === "patreon" || service === "fourthwall")
    throw new Error(`Say how ${DONATION_PROVIDER_WORDS[service]} goes away, in run/donations-world.ts`);
  return service;
};
Core.When("the relay can't be reached", (world: World) => world.donations.goesAway("relay"));
/** With a page to look at, ShowSteward has found it out, as with the services below. */
Page.When("the relay can't be reached", async (world: World) => {
  await world.donations.goesAway("relay");
  await world.donations.missesRelay();
});
When("the relay answers again", (world: World) => world.donations.comesBack("relay"));
When("{service} can't be reached", async (world: World, service: DonationProviderId) => {
  await world.donations.goesAway(wayTo(service));
  await world.donations.misses(service);
});
When("{service} answers again", (world: World, service: DonationProviderId) => world.donations.comesBack(wayTo(service)));
When("my internet goes off", (world: World) => world.internetGoesOff());
Given("my internet is off", (world: World) => world.internetGoesOff());
When("my internet comes back", (world: World) => world.internetComesBack());

// ------------------------------------------------------------ who gives what

When("{donor} donates/donated {money} on {service}", (world: World, { name }: Donor, money: Money, service: DonationProviderId) =>
  world.donations.pays(service, { name: goesBy(name), money }),
);
When(
  "{donor} donates/donated {money} on {service} with {string}",
  (world: World, { name }: Donor, money: Money, service: DonationProviderId, message: string) =>
    world.donations.pays(service, { name: goesBy(name), money, message }),
);

When(
  "{donor} donates/donated {money} on {service} for {int} coffees, with {string}",
  (world: World, { name }: Donor, money: Money, service: DonationProviderId, coffees: number, message: string) =>
    world.donations.pays(service, { name: goesBy(name), money, coffees, message }),
);
When(
  "{donor} donates/donated {money} on {service} with the hidden note {string}",
  (world: World, { name }: Donor, money: Money, service: DonationProviderId, message: string) =>
    world.donations.pays(service, { name: goesBy(name), money, message, isHidden: true }),
);

// ------------------------------------------------------------ its alert

setsOff("donation", async (world, { name }) => {
  if (world.isRunning && !(await world.donations.isConnected("kofi"))) {
    await world.donations.connect("kofi");
    // The test I send from Ko-fi to connect it has an alert as well.
    await allPlayed(world);
  }
  await world.donations.pays("kofi", { name, money: { value: 5, currency: "GBP" } });
});
// One that came late waits in the list of donations until there is room for it.
alsoWaits("donation", async (world, { name }) => {
  const all = await Promise.all(DONATION_PROVIDERS.map((id) => world.donations.recent(id)));
  return all.flat().some(({ donorName, kind, outcome }) => donorName === name && kind === "donation" && outcome === "queued");
});

// In this part's own stories it is played from the service's page, as one that never played can be, too.
alsoReplays("donation", async (world, { name }) => {
  if (world.part !== "donations") return false;
  await world.donations.replays(name);
  return true;
});

type Plays = World["overlay"]["plays"];
/** This person's alerts of that kind among what has begun since the last thing I did. */
/** What somebody gives as their name: the one they go by on Twitch now. */
const goesBy = (name: string): string => PEOPLE[name]?.name ?? name;
/** Theirs, whatever their name was when it came. */
const isBy = (user: string | undefined, name: string): boolean => user === name || (PEOPLE[name] !== undefined && shownAs(PEOPLE[name]).includes(user ?? ""));
const alertsOf = (world: World, { name, isSomebody }: Donor, alert: Alert): Plays =>
  world.overlay.since().filter(({ card }) => card?.alert === alert && (isSomebody || isBy(card.values.user, name)));
/** All that viewers can read on it: its own lines, filled in, and what the page draws of it while it shows, in a look of my own too. */
const wordsOn = (world: World, { id, text, variables }: Plays[number]): string[] => [
  ...Object.values(text).map((line) => line.replace(/\{(\w+)\}/g, (_all, name: string) => variables[name] ?? "")),
  ...world.overlay.shows().flatMap(({ play, words }) => (play?.id === id ? [words] : [])),
];
const shown = (world: World, plays: Plays): string => plays.map((one) => `\n  ${wordsOn(world, one).join(" · ")}`).join("") || " none";

/** The alerts before it come first, as it waits its turn: a few seconds each. As long as a service is asked again after, too. */
const IN_TURN = 60_000;
const plays = (world: World, donor: Donor, alert: Alert, check: (alerts: Plays) => void): Promise<void> =>
  world.time.sees(
    () => {
      const its = alertsOf(world, donor, alert);
      if (its.length === 0) throw new Error(`${donor.name}'s ${alert} alert hasn't played. Alerts since then:${shown(world, world.overlay.since())}`);
      check(its);
    },
    100,
    IN_TURN,
  );
Then("{stranger}'s {alert} alert plays", (world: World, who: Donor, alert: Alert) => plays(world, who, alert, () => undefined));
export const playsWith = (world: World, donor: Donor, alert: Alert, words: string): Promise<void> =>
  plays(world, donor, alert, (its) => {
    if (!its.some((one) => wordsOn(world, one).some((line) => line.includes(words))))
      throw new Error(
        `Viewers can't read "${words}" on it. It says:${shown(world, its)}${its.some(({ id }) => world.overlay.shows().some(({ play }) => play?.id === id)) ? "" : "\nIt is over, and what the page drew is gone: look at it before time passes."}`,
      );
  });
Then("{donor}'s {alert} alert plays with {string}", playsWith);
/** In this story, and over by now: what was drawn of it is gone, so one of its lines is read on into another, as it was. */
Then("the {alert} alert has played with {string}", (world: World, alert: Alert, words: string) => {
  const its = world.overlay.plays.filter(({ card }) => card?.alert === alert);
  const reads = (lines: string[]): boolean => lines.some((line) => [line, ...lines.map((next) => `${line} ${next}`)].some((said) => said.includes(words)));
  if (!its.some((one) => reads(wordsOn(world, one)))) throw new Error(`No ${alert} alert said "${words}". They said:${shown(world, its)}`);
});

// ------------------------------------------------------------ files that leave my computer

/** What a file is called, and how it is made: with everything in it, as its page has it before I change anything. */
const SAVED: Record<string, (world: World, path: string) => Promise<{ path: string | null }>> = {
  "set-up file": async (world, path) => (await world.client()).request("settings.exportProfile", { path, parts: [...EXPORT_PARTS], files: true }),
  "support bundle": async (world, path) => (await world.client()).request("diagnostics.saveBundle", { path }),
};
When("I save a {string}", async (world: World, name: string) => {
  const save = SAVED[name];
  if (!save) throw new Error(`Say how a "${name}" is saved, in steps/shared/donations.ts. There are: ${Object.keys(SAVED).join(" · ")}`);
  const disk = await world.disk();
  const folder = await disk.folder("Saved from ShowSteward");
  const { path } = await world.time.during(save(world, `${folder}/${name}`));
  if (path === null) throw new Error(`The "${name}" wasn't saved`);
  disk.called.set(name, path);
});

/** From the service's own page for its webhooks. */
When("I send/sent a test of {money} from {service}", (world: World, money: Money, service: DonationProviderId) => world.donations.sendsTest(money, service));
