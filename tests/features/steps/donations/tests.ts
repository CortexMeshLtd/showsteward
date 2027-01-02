/** "Send a test" on a service's page, and payments with words of a set length. */
import { DONATION_PROVIDER_WORDS, type DonationKind, type DonationProviderId } from "../../../../packages/protocol/src/index.js";
import type { Money } from "../../run/donations-world.js";
import { When, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";

word<DonationKind>("payment", {
  donation: "donation",
  membership: "membership",
  "shop order": "shop-order",
  commission: "commission",
  "gift to chat": "chat-gift",
});

/** The page I would be on: the first service the story speaks of. */
const spokenOf = (world: World): DonationProviderId => {
  const ids = Object.keys(DONATION_PROVIDER_WORDS) as DonationProviderId[];
  for (const said of world.story) {
    const found = ids.find((id) => said.includes(DONATION_PROVIDER_WORDS[id]));
    if (found) return found;
  }
  return "kofi";
};
When("I send/sent a test {payment} of {money} from ShowSteward", async (world: World, kind: DonationKind, { value }: Money) => {
  // What it plays on is there before I press it.
  if (!world.obs.spokenOf) await world.overlay.ready();
  await world.does((client) => client.request("donations.test", { provider: spokenOf(world), kind, amount: value }));
});

const words = (count: number): string => Array.from({ length: count }, (_, i) => ["the", "stream", "was", "great", "fun"][i % 5]).join(" ");
When(
  "{donor} donates/donated {money} on {service} with a message of {int} words",
  (world: World, { name }: { name: string }, money: Money, service: DonationProviderId, count: number) =>
    world.donations.pays(service, { name, money, message: words(count) }),
);
When(
  "somebody with a name of {int} letters donates/donated {money} on {service} with a message of {int} letters",
  (world: World, name: number, money: Money, service: DonationProviderId, message: number) =>
    world.donations.pays(service, { name: "N".repeat(name), money, message: "m".repeat(message) }),
);
