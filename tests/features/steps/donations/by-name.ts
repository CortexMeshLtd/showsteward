/** The settings of donations by the words on them, with no page: each service's own, and those that are for all of them. */
import { settingsWords } from "../../../../apps/desktop/src/renderer/donations/donations-format.js";
import { moneyWords, readMoney } from "../../../../apps/desktop/src/renderer/donations/donations-format.js";
import { DONATION_PROVIDER_WORDS, type DonationProviderId, type DonationService } from "../../../../packages/protocol/src/index.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { expect } from "vitest";

/** One of a service's own: what it says, and what changing it asks for. */
interface Own {
  get(service: DonationService): string;
  set(to: string): { playAlerts?: boolean; hideNames?: boolean; smallest?: number; noteSeen?: true };
}
const onOff = (on: boolean): string => (on ? "on" : "off");
function own(id: DonationProviderId, name: string): Own {
  const { play, smallest } = settingsWords(id);
  const all: Record<string, Own> = {
    [play]: { get: ({ playAlerts }) => onOff(playAlerts), set: (to) => ({ playAlerts: to === "on" }) },
    [smallest]: {
      get: (one) => moneyWords({ value: one.smallest, currency: "GBP" }),
      set: (to) => {
        const value = readMoney(to);
        if (value === null) throw new Error(`"${to}" is no amount`);
        return { smallest: value };
      },
    },
    ...(id === "patreon" || id === "fourthwall" || id === "streamlabs" || id === "throne" || id === "bmac"
      ? { "Hide supporters' names": { get: ({ hideNames }: DonationService) => onOff(hideNames), set: (to: string) => ({ hideNames: to === "on" }) } }
      : {}),
    // A note that has one button, and is there until it is pressed.
    ...(id === "fourthwall"
      ? {
          "Fourthwall may be sending to Streamlabs too": {
            get: (one: DonationService) => ("noteSeen" in one && one.noteSeen ? "Got it" : "there"),
            set: () => ({ noteSeen: true as const }),
          },
        }
      : {}),
  };
  const found = all[name];
  if (!found) throw new Error(`The ${DONATION_PROVIDER_WORDS[id]} page has no "${name}". There are: ${Object.keys(all).join(" · ")}`);
  return found;
}
const change = async (world: World, id: DonationProviderId, { rows }: Under): Promise<void> => {
  for (const { setting: name = "", is = "" } of rows) await world.does((client) => client.request("donations.set", { provider: id, ...own(id, name).set(is) }));
};
const are = async (world: World, id: DonationProviderId, { rows }: Under): Promise<void> => {
  const service = await world.donations.state(id);
  expect(rows.map(({ setting: name = "" }) => ({ setting: name, is: own(id, name).get(service) }))).toEqual(rows);
};
Given("my {service} settings have {string} {switch}", async (world: World, id: DonationProviderId, name: string, on: boolean) => {
  await world.donations.connect(id);
  await change(world, id, { words: null, rows: [{ setting: name, is: onOff(on) }] });
});
Given("my {service} settings are:", async (world: World, id: DonationProviderId, under: Under) => {
  await world.donations.connect(id);
  await change(world, id, under);
  await are(world, id, under);
});
When("I change my {service} settings to:", change);
Then("my {service} settings are:", are);
