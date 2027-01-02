/**
 * Giveaways in the Studio (S-62, S-63; decision 68): the routes, and the words the list, History and the editor
 * show. Pure, so it is tested alone (giveaways-format.unit.test.ts).
 *
 * The Core has the last word on everything here: a Run that these words let through can still be refused, and the
 * screen then shows the Core's reason (lesson 51). These words only grey a button before it is pressed.
 */
import { spelt } from "@showsteward/ui";
import {
  giveawayChatLine,
  giveawaySetupSchema,
  GIVEAWAY_LIMITS,
  type GiveawayHistoryRow,
  type GiveawayLine,
  type GiveawaySetup,
  type GiveawaysState,
  type GiveawayVia,
  type GiveawayWhoSettings,
} from "@showsteward/protocol";
import { dayMonthWords } from "../language.js";

export const GIVEAWAYS_ROUTE = "#giveaways";

export type GiveawaysTab = "yours" | "history" | "settings";

/** #giveaways, #giveaways/history, #giveaways/settings; #giveaways/new and #giveaways/<id> open S-63. */
export function readGiveawaysRoute(hash: string): { tab: GiveawaysTab; giveaway: string | null } {
  const part = hash.replace(/^#/, "").split("/")[1] ?? "";
  if (part === "history") return { tab: "history", giveaway: null };
  if (part === "settings") return { tab: "settings", giveaway: null };
  if (part === "new" || /^gv-[a-z0-9]{6,20}$/.test(part)) return { tab: "yours", giveaway: part };
  return { tab: "yours", giveaway: null };
}

export const giveawayRoute = (id: string): string => `${GIVEAWAYS_ROUTE}/${id}`;
export const tabRoute = (tab: GiveawaysTab): string => (tab === "yours" ? GIVEAWAYS_ROUTE : `${GIVEAWAYS_ROUTE}/${tab}`);

/** A new saved giveaway's id, made here so the first save can name it: "gv-" and 12 letters or digits. */
export function newGiveawayId(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
  // A byte past the last whole round of letters is drawn again, or the first few letters would come up more often.
  const even = 256 - (256 % letters.length);
  let id = "";
  while (id.length < 12) for (const b of random(12 - id.length)) if (b < even) id += letters[b % letters.length];
  return `gv-${id}`;
}

const n = (v: number): string => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many = `${one}s`): string => `${n(v)} ${v === 1 ? one : many}`;

/** "alexplays, mossy_owl and Rookwood"; `or` for "Mods, VIPs or Friend". */
export function listWords(names: readonly string[], last = "and"): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} ${last} ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------- S-62's line under each giveaway

/** `!join or the reward "Enter the giveaway"`; `The word "lantern" anywhere in a message`. */
export function enterWords(g: Pick<GiveawaySetup, "enter">): string {
  const ways = [
    ...(g.enter.command.on ? [`!${g.enter.command.word}`] : []),
    ...(g.enter.reward.on ? [`the reward "${g.enter.reward.title}"`] : []),
    ...(g.enter.anywhere.on ? [`the word "${g.enter.anywhere.word}" anywhere in a message`] : []),
  ];
  if (ways.length === 0) return "No way to enter yet";
  const words = listWords(ways, "or");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "free", "100 Coins". */
export function priceWords(price: GiveawaySetup["price"], currency: (id: string) => string): string {
  return price ? `${n(price.amount)} ${currency(price.currency)}` : "free";
}

/** "anyone in chat", "followers of 7 days or more", "mods, VIPs or Friend", "watched 30 minutes this stream". */
export function whoLine(who: GiveawayWhoSettings, roleName: (id: string) => string | null): string {
  let base: string | null;
  if (who.who === "anyone") base = null;
  else if (who.who === "followers") base = who.followDays ? `followers of ${plural(who.followDays, "day")} or more` : "followers";
  else {
    const names = [
      ...(who.only.mods ? ["mods"] : []),
      ...(who.only.vips ? ["VIPs"] : []),
      ...who.only.roles.map((id) => roleName(id)).filter((x): x is string => x !== null),
    ];
    base = names.length === 0 ? "nobody yet: choose who" : `only ${listWords(names, "or")}`;
  }
  const more = [
    ...(who.accountDays ? [`accounts ${plural(who.accountDays, "day")} old or more`] : []),
    ...(who.watchMinutes ? [`watched ${plural(who.watchMinutes, "minute")} this stream`] : []),
  ];
  if (base === null && more.length === 0) return "anyone in chat";
  return [...(base === null ? [] : [base]), ...more].join(", ");
}

/** "1 winner, 60 s to answer", "3 winners, one at a time". */
export function winnersWords(winners: GiveawaySetup["winners"]): string {
  const how = winners.count === 1 ? "1 winner" : `${n(winners.count)} winners, ${winners.mode === "oneByOne" ? "one at a time" : "all at once"}`;
  return winners.claimSeconds ? `${how}, ${n(winners.claimSeconds)} s to answer` : how;
}

/** S-62's line: how to enter · the price · who · the winners. */
export function giveawayLine62(g: GiveawaySetup, currency: (id: string) => string, roleName: (id: string) => string | null): string {
  return [enterWords(g), priceWords(g.price, currency), whoLine(g.who, roleName), winnersWords(g.winners)].join(" · ");
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "15 Dec", or "15 Dec 2025" in another year; "Today 21:04" for today (History). */
export function dayWords(at: number, now: number, withTime = false): string {
  const d = new Date(at);
  const today = new Date(now);
  const time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (withTime && d.toDateString() === today.toDateString()) return `Today ${time}`;
  const month = MONTHS[d.getMonth()] ?? "";
  return d.getFullYear() === today.getFullYear() ? dayMonthWords(d.getDate(), month) : dayMonthWords(d.getDate(), month, d.getFullYear());
}

/** "Last run 15 Dec", "Never run". */
export const lastRunWords = (lastRun: number | null, now: number): string => (lastRun === null ? "Never run" : `Last run ${dayWords(lastRun, now)}`);

// ---------------------------------------------------------------- can it run now

/** The giveaway running now, open or waiting for a winner (not done): Run is greyed for every other. */
export const openNow = (state: Pick<GiveawaysState, "now">): GiveawaysState["now"] => (state.now && state.now.phase !== "done" ? state.now : null);

/**
 * Why Run is greyed for this giveaway, in the Core's own words (giveaways.ts runProblem); null when it may be
 * pressed. The Core checks again: the taken word and a sound's name only it can know.
 */
export function runBlockedWhy(state: Pick<GiveawaysState, "now" | "raffleRunning" | "facts">, g: GiveawaySetup): string | null {
  const running = openNow(state);
  if (running)
    return running.giveaway === g.id
      ? `${g.name} is open already.`
      : `${running.name} is open. One giveaway runs at a time: end or cancel it on the dashboard first.`;
  if (state.raffleRunning) return "A Coins raffle is running. Run the giveaway once it has ended.";
  const setup = setupProblem(g);
  if (setup) return setup;
  if (state.facts.pretend) return null;
  if (!state.facts.channel) return "Connect Twitch first: there is no channel signed in.";
  if (g.enter.reward.on && state.facts.rewards === false)
    return "Twitch gives channel points to Affiliates and Partners only. Switch the reward off for this giveaway.";
  if (g.price && !state.facts.pointsOn) {
    const currency = state.facts.currencies.find((c) => c.id === g.price!.currency)?.name ?? "Coins";
    return `Entering costs ${currency}, but viewer points are off. Switch them on, or make it free.`;
  }
  if (g.price && !state.facts.currencies.some((c) => c.id === g.price!.currency)) return "The currency its price is in has been deleted. Choose another.";
  return null;
}

/** What a giveaway itself lacks before it can run (Try it too), in the Core's words. */
export function setupProblem(g: GiveawaySetup): string | null {
  if (!g.prize.trim()) return "Write the prize first.";
  if (!g.enter.command.on && !g.enter.reward.on && !g.enter.anywhere.on) return "Switch on at least one way to enter.";
  if (g.who.who === "only" && !g.who.only.mods && !g.who.only.vips && g.who.only.roles.length === 0)
    return "Choose who can enter under Only…, or pick another Who.";
  return null;
}

/** Why a giveaway as it is now can't be saved yet, or null; the first problem only, in the contract's words. */
export function saveProblem(g: GiveawaySetup): string | null {
  const parsed = giveawaySetupSchema.safeParse(g);
  return parsed.success ? null : (parsed.error.issues[0]?.message ?? "This can't be saved as it is.");
}

// ---------------------------------------------------------------- the editor's checks (S-63)

/** "!Join " → "join"; null when it can't be a command word, with why. */
export function readCommandWord(text: string): { word: string } | { problem: string } {
  const word = text.trim().replace(/^!+/, "").toLowerCase();
  if (!word) return { problem: "Write the word people type, such as !join." };
  if (word.length > GIVEAWAY_LIMITS.word) return { problem: `A command word can be up to ${GIVEAWAY_LIMITS.word} characters.` };
  if (!/^[a-z0-9_]+$/.test(word)) return { problem: "Use letters, digits or _, with no spaces." };
  return { word };
}

/** One word anywhere in a message: letters and digits, any capitals. */
export function readAnywhereWord(text: string): { word: string } | { problem: string } {
  const word = text.trim();
  if (!word) return { problem: "Write the word people put in a message." };
  if (!/^[\p{L}\p{N}_]{1,30}$/u.test(word)) return { problem: "Use one word: letters or digits, with no spaces." };
  return { word };
}

/** A whole number in a box ("1,000" too); null with why when it isn't one from min to max. */
export function readCount(text: string, min: number, max: number): { value: number } | { problem: string } {
  const clean = text.replace(/[,\s]/g, "");
  const range = `Write a number from ${n(min)} to ${n(max)}.`;
  if (!/^\d+$/.test(clean)) return { problem: range };
  const value = Number(clean);
  if (!Number.isSafeInteger(value) || value < min || value > max) return { problem: range };
  return { value };
}

/** "22 of 60". */
export const lengthWords = (text: string, max: number): string => `${n(text.length)} of ${n(max)}`;

// ---------------------------------------------------------------- What chat sees (S-63)

/** A line filled in as chat would see it; "" when it says nothing. */
export function chatLine(g: GiveawaySetup, key: GiveawayLine, values: Readonly<Record<string, string>>): string {
  return giveawayChatLine(g.lines, g.lineSet, key, values);
}

export interface ChatSample {
  time: string;
  /** "you": the streamer's account (or the bot's); else a viewer. */
  from: "you" | "viewer";
  name: string;
  text: string;
}

/**
 * S-63 "What chat sees": the opening, someone entering, a reminder, the winner, their answer and Accepted, from this
 * giveaway's own lines. `channel`: the streamer's login; null before Twitch is signed in.
 */
export function chatSamples(g: GiveawaySetup, channel: string | null, currency: (id: string) => string): ChatSample[] {
  const you = channel ?? "you";
  const word = g.enter.command.on
    ? `!${g.enter.command.word}`
    : g.enter.anywhere.on
      ? g.enter.anywhere.word
      : g.enter.reward.on
        ? `the reward "${g.enter.reward.title}"`
        : "!join";
  const winner = "mossy_owl";
  const values = (more: Record<string, string>): Record<string, string> => ({
    prize: g.prize.trim() || "your prize",
    word,
    channel: you,
    price: g.price ? n(g.price.amount) : "",
    currency: g.price ? currency(g.price.currency) : "",
    how: g.how.trim(),
    minutes: g.timer.closeMinutes ? n(g.timer.closeMinutes) : "",
    seconds: g.winners.claimSeconds ? n(g.winners.claimSeconds) : "",
    ...more,
  });
  const lines: ChatSample[] = [];
  const say = (time: string, key: GiveawayLine, more: Record<string, string> = {}): void => {
    const text = chatLine(g, key, values(more));
    if (text) lines.push({ time, from: "you", name: you, text });
  };
  say("21:04", "opening");
  lines.push({ time: "21:04", from: "viewer", name: winner, text: word.startsWith("!") ? word : `count me in ${word}` });
  if (g.timer.remindMinutes) say("21:06", "reminder", { count: "162", minutes: g.timer.closeMinutes ? n(Math.max(1, g.timer.closeMinutes - 2)) : "" });
  say("21:09", "winner", { winner, count: "214" });
  lines.push({ time: "21:09", from: "viewer", name: winner, text: "omg me?? thank you!!" });
  say("21:10", "accepted", { winner });
  return lines;
}

// ---------------------------------------------------------------- History (S-62)

/** Who was drawn again for, and why: "DeeDeeBricks didn't answer, and Kettle_Kat was passed over". Only the names when it wasn't kept. */
function passedWords(redrawn: GiveawayHistoryRow["redrawn"]): string {
  const names = (why: (typeof redrawn)[number]["why"]): string[] => redrawn.filter((w) => w.why === why).map((w) => w.name || w.login);
  const late = names("noAnswer");
  const over = names("passedOver");
  const unknown = names(undefined);
  return [
    ...(late.length > 0 ? [`${listWords(late)} didn't answer`] : []),
    ...(over.length > 0 ? [`${listWords(over)} ${over.length === 1 ? "was" : "were"} passed over`] : []),
    ...(unknown.length > 0 ? [listWords(unknown)] : []),
  ].join(", and ");
}

/** "mossy_owl, Rookwood, tin_can_tom", with "drawn again after DeeDeeBricks didn't answer" when someone was passed over. */
export function winnersCell(row: GiveawayHistoryRow): { names: string; note: string | null } {
  if (row.outcome === "cancelled") {
    const back = row.givenBack;
    const parts = back
      ? [
          // "1 Coins price" is no English: one of them is a price in Coins.
          ...(back.coins > 0
            ? [plural(back.coins, back.currency ? `price in ${back.currency}` : "entry price", back.currency ? `${back.currency} prices` : undefined)]
            : []),
          ...(back.rewards > 0 ? [plural(back.rewards, "reward")] : []),
        ]
      : [];
    const given = parts.length > 0 ? ` · ${listWords(parts)} given back` : "";
    const refused = back && back.refused > 0 ? ` · ${plural(back.refused, "refund")} Twitch refused` : "";
    return { names: "", note: spelt`Cancelled${given}${refused}` };
  }
  const names = row.winners.map((w) => w.name || w.login).join(", ");
  const passed = passedWords(row.redrawn);
  const note = passed ? `drawn again after ${passed}` : null;
  if (!names) return { names: "", note: row.outcome === "open" ? null : (note ?? "No winner") };
  return { names, note };
}

/** "214", or "143 in chat" for Pick someone in chat now. */
export const enteredWords = (row: GiveawayHistoryRow): string => (row.kind === "pick" ? `${n(row.entered)} in chat` : n(row.entered));

/** A row of History matches what was typed in "Find a prize or a winner". */
export function historyMatches(row: GiveawayHistoryRow, find: string): boolean {
  const q = find.trim().toLowerCase();
  if (!q) return true;
  return row.prize.toLowerCase().includes(q) || row.winners.some((w) => w.name.toLowerCase().includes(q) || w.login.toLowerCase().includes(q));
}

/** "Picked from chat" for Pick someone in chat now with no prize. */
export const historyPrize = (row: GiveawayHistoryRow): string => row.prize || (row.kind === "pick" ? "Picked from chat" : "A giveaway");

/** "PixelWarden (mod view)" as name and note: { name: "PixelWarden", note: "(mod view)" }. */
export function runByParts(by: string): { name: string; note: string | null } {
  const m = /^(.*?) (\([^)]*\))$/.exec(by);
  return m ? { name: m[1]!, note: m[2]! } : { name: by, note: null };
}

/** How each person came in, for Who entered. */
export const VIA_WORDS: Readonly<Record<GiveawayVia, string>> = {
  command: "Chat command",
  reward: "Channel point reward",
  word: "Word in a message",
  chat: "In chat",
  pretend: "Pretend",
};

// ---------------------------------------------------------------- the list's order and the open banner

/** "214 have entered. Entries close in 3:12." for the banner over the list. */
export function openBannerText(now: NonNullable<GiveawaysState["now"]>, at: number): string {
  const entered = now.kind === "pick" ? `${plural(now.count, "person", "people")} in chat.` : `${n(now.count)} ${now.count === 1 ? "has" : "have"} entered.`;
  const when =
    now.phase === "open"
      ? now.endsAt
        ? ` Entries close in ${clockWords(now.endsAt - at)}.`
        : " Entries are open until you close them."
      : now.phase === "closed"
        ? " Entries are closed, ready to draw."
        : now.phase === "drawing"
          ? " A winner is being drawn."
          : now.phase === "winner"
            ? " A winner waits for Accept."
            : "";
  return `${entered}${when} Run it from the Giveaway panel on your dashboard.`;
}

/** "3:12". */
export function clockWords(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "Elden Ring key is open now", "Elden Ring key has a winner". */
export function openBannerTitle(now: NonNullable<GiveawaysState["now"]>): string {
  if (now.phase === "open") return `${now.name} is open now`;
  if (now.phase === "closed") return `${now.name}: entries closed`;
  return `${now.name} is drawing its winner`;
}

/**
 * The rule step "Run a giveaway" (S-17): the saved giveaways to choose from, by name. A step whose giveaway has been
 * deleted keeps its id, shown as "A deleted giveaway" so it can be seen and changed; an empty one asks to choose.
 */
export function stepChoices(saved: readonly { id: string; name: string }[], value: string): { value: string; label: string }[] {
  const choices = saved.map((g) => ({ value: g.id, label: g.name }));
  if (!value) return [{ value: "", label: "Choose a giveaway" }, ...choices];
  return saved.some((g) => g.id === value) ? choices : [{ value, label: "A deleted giveaway" }, ...choices];
}
