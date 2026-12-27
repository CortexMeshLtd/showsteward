/**
 * Words for viewer points and games (S-50, S-51, S-13 "Costs points", D-09). Pure; dates are the PC's own.
 */
import {
  heistChanceFor,
  POINTS_LIMITS,
  raffleWinnersFor,
  slotsChancesProblem,
  slotsReturnPer100,
  type DuelSettings,
  type HeistSettings,
  type PointsNobody,
  type PointsOrder,
  type RaffleSettings,
  type SlotsSettings,
} from "@showsteward/protocol";
import { dateLocale } from "../language.js";

const DAY_MS = 24 * 60 * 60_000;

/** "1,482". */
export const count = (n: number): string => n.toLocaleString("en-GB");

const plural = (n: number, one: string, many = `${one}s`): string => `${count(n)} ${n === 1 ? one : many}`;

export const ORDER_LABELS: Readonly<Record<PointsOrder, string>> = {
  most: "Most first",
  fewest: "Fewest first",
  name: "A to Z",
  last: "Last here first",
};

/**
 * S-50 "Subscribers earn faster", under the title. Twitch's list of who is in chat doesn't say who subscribes, so the
 * Core knows a subscriber from their badge when they chat, or from their sub; one who has done neither earns the
 * normal amount for watching. The row says why.
 */
export const SUBSCRIBERS_SUB =
  "Watching and chatting, any tier. Twitch's list of who is in chat doesn't say who subscribes, so a subscriber who hasn't chatted or subbed yet earns the normal amount for watching.";

/** S-50 next to Balances: "1,482 viewers · 2,914,330 Coins in all". */
export const totalsLine = (viewers: number, points: number, currency: string): string => `${plural(viewers, "viewer")} · ${count(points)} ${currency} in all`;

/** S-50's "This stream" column: "+320", "-50", "0", or "None" when they weren't here this stream. */
export function thisStreamCell(n: number | null): string {
  if (n === null) return "None";
  if (n > 0) return `+${count(n)}`;
  return count(n);
}

const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** S-50's "Last here": "Today", "Yesterday", "Fri 18 Dec", with the year when it isn't this one; "Never" for nobody seen. */
export function lastHereCell(ms: number | null, now: number): string {
  if (ms === null) return "Never";
  const days = Math.round((startOfDay(now) - startOfDay(ms)) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const sameYear = new Date(ms).getFullYear() === new Date(now).getFullYear();
  return new Date(ms)
    .toLocaleDateString(dateLocale(), { weekday: "short", day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })
    .replace(",", "");
}

/** Under the table: "Showing 6 of 1,482." or, while searching, "Showing 6 of 12 found." */
export function showingLine(shown: number, found: number, of: number, searching: boolean): string {
  if (searching) return found === 0 ? "" : `Showing ${count(shown)} of ${count(found)} found.`;
  return `Showing ${count(shown)} of ${count(of)}.`;
}

/** "Reset on 21 Dec." */
export const resetLine = (at: number): string => `Reset on ${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })}.`;

/** The Firebot banner's title: "Brought across from Firebot on 19 December". */
export const importedTitle = (at: number): string =>
  `Brought across from Firebot on ${new Date(at).toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;

/** The Firebot banner's words. */
export function importedBody(viewers: number, currency: string, watch: { amount: number; everyMinutes: number }): string {
  const every = watch.everyMinutes === 1 ? "every minute" : `every ${count(watch.everyMinutes)} minutes`;
  return `${count(viewers)} ${viewers === 1 ? "viewer's" : "viewers'"} ${currency}, and watching as Firebot had it: ${count(watch.amount)} ${every}. Chatting, supporting and the subscribers' rate start at ShowSteward's own amounts.`;
}

const KNOWN_BOTS: Readonly<Record<string, string>> = {
  nightbot: "Nightbot",
  streamelements: "StreamElements",
  streamlabs: "Streamlabs",
  moobot: "Moobot",
  fossabot: "Fossabot",
  wizebot: "WizeBot",
  sery_bot: "Sery_Bot",
};

/** A login as people know it: "Nightbot" for nightbot, else the login itself. */
export const botName = (login: string): string => KNOWN_BOTS[login] ?? login;

/** S-50 "Nobody earns": "You, Nightbot, StreamElements". */
export function nobodyLine(nobody: PointsNobody): string {
  const names = [...(nobody.you ? ["You"] : []), ...nobody.logins.map(botName)];
  return names.length === 0 ? "Everyone in chat earns" : names.join(", ");
}

/** Reads the names typed in "Nobody earns": one per line or split by commas, without @, lower case. */
export function readLogins(text: string): { ok: true; logins: string[] } | { ok: false; why: string } {
  const logins: string[] = [];
  for (const raw of text.split(/[\s,]+/)) {
    const login = raw.replace(/^@/, "").toLowerCase();
    if (!login) continue;
    if (!/^[a-z0-9_]{1,25}$/.test(login)) return { ok: false, why: `"${raw}" isn't a Twitch name: letters, digits or _.` };
    if (!logins.includes(login)) logins.push(login);
  }
  if (logins.length > POINTS_LIMITS.nobodyEarns) return { ok: false, why: `Up to ${POINTS_LIMITS.nobodyEarns} names.` };
  return { ok: true, logins };
}

/** A whole number typed in a box: commas and spaces are fine ("20,000"). Null for anything else. */
export function readWhole(text: string): number | null {
  const plain = text.replace(/[,\s]/g, "");
  if (!/^\d+$/.test(plain)) return null;
  const n = Number(plain);
  return Number.isSafeInteger(n) ? n : null;
}

/** A number box's problem, or null: "Write a number from 1 to 1,440." */
export function wholeProblem(text: string, min: number, max: number): string | null {
  const n = readWhole(text);
  return n === null || n < min || n > max ? `Write a number from ${count(min)} to ${count(max)}.` : null;
}

/** S-50 Change and D-09 Add/Remove: why the amount can't be used, or null. Points never go below 0. */
export function changeProblem(text: string, how: "add" | "remove" | "set", balance: number, currency: string): string | null {
  const n = readWhole(text);
  if (n === null) return "Write a whole number.";
  if (n > POINTS_LIMITS.points) return `Write a number up to ${count(POINTS_LIMITS.points)}.`;
  if (how !== "set" && n === 0) return "Write a number above 0.";
  if (how === "remove" && n > balance) return `They have only ${count(balance)} ${currency}.`;
  if (how === "add" && balance + n > POINTS_LIMITS.points) return `That would be more than ${count(POINTS_LIMITS.points)} ${currency}.`;
  return null;
}

/** S-50 "Add a currency": why the name can't be used, or null. Two can't share a name. */
export function currencyNameProblem(name: string, others: readonly string[]): string | null {
  const plain = name.trim();
  if (!plain) return "Give it a name.";
  if (plain.length > 30) return "Up to 30 characters.";
  if (others.some((o) => o.trim().toLowerCase() === plain.toLowerCase())) return `You already have ${plain}.`;
  return null;
}

/** "for every £1": the donation currency's one unit. */
export function oneUnit(money: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency: money || "GBP", minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(1);
  } catch {
    return `1 ${money}`;
  }
}

/** A currency named by its id where its name isn't to hand (the rule editor): "Coins" for coins, "Gold stars" for gold_stars. */
export const currencyWords = (id: string): string => id.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** The word for a currency while its name isn't known yet (before the points state has arrived). */
export const UNKNOWN_CURRENCY = "points";

/** A game played with one currency (S-51). */
export type PointsGame = "slots" | "heist" | "duel";

/**
 * The name of the currency with this id, as the streamer called it; a currency that has gone (or none
 * given) is the first one, as the Core falls back to. "points" while the points state isn't known.
 */
export function currencyName(
  points: { readonly currencies: readonly { readonly id: string; readonly name: string }[] } | null,
  id: string | null | undefined,
): string {
  if (!points) return UNKNOWN_CURRENCY;
  return (id ? points.currencies.find((c) => c.id === id) : undefined)?.name ?? points.currencies[0]?.name ?? UNKNOWN_CURRENCY;
}

/** The name of the currency a game is played with (S-51's "Currency"): the big wins' alerts and rules, and the heist card. */
export function gameCurrencyName(
  points: Parameters<typeof currencyName>[0],
  games: { readonly settings: Readonly<Record<PointsGame, { readonly currency: string }>> } | null,
  game: PointsGame,
): string {
  return currencyName(points, games?.settings[game].currency);
}

/** S-09 (S-09-wins): why a big win's row is greyed, or null. Not known is not off. */
export function gameOffWords(games: { readonly settings: Readonly<Record<PointsGame, { readonly on: boolean }>> } | null, game: PointsGame): string | null {
  if (!games || games.settings[game].on) return null;
  return game === "slots" ? "Slots is off" : game === "heist" ? "The heist is off" : "The duel is off";
}

/** S-12's chip and the rule editor: "100 Coins". */
export const priceWords = (amount: number, currency: string): string => `${count(amount)} ${currency}`;

/** "30 seconds", "a minute", "2 minutes", "90 seconds". */
export function secondsWords(seconds: number): string {
  if (seconds === 60) return "a minute";
  if (seconds > 0 && seconds % 60 === 0) return `${count(seconds / 60)} minutes`;
  return plural(seconds, "second");
}

/** S-51's cards, under each game. */
export function slotsCard(s: SlotsSettings, currency: string): string {
  const often = s.waitSeconds === 0 ? "as often as they like" : `once in ${secondsWords(s.waitSeconds)} each`;
  return s.on ? `On your own. ${count(s.bets.min)} to ${count(s.bets.max)} ${currency}, ${often}.` : "On your own. Switched off here.";
}
export function heistCard(h: HeistSettings, currency: string): string {
  const crew = `A crew of whoever joins within ${secondsWords(h.gatherSeconds)}.`;
  const every = h.waitMinutes === 0 ? "with no wait between" : h.waitMinutes === 1 ? "every minute" : `every ${count(h.waitMinutes)} minutes`;
  return h.on ? `${crew} ${count(h.bets.min)} to ${count(h.bets.max)} ${currency}, ${every}.` : `${crew} Switched off here.`;
}
export function duelCard(d: DuelSettings, currency: string): string {
  return d.on
    ? `One viewer against another, who accepts. ${count(d.bets.min)} to ${count(d.bets.max)} ${currency}.`
    : "One viewer against another, who accepts. Switched off here.";
}

/** Decision 68, S-51: the raffle's card. */
export function raffleCard(r: RaffleSettings, currency: string): string {
  return r.on
    ? `A pot of ${count(r.pot)} ${currency} split between several winners. Free to enter.`
    : `A pot of ${currency} split between several winners. Free to enter. Off.`;
}

/** S-51 "Who wins": "With 20 joining and a pot of 1,000, 5 win 200 Coins each. Everyone who joins has the same chance." */
export function raffleExample(r: Pick<RaffleSettings, "pot" | "winners">, currency: string, joined = 20): string {
  const winners = raffleWinnersFor(r.winners, joined);
  const each = winners > 0 ? Math.floor(r.pot / winners) : 0;
  const win = winners === 1 ? `1 wins ${count(each)} ${currency}` : `${count(winners)} win ${count(each)} ${currency} each`;
  return `With ${count(joined)} joining and a pot of ${count(r.pot)}, ${win}. Everyone who joins has the same chance.`;
}

/** Why a raffle can't start from here now, or null; the Core checks again and says its own reason. */
export function raffleStartWhy(
  state: {
    settings: { raffle: { on: boolean } };
    pointsOn: boolean;
    live: boolean;
    rehearsing: boolean;
    raffle: unknown;
    nextRaffleAt: number | null;
    giveawayOpen: boolean;
  },
  now: number,
): string | null {
  if (!state.settings.raffle.on) return "The raffle is switched off. Switch it on first.";
  if (!state.pointsOn) return "Viewer points are off.";
  // A rehearsal runs one with pretend viewers, as the Core does.
  if (!state.live && !state.rehearsing) return "A raffle runs only while you're live.";
  if (state.raffle) return "A raffle is running now.";
  if (state.giveawayOpen) return "A giveaway is open. The raffle can wait until it's done.";
  if (state.nextRaffleAt !== null && state.nextRaffleAt > now)
    return `The next raffle can start in ${secondsWords(Math.ceil((state.nextRaffleAt - now) / 1000))}.`;
  return null;
}

/** "Once in 30 seconds for each viewer". */
export const waitForEach = (seconds: number): string => (seconds === 0 ? "As often as they like" : `Once in ${secondsWords(seconds)} for each viewer`);

/** S-51 slots: "Over many spins, players get back about 95 of every 100 Coins they bet.", or why the chances don't work. */
export function slotsReturnLine(s: Pick<SlotsSettings, "jackpot" | "three" | "two">, currency: string): { problem: boolean; text: string } {
  const problem = slotsChancesProblem(s);
  if (problem) return { problem: true, text: problem };
  return { problem: false, text: `Over many spins, players get back about ${count(slotsReturnPer100(s))} of every 100 ${currency} they bet.` };
}

const TIMES_WORDS: Readonly<Record<number, string>> = { 1: "gets back", 2: "doubles", 3: "trebles" };

/** S-51 heist: "In a crew of 6, about 3 get away, and each of them doubles what they put in." */
export function heistExample(chances: HeistSettings["chances"], pays: number, crew = 6): string {
  const away = Math.round(crew * heistChanceFor(chances, crew));
  const what = TIMES_WORDS[pays] ? `${TIMES_WORDS[pays]} what they put in` : `takes home ${count(pays)} times what they put in`;
  if (away === 0) return `In a crew of ${crew}, nobody gets away.`;
  if (away >= crew) return `In a crew of ${crew}, everyone gets away, and each of them ${what}.`;
  return `In a crew of ${crew}, about ${away} get${away === 1 ? "s" : ""} away, and each of them ${what}.`;
}

/** S-51 heist alert: "When the crew takes home 5,000 Coins or more". */
export const bigHeistLine = (bigHeist: number, currency: string): string => `When the crew takes home ${count(bigHeist)} ${currency} or more`;

/** Inserts `{word}` into `text` at the cursor (or over the selection); answers the new text and where the cursor goes. */
export function insertWord(text: string, word: string, start: number | null, end: number | null): { text: string; cursor: number } {
  const token = `{${word}}`;
  const from = start ?? text.length;
  const to = end ?? from;
  return { text: text.slice(0, from) + token + text.slice(to), cursor: from + token.length };
}
