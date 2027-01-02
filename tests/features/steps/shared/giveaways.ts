/** Giveaways of mine, as each is set up on its page. What is left out is as a new one starts, and its prize is its name. */
import { GIVEAWAY_LINE_LABELS, newGiveaway, type GiveawayLine, type GiveawaySetup } from "../../../../packages/protocol/src/index.js";
import { changed, isOn, listed, onOff, type Field, type Fields } from "../../run/fields.js";
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { haveRole } from "./roles.js";
import { msOf } from "./words.js";

/** What a giveaway knows by an id and its page by a name. */
export interface Named {
  roles: { id: string; name: string }[];
  currencies: { id: string; name: string }[];
}
const nameOf = (all: Named["roles"], id: string): string => all.find((one) => one.id === id)?.name ?? "somebody who is gone";
const idOf = (all: Named["roles"], name: string): string => {
  const found = all.find((one) => one.name === name);
  if (!found) throw new Error(`There is no "${name}". There are: ${all.map((one) => one.name).join(" · ")}`);
  return found.id;
};

const DAY = 86_400_000;
const MINUTE = 60_000;
const many = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? "" : "s"}`;
/** "off", or so long: a bare number is in the unit its box is in. */
const howLong = (to: string, unit: number): number | null => (to === "off" ? null : /^\d+$/.test(to) ? Number(to) : msOf(to) / unit);
const span = (get: (it: GiveawaySetup) => number | null, unit: [number, string], set: (it: GiveawaySetup, to: number | null) => GiveawaySetup) => ({
  get: (it: GiveawaySetup) => (get(it) === null ? "off" : many(get(it)!, unit[1])),
  set: (it: GiveawaySetup, to: string) => set(it, howLong(to, unit[0])),
});

const WHO = { anyone: "Anyone in chat", followers: "Followers" } as const;
const who = ({ roles }: Named): Field<GiveawaySetup> => ({
  get({ who: { who, followDays, only } }) {
    if (who === "only") return `Only…: ${[only.mods && "Mods", only.vips && "VIPs", ...only.roles.map((id) => nameOf(roles, id))].filter(Boolean).join(", ")}`;
    return followDays === null ? WHO[who] : `${WHO[who]}, for at least ${many(followDays, "day")}`;
  },
  set(it, to) {
    const [, only] = /^Only…: (.*)$/.exec(to) ?? [];
    if (only || to === "Only…, with nobody chosen") {
      const named = listed(only ?? "");
      const chosen = {
        mods: named.includes("Mods"),
        vips: named.includes("VIPs"),
        roles: named.filter((one) => one !== "Mods" && one !== "VIPs").map((one) => idOf(roles, one)),
      };
      return { ...it, who: { ...it.who, who: "only", only: chosen } };
    }
    const [, people, days] = /^(Anyone in chat|Followers)(?:, for at least (.+))?$/.exec(to) ?? [];
    if (!people) throw new Error(`Nobody is "${to}" on a giveaway's page`);
    return { ...it, who: { ...it.who, who: people === "Followers" ? "followers" : "anyone", followDays: days ? msOf(days) / DAY : null } };
  },
});
const price = ({ currencies }: Named, { id, name }: Named["currencies"][number]): [string, Field<GiveawaySetup>] => [
  `Entering costs ${name}`,
  {
    get: ({ price }) => (price && nameOf(currencies, price.currency) === name ? String(price.amount) : "off"),
    set: (it, to) => ({ ...it, price: to === "off" ? null : { amount: Number(to), currency: id } }),
  },
];
const word: Field<GiveawaySetup> = {
  get: ({ enter: { command } }) => (command.on ? `!${command.word}` : "off"),
  set: (it, to) => ({
    ...it,
    enter: { ...it.enter, command: to === "off" ? { ...it.enter.command, on: false } : { on: true, word: to.replace(/^!/, "") } },
  }),
};
const closes = span(
  ({ timer }) => timer.closeMinutes,
  [MINUTE, "minute"],
  (it, closeMinutes) => ({ ...it, timer: { ...it.timer, closeMinutes } }),
);
const LOOKS = { card: "The card", wheel: "Names on the wheel" } as const;
const MODES = { oneByOne: "One at a time", allAtOnce: "All at once" } as const;
const oneOf = <K extends string>(names: Readonly<Record<K, string>>, said: string): K => {
  const found = (Object.keys(names) as K[]).find((key) => names[key] === said);
  if (!found) throw new Error(`It is one of ${Object.values(names).join(" · ")}, and never "${said}"`);
  return found;
};

/** A giveaway's parts, by the words of its page. */
export const giveawayParts = (named: Named): Fields<GiveawaySetup> => ({
  Prize: { get: ({ prize }) => prize, set: (it, prize) => ({ ...it, prize }) },
  "How the winner gets it": { get: ({ how }) => how, set: (it, how) => ({ ...it, how }) },
  Command: word,
  "Entry command": word,
  "A chat command": word,
  "A channel point reward": {
    get: ({ enter: { reward } }) => (reward.on ? reward.title : "off"),
    set: (it, to) => {
      const { reward } = it.enter;
      return { ...it, enter: { ...it.enter, reward: { ...reward, on: to !== "off", title: to === "on" || to === "off" ? reward.title : to } } };
    },
  },
  "A word anywhere in a message": {
    get: ({ enter: { anywhere } }) => (anywhere.on ? anywhere.word : "off"),
    set: (it, to) => ({ ...it, enter: { ...it.enter, anywhere: to === "off" ? { ...it.enter.anywhere, on: false } : { on: true, word: to } } }),
  },
  ...Object.fromEntries(named.currencies.map((currency) => price(named, currency))),
  Who: who(named),
  "Watched at least": span(
    (it) => it.who.watchMinutes,
    [MINUTE, "minute"],
    (it, watchMinutes) => ({ ...it, who: { ...it.who, watchMinutes } }),
  ),
  "Twitch account at least": span(
    (it) => it.who.accountDays,
    [DAY, "day"],
    (it, accountDays) => ({ ...it, who: { ...it.who, accountDays } }),
  ),
  "Leave out past winners of this giveaway": {
    get: (it) => onOff(it.who.leaveOutPastWinners),
    set: (it, to) => ({ ...it, who: { ...it.who, leaveOutPastWinners: isOn(to) } }),
  },
  "Tell people in chat when they're in, or why not": { get: ({ replies }) => onOff(replies), set: (it, to) => ({ ...it, replies: isOn(to) }) },
  "Open for": closes,
  "Close entries by itself after": closes,
  "Remind chat every": span(
    ({ timer }) => timer.remindMinutes,
    [MINUTE, "minute"],
    (it, remindMinutes) => ({ ...it, timer: { ...it.timer, remindMinutes } }),
  ),
  "How many": { get: ({ winners }) => String(winners.count), set: (it, to) => ({ ...it, winners: { ...it.winners, count: Number(to) } }) },
  "How the winners are drawn": {
    get: ({ winners }) => MODES[winners.mode],
    set: (it, to) => ({ ...it, winners: { ...it.winners, mode: oneOf(MODES, to) } }),
  },
  "Must still be in chat at the draw": {
    get: ({ winners }) => onOff(winners.inChat),
    set: (it, to) => ({ ...it, winners: { ...it.winners, inChat: isOn(to) } }),
  },
  "Claim timer": span(
    ({ winners }) => winners.claimSeconds,
    [1_000, "second"],
    (it, claimSeconds) => ({ ...it, winners: { ...it.winners, claimSeconds } }),
  ),
  "At the draw": { get: ({ drawLook }) => LOOKS[drawLook], set: (it, to) => ({ ...it, drawLook: oneOf(LOOKS, to.replace(/^The names/, "Names")) }) },
  "Send the opening and winner lines as an announcement": {
    get: ({ announce }) => (announce === null ? "off" : announce[0]!.toUpperCase() + announce.slice(1)),
    set: (it, to) => ({ ...it, announce: to === "off" ? null : (to.toLowerCase() as GiveawaySetup["announce"]) }),
  },
  "Pin a message while it's open": { get: ({ pin }) => onOff(pin), set: (it, to) => ({ ...it, pin: isOn(to) }) },
  // The lines, each by its own name; "" is the ready-made one.
  ...Object.fromEntries(
    (Object.entries(GIVEAWAY_LINE_LABELS) as [GiveawayLine, string][]).map(([line, label]): [string, Field<GiveawaySetup>] => [
      label,
      { get: ({ lines }) => lines[line] ?? "", set: (it, to) => ({ ...it, lines: { ...it.lines, [line]: to } }) },
    ]),
  ),
});

export async function named(world: World): Promise<Named> {
  const client = await world.client();
  return { roles: (await client.request("regulars.get", {})).roles, currencies: (await client.request("points.get", {})).currencies };
}
export async function giveawayCalled(world: World, name: string): Promise<GiveawaySetup> {
  const { saved } = await (await world.client()).request("giveaways.get", {});
  const found = saved.find((one) => one.name === name);
  if (!found) throw new Error(`I have no giveaway "${name}". There are: ${saved.map((one) => one.name).join(" · ") || "none"}`);
  return found;
}
export async function haveGiveaway(world: World, name: string, rows: Under["rows"] = []): Promise<GiveawaySetup> {
  // One for a role is for one of mine.
  for (const { is = "" } of rows.filter(({ what }) => what === "Who"))
    for (const role of listed(/^Only…: (.*)$/.exec(is)?.[1] ?? "")) if (role !== "Mods" && role !== "VIPs") await haveRole(world, role);
  const { saved } = await (await world.client()).request("giveaways.get", {});
  const giveaway = changed(giveawayParts(await named(world)), newGiveaway(`gv-giveaway${saved.length + 1}`, name, name), rows);
  await world.puts((client) => client.request("giveaways.save", { giveaway, base: null }));
  return giveawayCalled(world, name);
}
Given("I have the giveaway {string}", (world: World, name: string) => haveGiveaway(world, name));
Given("I have the giveaway {string}, with:", (world: World, name: string, { rows }: Under) => haveGiveaway(world, name, rows));
