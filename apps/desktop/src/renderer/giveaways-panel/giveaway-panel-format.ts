/**
 * Words and small decisions for the dashboard's Giveaway panel (D-55 to D-57, decision 68). Everything here is worked
 * out from the Core's `giveaways.state` (and `games.state` for a Coins raffle), so the panel shows what the Core says,
 * with the Core's own reasons (lesson 51): why somebody wasn't let in, why the names can't go on the wheel, what was
 * given back. Nothing here decides who wins: the draw is the Core's, and a winner shows only once viewers see them.
 */
import { spell, spelt } from "@showsteward/ui";
import type {
  GamesState,
  GiveawayEntryRow,
  GiveawayHistoryRow,
  GiveawayNow,
  GiveawaySetup,
  GiveawayViewer,
  GiveawayWinner,
  GiveawayWhoSettings,
} from "@showsteward/protocol";
import { GIVEAWAY_LIMITS, giveawayCancelWords } from "@showsteward/protocol";
import { dateLocale } from "../language.js";

const n = (v: number): string => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many = `${one}s`): string => `${n(v)} ${v === 1 ? one : many}`;
const DAY_MS = 86_400_000;

/** "alexplays, mossy_owl and Rookwood". */
export function listWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// ---------------------------------------------------------------- times

/** Time left on a clock: "3:12", "0:05", "1:02:00". Whole seconds, rounded up, never below 0:00. */
export function clockLeft(ms: number): string {
  const all = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(all / 3600);
  const m = Math.floor((all % 3600) / 60);
  const s = all % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** How long ago, short, for D-55's list: "now", "4 s", "2 min", "1 h". */
export function agoShort(at: number, now: number): string {
  const s = Math.floor((now - at) / 1000);
  if (s < 2) return "now";
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h`;
}

/** How long something has been, for D-56's facts: "under a day", "2 days", "9 months", "3 years". */
export function ageWords(since: number, now: number): string {
  const days = Math.floor((now - since) / DAY_MS);
  if (days < 1) return "under a day";
  if (days < 31) return plural(days, "day");
  const months = Math.floor(days / 30.44);
  if (months < 12) return plural(Math.max(1, months), "month");
  return plural(Math.floor(days / 365.25), "year");
}

/** A day as History and the viewer card write it: "15 Dec", or "15 Dec 2025" in another year. */
export function dayWords(at: number, now: number): string {
  const d = new Date(at);
  const same = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(dateLocale(), same ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" });
}

// ---------------------------------------------------------------- the panel's phase

/**
 * What the panel shows (D-55 to D-57):
 * - "idle": nothing running (Run, Pick someone in chat now, New giveaway, the last result).
 * - "open", "closed", "drawing": as the Core's phase.
 * - "winner": a winner waits for Accept or Draw again (with all at once: each its own row).
 * - "between": several winners one at a time, some accepted, the next not drawn yet (Draw another, End with N).
 * - "done": every winner accepted, or ended early. "cancelled": cancelled, with what was given back.
 */
export type PanelPhase = "idle" | "open" | "closed" | "drawing" | "winner" | "between" | "done" | "cancelled";

export function panelPhase(now: GiveawayNow | null): PanelPhase {
  if (!now) return "idle";
  switch (now.phase) {
    case "open":
    case "drawing":
    case "winner":
      return now.phase;
    case "closed":
      return now.winners.some((w) => w.state === "accepted") ? "between" : "closed";
    case "done":
      return now.cancelled ? "cancelled" : "done";
  }
}

/** Winners not yet decided on: drawn and waiting for Accept or Draw again. */
export const isWaiting = (w: GiveawayWinner): boolean => w.state === "waiting" || w.state === "answered" || w.state === "timedOut";

/** The winners as places: each place's current winner (the last drawn for it), passed-over ones left out. */
export function placeWinners(now: GiveawayNow): GiveawayWinner[] {
  const byPlace = new Map<number, GiveawayWinner>();
  for (const w of now.winners) if (w.state !== "redrawn") byPlace.set(w.place, w);
  return [...byPlace.values()].sort((a, b) => a.place - b.place);
}

/** The winner the big card shows (D-56): the latest waiting one. */
export function latestWaiting(now: GiveawayNow): GiveawayWinner | null {
  return now.winners.findLast(isWaiting) ?? null;
}

export const acceptedCount = (now: GiveawayNow): number => now.winners.filter((w) => w.state === "accepted").length;

export type ChipTone = "accent" | "good" | "warn" | null;
export interface HeadChip {
  text: string;
  tone: ChipTone;
  /** The red live dot, while entries are open. */
  live: boolean;
  icon?: "check";
}

/** The chip in the panel's head for each phase (D-55 "Open", "Closed", "Drawing"; D-56 "Winner drawn", "Answered", "No answer", "2 of 3 drawn", "3 drawn", "Done"; D-57 "Pick from chat", "Cancelled"). */
export function headChip(now: GiveawayNow | null): HeadChip | null {
  const phase = panelPhase(now);
  if (!now) return null;
  switch (phase) {
    case "idle":
      return null;
    case "open":
      return { text: "Open", tone: "accent", live: true };
    case "closed":
      return { text: now.kind === "pick" ? "Pick from chat" : "Closed", tone: null, live: false };
    case "drawing":
      return { text: "Drawing", tone: "accent", live: false };
    case "winner": {
      if (now.mode === "allAtOnce" && now.winnersWanted > 1) return { text: `${n(placeWinners(now).length)} drawn`, tone: "accent", live: false };
      const w = latestWaiting(now);
      if (w?.state === "answered") return { text: "Answered", tone: "good", live: false };
      if (w?.state === "timedOut") return { text: "No answer", tone: "warn", live: false };
      return { text: "Winner drawn", tone: "accent", live: false };
    }
    case "between":
      return { text: `${n(acceptedCount(now))} of ${n(now.winnersWanted)} drawn`, tone: "accent", live: false };
    case "done":
      return { text: "Done", tone: "good", live: false, icon: "check" };
    case "cancelled":
      return { text: spell("Cancelled"), tone: null, live: false };
  }
}

// ---------------------------------------------------------------- open (D-55)

export interface WayChip {
  key: string;
  text: string;
  icon?: "award";
  /** The command, set in type. */
  mono?: boolean;
}

/** D-55's chips: the ways in, the price, and who can enter. */
export function wayChips(now: GiveawayNow): WayChip[] {
  const chips: WayChip[] = [];
  if (now.ways.command) chips.push({ key: "command", text: now.ways.command, mono: true });
  if (now.ways.reward) chips.push({ key: "reward", text: `${now.ways.reward.title} · ${n(now.ways.reward.cost)}`, icon: "award" });
  if (now.ways.word) chips.push({ key: "word", text: `"${now.ways.word}" in a message` });
  if (now.price) chips.push({ key: "price", text: `Costs ${n(now.price.amount)} ${now.price.currency}` });
  if (now.whoWords) chips.push({ key: "who", text: now.whoWords });
  return chips;
}

/**
 * "12 in the last minute", worked out again as time passes: the Core's count is as it was when the state was last
 * sent, and nothing is sent while nobody enters (lesson 53). The list holds the last 50 who tried; while every one of
 * them came in during the last minute, more may have, so the Core's count is kept when it is higher.
 */
export function lastMinuteNow(now: GiveawayNow, nowMs: number): number {
  const since = nowMs - 60_000;
  const inRecent = now.recent.filter((r) => r.refused === null && r.at >= since).length;
  const listCovers = now.recent.length < GIVEAWAY_LIMITS.recent || now.recent.some((r) => r.at < since);
  return listCovers ? inRecent : Math.max(inRecent, now.lastMinute);
}

/** "214 entered · 12 in the last minute"; "143 in your chat now, lurkers too" for Pick someone in chat now. */
export function countWords(now: GiveawayNow, nowMs: number): string {
  if (now.kind === "pick") return "in your chat now, lurkers too";
  if (now.phase !== "open") return now.stillInChat === null ? "entered" : `entered · ${n(now.stillInChat)} still in chat`;
  const last = lastMinuteNow(now, nowMs);
  return last > 0 ? `entered · ${n(last)} in the last minute` : "entered";
}

/** How far through the open time it is, 0 to 1, for D-55's bar; null with no timer. */
export function openProgress(now: GiveawayNow, nowMs: number): number | null {
  if (now.phase !== "open" || now.endsAt === null) return null;
  const all = now.endsAt - now.openedAt;
  if (all <= 0) return 1;
  return Math.min(1, Math.max(0, (nowMs - now.openedAt) / all));
}

/** One row of D-55's list: how they came in, or why they weren't let in (the Core's words). */
export function entryHow(row: GiveawayEntryRow, now: GiveawayNow): { text: string; icon?: "award"; refused: boolean } {
  if (row.refused) return { text: `not let in: ${row.refused.why}`, refused: true };
  switch (row.via) {
    case "command":
      return { text: now.ways.command ?? "the command", refused: false };
    case "reward":
      return { text: "reward", icon: "award", refused: false };
    case "word":
      return { text: now.ways.word ? `said "${now.ways.word}"` : "the word", refused: false };
    case "chat":
      return { text: "in chat", refused: false };
    case "pretend":
      return { text: "pretend", refused: false };
  }
}

/** The newest row is marked while it is new (D-55's highlighted first row). */
export const ROW_NEW_MS = 10_000;

// ---------------------------------------------------------------- closed (D-55)

/** The saved giveaway a run is of, from the state; undefined for Pick someone in chat now or one deleted since. */
export function setupOf(saved: readonly GiveawaySetup[], now: GiveawayNow | null): GiveawaySetup | undefined {
  return now?.giveaway ? saved.find((g) => g.id === now.giveaway) : undefined;
}

/**
 * D-55 "Names on the wheel": whether the switch can be used, and its words. The Core's `wheelNo` says why not
 * ("more than 50 are in the draw", "the layout on air has no Wheel"); `on` is the giveaway's own choice to start with.
 */
export function wheelChoice(now: GiveawayNow, setup: GiveawaySetup | undefined): { usable: boolean; on: boolean; text: string } {
  if (now.wheelNo !== null) return { usable: false, on: false, text: `For 50 or fewer. The card shows the winner: ${now.wheelNo}.` };
  return { usable: true, on: setup?.drawLook === "wheel", text: `${n(now.count)} entered. Spins on the Wheel in your layout on air.` };
}

/**
 * D-57 "Twitch can't say who is in chat": a winner was drawn for a giveaway whose winners must still be in chat, and
 * Twitch didn't answer with its list, so nobody was left out for being away. Pretend giveaways never ask Twitch.
 */
export function inChatUnknown(now: GiveawayNow): boolean {
  if (now.pretend || now.kind !== "entries" || !now.inChatAsked) return false;
  const drawn = placeWinners(now);
  return drawn.length > 0 && drawn.every((w) => w.facts.inChat === null);
}

// ---------------------------------------------------------------- the winner (D-56)

export interface FactChip {
  text: string;
  tone: "good" | "warn" | null;
  icon?: "check";
}

/** What Twitch said about them at the draw: in chat, follows and since when, the account's age. Nothing it couldn't say. */
export function winnerFacts(w: GiveawayWinner, nowMs: number): FactChip[] {
  const chips: FactChip[] = [];
  if (w.facts.inChat === true) chips.push({ text: "In chat", tone: "good", icon: "check" });
  else if (w.facts.inChat === false) chips.push({ text: "Not in chat any more", tone: "warn" });
  if (w.facts.followedAt === null) chips.push({ text: "Doesn't follow", tone: null });
  else if (w.facts.followedAt !== undefined) chips.push({ text: `Follows · ${ageWords(w.facts.followedAt, nowMs)}`, tone: null });
  if (w.facts.accountCreatedAt !== undefined && w.facts.accountCreatedAt !== null)
    chips.push({ text: `Account · ${ageWords(w.facts.accountCreatedAt, nowMs)}`, tone: null });
  return chips;
}

/** The claim countdown: what the ring says, how full it is (1 at the draw, 0 at the end), and whether time ran out. */
export function claimLeft(w: GiveawayWinner, claimSeconds: number | null, nowMs: number): { text: string; fraction: number; out: boolean } | null {
  if (w.claimUntil === null || claimSeconds === null) return null;
  if (w.state === "timedOut") return { text: "0:00", fraction: 0, out: true };
  const left = Math.max(0, w.claimUntil - nowMs);
  return { text: clockLeft(left), fraction: Math.min(1, left / (claimSeconds * 1000)), out: false };
}

/** The line under the winner's name: "1 of 209 in the draw", "Answered after 18 seconds", "No word in chat in 60 seconds". */
export function winnerLine(w: GiveawayWinner, claimSeconds: number | null): { text: string; tone: "good" | "warn" | null } {
  if (w.state === "answered" && w.answeredAt !== null)
    return { text: `Answered after ${plural(Math.max(0, Math.round((w.answeredAt - w.drawnAt) / 1000)), "second")}`, tone: "good" };
  if (w.state === "timedOut") return { text: claimSeconds ? `No word in chat in ${plural(claimSeconds, "second")}` : "No word in chat", tone: "warn" };
  return { text: `1 of ${n(w.inDraw)} in the draw`, tone: null };
}

/** One row of the winners list (D-56 several winners): a place with its winner, or "Not drawn yet". */
export interface PlaceRow {
  place: number;
  winner: GiveawayWinner | null;
  /** "accepted", "answered", "0:31", "no answer", "waiting" */
  status: string;
  tone: "good" | "warn" | null;
}

export function placeRows(now: GiveawayNow, nowMs: number): PlaceRow[] {
  const winners = new Map(placeWinners(now).map((w) => [w.place, w]));
  const rows: PlaceRow[] = [];
  for (let place = 1; place <= now.winnersWanted; place++) {
    const w = winners.get(place) ?? null;
    if (!w) {
      rows.push({ place, winner: null, status: "Not drawn yet", tone: null });
      continue;
    }
    const claim = claimLeft(w, now.claimSeconds, nowMs);
    const status =
      w.state === "accepted"
        ? { status: "accepted", tone: null }
        : w.state === "answered"
          ? { status: "answered", tone: "good" as const }
          : w.state === "timedOut"
            ? { status: "no answer", tone: "warn" as const }
            : { status: claim ? claim.text : "waiting", tone: null };
    rows.push({ place, winner: w, ...status });
  }
  return rows;
}

// ---------------------------------------------------------------- done and cancelled

/** Cut at a word to at most about `max` characters, with "…" when cut. */
export function shortened(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** D-56 Accepted: "mossy_owl won", and what was said in chat. */
export function doneWords(now: GiveawayNow, setup: GiveawaySetup | undefined): { title: string; line: string; stored: string } {
  const names = placeWinners(now)
    .filter((w) => w.state === "accepted")
    .map((w) => w.user.name);
  const title = names.length === 0 ? "Nobody won" : `${listWords(names)} won`;
  const how = setup?.how.trim() ?? "";
  const line = now.pretend
    ? "Pretend: nothing was said in chat."
    : now.endedEarly
      ? `Ended with ${n(names.length)} of ${n(now.winnersWanted)} winners.`
      : how
        ? `"${shortened(how, 40)}" said in chat`
        : "The Accepted line was said in chat.";
  const whose = names.length === 1 ? `${names[0]}'s card` : "their cards";
  const stored = now.pretend
    ? "A pretend giveaway: nobody's card changes."
    : `In History and on ${whose}, stored locally on your computer; we have no access to it.`;
  return { title, line, stored };
}

/**
 * D-55's Cancel question, naming how much the yes gives back (lesson 99): how many Coins go back to how many people,
 * and how many redemptions are refunded, as the Core counts them now. The mod view (MV-19) asks with the same words.
 */
export function cancelQuestion(now: GiveawayNow): { title: string; body: string } {
  return giveawayCancelWords(now);
}

/** D-57 "Everything given back", and "2 redemptions couldn't be refunded" with their names. */
export function cancelledBanners(now: GiveawayNow): { given: { title: string; text: string }; refused: { title: string; text: string } | null } | null {
  const c = now.cancelled;
  if (!c) return null;
  const back: string[] = [];
  if (c.coins > 0) back.push(`${n(c.coins)} ${now.price?.currency ?? "Coins"} to ${plural(c.people, "person", "people")}`);
  if (c.rewards > 0) back.push(`${plural(c.rewards, "channel point redemption")} refunded on Twitch`);
  const given =
    back.length > 0
      ? { title: c.refused.length > 0 ? "Given back" : "Everything given back", text: `${listWords(back)}.` }
      : {
          title: spell("Cancelled"),
          text: now.pretend ? "A pretend giveaway: nothing to give back." : "Nothing had been spent to enter, so there was nothing to give back.",
        };
  const refused =
    c.refused.length > 0
      ? {
          title: `${plural(c.refused.length, "redemption")} couldn't be refunded`,
          text: `Twitch refused to refund ${c.refused.length === 1 ? "it" : "them"}, so ${c.refused.length === 1 ? "its" : "their"} points can't come back. ${listWords(c.refused)}.`,
        }
      : null;
  return { given, refused };
}

/** D-57 "Open again after a restart": "Sticker pack is still open". */
export function restoredBanner(now: GiveawayNow, nowMs: number): { title: string; text: string } | null {
  if (!now.restored || (now.phase !== "open" && now.phase !== "closed") || now.winners.length > 0) return null;
  const kept = `The ${plural(now.count, "entry", "entries")} ${now.count === 1 ? "is" : "are"} kept`;
  if (now.phase === "open")
    return {
      title: `${now.name} is still open`,
      text: `It was open when ShowSteward closed. ${kept}${now.endsAt !== null ? ` and entries close in ${clockLeft(now.endsAt - nowMs)}` : ""}.`,
    };
  return { title: `${now.name} is waiting for you`, text: `It was open when ShowSteward closed, too long ago to open again by itself. ${kept}.` };
}

// ---------------------------------------------------------------- nothing running (D-55)

/** "Last: 15 Dec, Sticker pack from my shop. mossy_owl, Rookwood and tin_can_tom won." */
export function lastResultLine(row: GiveawayHistoryRow | undefined, nowMs: number): string {
  if (!row) return "No giveaways yet. Run one and it shows here and in History.";
  const head = `Last: ${dayWords(row.at, nowMs)}, ${row.prize}${row.pretend ? " (pretend)" : ""}.`;
  if (row.outcome === "cancelled") return spelt`${head} Cancelled.`;
  if (row.outcome === "open") return `${head} Still running.`;
  if (row.winners.length === 0) return `${head} Nobody won.`;
  return `${head} ${listWords(row.winners.map((w) => w.name))} won.`;
}

/**
 * A Coins raffle running now (games.state), for the panel: "Coins raffle for 1,000: 12 joined, 0:18 left". A rehearsal's
 * says it is pretend, and what that means, as a pretend giveaway does.
 */
export function raffleLine(games: GamesState | null, nowMs: number): { text: string; pretend: string | null } | null {
  const r = games?.raffle;
  if (!r) return null;
  return {
    text: `${r.pretend ? "Pretend Coins raffle" : "Coins raffle"} for ${n(r.pot)}: ${n(r.joined)} joined, ${clockLeft(r.endsAt - nowMs)} left`,
    pretend: r.pretend ? RAFFLE_PRETEND : null,
  };
}
/** What a rehearsal's raffle is: the mod view (MV-19) says the same. */
export const RAFFLE_PRETEND = "A rehearsal: pretend viewers, no Coins move and nothing goes to Twitch chat.";

/** D-57 Pick someone in chat now's checks, as the `who` the Core takes. */
export function pickWho(followersOnly: boolean, watchMinutes: number | null): GiveawayWhoSettings {
  return {
    who: followersOnly ? "followers" : "anyone",
    followDays: null,
    only: { mods: false, vips: false, roles: [] },
    accountDays: null,
    watchMinutes,
    leaveOutPastWinners: false,
  };
}
/** D-57 "Watched at least 10 minutes". */
export const PICK_WATCH_MINUTES = 10;
/**
 * D-57 draws "96 of them follow you" under the count in chat. Twitch's list of who is in chat doesn't say who follows,
 * and finding out would mean asking Twitch about each person, so the count isn't shown or guessed: this says so.
 */
export const PICK_FOLLOWS_UNKNOWN = "How many of them follow you isn't shown: Twitch would have to be asked about each person.";

// ---------------------------------------------------------------- folded to one row (D-57)

/** Narrower than this, the panel folds to its head row, and pressing it opens the whole panel as a drawer (lesson 188). */
export const FOLD_BELOW_PX = 300;
export const isFolded = (width: number): boolean => width > 0 && width < FOLD_BELOW_PX;

/** The one button a folded panel keeps: what moves the giveaway on. */
export type FoldAction = "close" | "draw" | "accept" | "acceptAll" | "drawAnother";

/**
 * D-57 "On a narrow panel": the head's chip ("214 · 3:12") and the one button. Nothing running shows a raffle's
 * time left when one runs, else nothing.
 */
export function foldedRow(now: GiveawayNow | null, games: GamesState | null, nowMs: number): { chip: HeadChip | null; action: FoldAction | null } {
  const phase = panelPhase(now);
  if (!now || phase === "idle") {
    const r = games?.raffle;
    return {
      chip: r ? { text: `${r.pretend ? "Pretend raffle" : "Raffle"} · ${clockLeft(r.endsAt - nowMs)}`, tone: "accent", live: true } : null,
      action: null,
    };
  }
  switch (phase) {
    case "open":
      return {
        chip: { text: now.endsAt !== null ? `${n(now.count)} · ${clockLeft(now.endsAt - nowMs)}` : n(now.count), tone: "accent", live: true },
        action: "close",
      };
    case "closed":
      return { chip: { text: now.kind === "pick" ? `${n(now.count)} in chat` : `Closed · ${n(now.count)}`, tone: null, live: false }, action: "draw" };
    case "winner": {
      if (now.mode === "allAtOnce" && now.winnersWanted > 1) return { chip: headChip(now), action: "acceptAll" };
      const w = latestWaiting(now);
      const claim = w ? claimLeft(w, now.claimSeconds, nowMs) : null;
      const chip = headChip(now)!;
      return { chip: claim && !claim.out && w?.state === "waiting" ? { ...chip, text: `${chip.text} · ${claim.text}` } : chip, action: "accept" };
    }
    case "between":
      return { chip: headChip(now), action: "drawAnother" };
    default:
      return { chip: headChip(now), action: null };
  }
}

// ---------------------------------------------------------------- the viewer card (D-09-won, S-46)

/** D-09-won: "Elden Ring key (Steam), 22 Dec" and "Sticker pack from my shop, 15 Dec · entered 6 giveaways"; null when they never entered. */
export function wonTile(viewer: GiveawayViewer | null, nowMs: number): { label: string; value: string; note: string | null } | null {
  if (!viewer || (viewer.entered === 0 && viewer.won.length === 0)) return null;
  const entered = `entered ${plural(viewer.entered, "giveaway")}`;
  const [first, ...rest] = viewer.won;
  if (!first) return { label: "Giveaways", value: `${entered.charAt(0).toUpperCase()}${entered.slice(1)}`, note: null };
  const shown = rest.slice(0, 3).map((w) => `${w.prize}, ${dayWords(w.at, nowMs)}`);
  const more = rest.length > 3 ? [`${n(rest.length - 3)} more`] : [];
  const note = [[...shown, ...more].join("; "), entered].filter(Boolean).join(" · ");
  return { label: "Won", value: `${first.prize}, ${dayWords(first.at, nowMs)}`, note };
}
