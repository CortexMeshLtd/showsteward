/** What comes in on Ko-fi one straight after another, and people who give without their name. */
import type { Buys, Money } from "../../run/donations-world.js";
import type { Person } from "../../run/people.js";
import { Given, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { moneyOf } from "../shared/donations.js";
import { longWords } from "../shared/overlay-looks.js";
import { withoutName } from "../shared/support.js";

/** `the tier "Gold"`, "no tier", "2 things", or nothing to say of it. */
function bought(world: World, what: string, of: string): Buys {
  if (what === "donation" || what === "commission") return { kind: what };
  if (what === "membership") {
    const long = longWords(world, of);
    const [, tier] = long === of ? (/^the tier "(.+)"$/.exec(of) ?? []) : [of, long];
    if (!tier && of !== "no tier") throw new Error(`A membership is for \`the tier "Gold"\` or "no tier", and not for "${of}"`);
    return { kind: "membership", first: true, ...(tier ? { tier } : {}) };
  }
  if (what === "shop order") return { kind: "shop-order", count: Number.parseInt(of, 10) };
  throw new Error(`Say what a "${what}" is to pay for, in steps/alerts/money.ts`);
}
When("these come in on Ko-fi:", async (world: World, { rows }: Under) => {
  const all = rows.map(({ who = "", what = "", for: of = "", amount = "" }): { name: string; money: Money; buys: Buys } => ({
    name: longWords(world, who),
    money: moneyOf(amount),
    buys: bought(world, what, of),
  }));
  for (const one of all) await world.donations.pays("kofi", one);
});

/** On Twitch for what they gift, and on Ko-fi for what they donate. */
Given("{who} asked to stay private", (world: World, who: Person) => {
  world.donations.asksPrivacy("kofi", who.name);
  withoutName(world, who);
});
