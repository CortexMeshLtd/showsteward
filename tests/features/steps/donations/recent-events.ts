/** "Recent events" on a service's page, what it counts this month, and what a service tells me of itself. */
import { expect } from "vitest";
import { coffeesInWords, kofiLast, moneyWords, noteInWords, supporterLast } from "../../../../apps/desktop/src/renderer/donations/donations-format.js";
import { donationLogArea } from "../../../../packages/core/src/donations/area.js";
import {
  DONATION_PROVIDERS,
  DONATION_PROVIDER_WORDS,
  wishlistItem,
  type DonationProviderId,
  type DonationRecord,
} from "../../../../packages/protocol/src/index.js";
import { Given, Then, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const things = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;
const paidFor = ({ kind, first, items = 1, item = "", surprise = false, coffees }: DonationRecord): string =>
  ({
    donation: coffees === undefined ? "a donation" : coffeesInWords(coffees),
    membership: first === false ? "the next month" : "a new membership",
    "shop-order": `${things(items, "thing")} from my shop`,
    commission: "a commission",
    "chat-gift": `${things(items, "gift")} to chat`,
    "wishlist-gift": wishlistItem(item, surprise),
    "wishlist-chip-in": `towards ${wishlistItem(item, surprise)}`,
    "wishlist-funded": `${wishlistItem(item, surprise)} fully funded`,
  })[kind];
/** What the list says of each, by the heading a scenario has over it. */
const COLUMNS: Record<string, (one: DonationRecord) => string> = {
  who: ({ test, donorName }) => (test ? "a test" : donorName),
  amount: ({ amount }) => (amount === null ? "" : moneyWords(amount)),
  message: noteInWords,
  for: paidFor,
  "its alert": ({ outcome }) => ({ played: "played", waiting: "waits for the next stream", queued: "waits its turn", listed: "none" })[outcome],
  "why it was only listed": ({ reason }) => reason ?? "",
};
export const heading = (words: string): ((one: DonationRecord) => string) => {
  const column = COLUMNS[words];
  if (!column) throw new Error(`Say what "${words}" is of a donation, in steps/donations/recent-events.ts. There are: ${Object.keys(COLUMNS).join(" · ")}`);
  return column;
};

Then("{service}'s recent events are:", async (world: World, service: DonationProviderId, { rows }: Under) => {
  await world.donations.hears(service);
  // An alert that is playing has not played yet.
  await world.time.sees(
    async () => {
      const now = await world.donations.recent(service);
      expect(now.map((one) => Object.fromEntries(Object.keys(rows[0] ?? {}).map((words) => [words, heading(words)(one)])))).toEqual(rows);
    },
    500,
    60_000,
  );
});
/** They are in its file as it starts, each like the last one but for who it was: the app's own way of writing one down. */
Given("{int} people have donated on {service} since", async (world: World, count: number, service: DonationProviderId) => {
  const [last] = await world.donations.recent(service);
  if (!last) throw new Error("Nobody has donated yet, for it to be since");
  await world.closeShowSteward();
  await world.rewrite(donationLogArea.name, (data) => {
    const log = donationLogArea.parse(data);
    const its = log.services[service];
    const more = Array.from({ length: count }, (_, i) => ({ ...last, id: `${last.id}-${i}`, donorName: `Donor ${i + 1}`, at: last.at + i + 1 }));
    return { ...log, services: { ...log.services, [service]: { ...its, donations: [...more.reverse(), ...its.donations] } } };
  });
  await world.startShowSteward();
  expect(await world.donations.recent(service)).toHaveLength(count + 1);
});
Then("{service} has {int} recent event(s)", async (world: World, service: DonationProviderId, count: number) => {
  await world.donations.hears(service);
  await world.time.sees(async () => expect(await world.donations.recent(service)).toHaveLength(count), 1_000, 60_000);
});
Then("{service} counts {int} event(s) this month", async (world: World, service: DonationProviderId, count: number) => {
  await world.donations.hears(service);
  expect((await world.donations.state(service)).thisMonth).toBe(count);
});
const names = async (world: World, service: DonationProviderId): Promise<string[]> => {
  await world.donations.hears(service);
  return (await world.donations.recent(service)).map(({ donorName }) => donorName);
};
Then("{donor} is in {service}'s recent events", async (world: World, { name }: { name: string }, service: DonationProviderId) =>
  expect(await names(world, service)).toContain(name),
);
Then("{donor} isn't in {service}'s recent events", async (world: World, { name }: { name: string }, service: DonationProviderId) =>
  expect(await names(world, service)).not.toContain(name),
);
const notesOf = async (world: World, service: DonationProviderId): Promise<string[]> => {
  await world.donations.hears(service);
  const state = await world.donations.state(service);
  return "notes" in state ? state.notes.map(({ text }) => text) : [];
};
Then("{service}'s recent events say {string}", async (world: World, service: DonationProviderId, words: string) =>
  expect(await notesOf(world, service)).toContain(words),
);
Then("{service}'s recent events don't say {string}", async (world: World, service: DonationProviderId, words: string) =>
  expect(await notesOf(world, service)).not.toContain(words),
);

/** What each service's page says at its top: what is wrong, or else the last thing that came and how much was lost. */
alsoTold(async (world) => {
  if (!world.isRunning) return [];
  const services = await Promise.all(
    DONATION_PROVIDERS.filter((id) => world.story.some((said) => said.includes(DONATION_PROVIDER_WORDS[id]))).map((id) => world.donations.state(id)),
  );
  return services.flatMap((one) => [
    one.problem,
    one.missedThisMonth === undefined
      ? null
      : one.provider === "kofi" || one.provider === "throne" || one.provider === "bmac"
        ? kofiLast(one, world.time.now()).text
        : one.provider === "patreon" || one.provider === "fourthwall"
          ? supporterLast(one, world.time.now()).text
          : null,
  ]);
});
