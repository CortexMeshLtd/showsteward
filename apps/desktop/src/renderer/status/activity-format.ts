/**
 * Wording and working-out for the dashboard's Activity panel (mock-ups D-19 to D-22, D-25, D-28).
 * Pure. The Core words each entry (`activity.log`); this joins an entry to the queue's plays (Held,
 * In the catch-up, Skipped, and Replay while the queue still has the play), filters by tab, keeps
 * the list in order as entries arrive, and builds D-22's "Run now" list.
 */
import {
  ACTIVITY_CAUGHT,
  CATCH_UP_EVENT,
  keepActivity,
  type ActivityChange,
  type ActivityEntry,
  type ActivityOffer,
  type ChatCaught,
  type QueueOutcome,
  type QueueState,
  type RuleView,
} from "@showsteward/protocol";
import { notShownWords } from "./alert-queue-format.js";

// ---------- the list ----------

/** The first message replaces the list; later ones add entries on top. Newest first, each id once, at most what the Core keeps. */
export function mergeActivity(current: readonly ActivityEntry[], change: ActivityChange): ActivityEntry[] {
  if (change.replace) return keepActivity([...change.entries].sort((a, b) => b.at - a.at));
  const fresh = new Map(change.entries.map((e) => [e.id, e]));
  const kept = current.filter((e) => !fresh.has(e.id));
  return keepActivity([...fresh.values(), ...kept].sort((a, b) => b.at - a.at));
}

/** D-19's tabs. */
export const ACTIVITY_TABS = [
  { id: "all", label: "All" },
  { id: "alerts", label: "Alerts" },
  { id: "mod", label: "Mod" },
  { id: "system", label: "System" },
] as const;
export type ActivityTab = (typeof ACTIVITY_TABS)[number]["id"];

/**
 * All shows everything; the others show their own group ("other": commands, redemptions and timers, under All only).
 * What mods did from the mod view is in the Mod tab too (D-50).
 */
export function filterActivity(entries: readonly ActivityEntry[], tab: ActivityTab): ActivityEntry[] {
  if (tab === "all") return entries.slice();
  return entries.filter((e) => e.group === tab || (tab === "mod" && e.mod !== undefined));
}

/** What the list says when there is nothing to show. All, before anything happened, is D-25's line. */
export function emptyText(tab: ActivityTab, anything: boolean): string {
  if (!anything || tab === "all") return "Follows, subs, donations and commands will appear here.";
  if (tab === "alerts") return "No alerts yet. Follows, subs, cheers, raids and donations will appear here.";
  if (tab === "mod") return "Nothing from your moderators yet. Bans, timeouts and deleted messages will appear here.";
  return "Nothing here yet. The stream starting and ending, connections and anything that went wrong will appear here.";
}

// ---------- the queue's plays (D-20, D-28) ----------

/** What the queue knows about the plays behind one event. */
export interface EventPlay {
  /** It is a catch-up itself (D-28), above the alerts it named. */
  catchUp: boolean;
  /** Waiting while alerts are held (D-28 "Held"). */
  held: boolean;
  /** Playing now. */
  playing: boolean;
  /** The newest play the queue remembers, for Replay; null when it has gone from the queue's recent list. */
  recent: Pick<QueueOutcome, "jobId" | "label" | "outcome" | "reason" | "test"> | null;
}

/** Each event's plays, from every lane that shows on stream (alerts, full-screen effects, sounds). */
export function eventPlays(queue: QueueState | null): Map<string, EventPlay> {
  const plays = new Map<string, EventPlay>();
  if (!queue) return plays;
  const get = ({ eventId, eventType }: { eventId: string; eventType: string }): EventPlay => {
    let play = plays.get(eventId);
    if (!play) {
      play = { catchUp: eventType === CATCH_UP_EVENT, held: false, playing: false, recent: null };
      plays.set(eventId, play);
    }
    return play;
  };
  for (const lane of queue.lanes) {
    if (lane.id === "chat") continue;
    for (const item of lane.running) get(item).playing = true;
    if (lane.held) for (const item of lane.queued) get(item).held = true;
    // Newest first: the first one seen for an event is its newest play. Alerts come before effects.
    for (const outcome of lane.recent) {
      // A wheel's spin can't be replayed: the event's own alert keeps its Replay.
      if (outcome.noReplay) continue;
      const play = get(outcome);
      play.recent ??= { jobId: outcome.jobId, label: outcome.label, outcome: outcome.outcome, reason: outcome.reason, test: outcome.test };
    }
  }
  return plays;
}

const OUTCOME_NOTES: Readonly<Partial<Record<QueueOutcome["outcome"], string>>> = {
  dropped: "Did not play",
  skipped: "Skipped",
  "timed-out": "Waited too long",
  bundled: "Joined with other follows",
};

/** How one entry shows: its chip, a short note after the words, and Replay. */
export interface EntryLook {
  /** "Held" (amber), "In the catch-up", "Playing" or "Test"; null for none. */
  chip: { text: string; tone: "warn" | "accent" | null } | null;
  /** "Skipped", "Waited too long": what happened to its alert, when it did not play. */
  note: string | null;
  /** Replay plays this job again; null when there is nothing to replay. */
  replay: { jobId: string; label: string } | null;
}

export function entryLook(entry: ActivityEntry, plays: ReadonlyMap<string, EventPlay>): EntryLook {
  const play = entry.eventId ? plays.get(entry.eventId) : undefined;
  const testChip = entry.test ? { text: "Test", tone: null } : null;
  if (!play) return { chip: testChip, note: null, replay: null };
  if (play.held) return { chip: { text: "Held", tone: "warn" }, note: null, replay: null };
  const recent = play.recent;
  const chip = play.playing
    ? { text: "Playing", tone: "accent" as const }
    : recent?.outcome === "caught-up"
      ? { text: "In the catch-up", tone: null }
      : testChip;
  return {
    chip,
    note: recent?.outcome === "not-shown" ? notShownWords(recent.reason) : recent ? (OUTCOME_NOTES[recent.outcome] ?? null) : null,
    replay: recent && !play.playing ? { jobId: recent.jobId, label: recent.label } : null,
  };
}

/** How many of the alerts a catch-up named are listed before the rest are folded into one line (D-28). */
export const CAUGHT_UP_SHOWN = 4;

/** One line of the feed: an entry, or "and 4 more in the catch-up", which shows them where they are. */
export type FeedRow = { entry: ActivityEntry; fold?: never } | { entry?: never; fold: { key: string; text: string; open: boolean } };

/**
 * D-28: under a catch-up, the newest four alerts it named and one line for the rest. Two or more are folded, as one
 * alone would take the same line. `open`: the folds that were opened, by their key, which stays the same as entries come.
 */
export function feedRows(entries: readonly ActivityEntry[], plays: ReadonlyMap<string, EventPlay>, open: ReadonlySet<string>): FeedRow[] {
  /** The catch-up the alerts below it belong to; with it gone from the list, the ones left are together. */
  let key = "";
  let caught: number[] = [];
  const folded = new Set<number>();
  /** Where each fold's line goes: before the first alert it is about. */
  const folds = new Map<number, NonNullable<FeedRow["fold"]>>();
  const end = (): void => {
    const rest = caught.slice(CAUGHT_UP_SHOWN);
    if (rest.length > 1) {
      const isOpen = open.has(key);
      if (!isOpen) for (const at of rest) folded.add(at);
      folds.set(rest[0]!, { key, text: `and ${rest.length} more in the catch-up`, open: isOpen });
    }
    caught = [];
  };
  entries.forEach((entry, at) => {
    const play = entry.eventId ? plays.get(entry.eventId) : undefined;
    if (play?.catchUp) {
      end();
      key = entry.id;
    } else if (play && !play.held && !play.playing && play.recent?.outcome === "caught-up") caught.push(at);
  });
  end();
  return entries.flatMap((entry, at): FeedRow[] => {
    const fold = folds.get(at);
    return [...(fold ? [{ fold }] : []), ...(folded.has(at) ? [] : [{ entry }])];
  });
}

/** The message a chat filter took out that an entry is about (D-40), by its Twitch id; null for every other entry. */
export const caughtMessageId = (entry: Pick<ActivityEntry, "id">): string | null =>
  entry.id.startsWith(ACTIVITY_CAUGHT) ? entry.id.slice(ACTIVITY_CAUGHT.length) : null;

/** The Core's caught messages by id. One that has not changed stays the same object, so its line is not drawn again. */
export function caughtById(newest: readonly ChatCaught[], before: ReadonlyMap<string, ChatCaught>): Map<string, ChatCaught> {
  return new Map(
    newest.map((caught) => {
      const known = before.get(caught.messageId);
      const same = known && (Object.keys(caught) as (keyof ChatCaught)[]).every((key) => known[key] === caught[key]);
      return [caught.messageId, same ? known : caught];
    }),
  );
}

/** The button an entry offers besides Replay. */
export function offerLabel(offer: ActivityOffer | null): string | null {
  switch (offer) {
    case "start-recording":
      return "Start recording";
    case "stop-recording":
      return "Stop recording";
    case "obs-settings":
      return "Open OBS settings";
    case "read-aloud":
    case "plex":
    case "music-folder":
      return "Fix";
    case "shield-mode":
      return "Turn on shield mode";
    case "open-card":
      return "Open";
    case "mixer":
      return "Open the mixer";
    default:
      return null;
  }
}

/** The whole line as one string, for a screen reader's name of Replay ("Replay mossy_owl followed"). */
export const entryText = (entry: ActivityEntry): string => entry.words.map((w) => w.text).join("");

// ---------- D-22 "Run now" ----------

export interface RunNowItem {
  /** The rule's id (a timer's is its timed message's too). */
  id: string;
  /** "!hype", "Confetti burst", "Ko-fi link". */
  label: string;
  kind: "command" | "rule" | "timer" | "wheel" | "raffle";
  /** The note on the right: "command", "rule", "timer", "wheel", "raffle". */
  hint: string;
}

/** Most items the menu lists at once; typing narrows them. */
export const RUN_NOW_SHOWN = 30;

const ORDER: Readonly<Record<RunNowItem["kind"], number>> = { command: 0, rule: 1, timer: 2, wheel: 3, raffle: 4 };

/** Decision 68: Run now's Coins raffle, with the usual pot and time (S-51), listed while the raffle is switched on. */
export const RAFFLE_RUN_ITEM: RunNowItem = { id: "raffle", label: "Start a Coins raffle", kind: "raffle", hint: "raffle" };

/**
 * D-22: the commands, rules of your own and timers that are switched on, matching what was typed. Alerts and rewards are left out: they need their event.
 * Decision record 58 (S-44): then "Spin Forfeits" for each wheel switched on. Decision 68: then "Start a Coins raffle"
 * while the raffle is switched on in Games (`raffle`).
 */
export function runNowItems(
  rules: readonly RuleView[],
  query: string,
  wheels: readonly { id: string; name: string }[] = [],
  raffle = false,
): { items: RunNowItem[]; more: number } {
  const q = query.trim().replace(/^!/, "").toLowerCase();
  const all: RunNowItem[] = [];
  for (const { rule } of rules) {
    if (!rule.enabled) continue;
    if (rule.kind === "command") {
      const command = rule.triggers.find((t) => t.command)?.command;
      if (command) all.push({ id: rule.id, label: `!${command.name}`, kind: "command", hint: "command" });
    } else if (rule.kind === "custom") all.push({ id: rule.id, label: rule.name, kind: "rule", hint: "rule" });
    else if (rule.kind === "timer") all.push({ id: rule.id, label: rule.name, kind: "timer", hint: "timer" });
  }
  for (const wheel of wheels) all.push({ id: wheel.id, label: `Spin ${wheel.name}`, kind: "wheel", hint: "wheel" });
  if (raffle) all.push(RAFFLE_RUN_ITEM);
  const found = all
    .filter((i) => !q || i.label.toLowerCase().replace(/^!/, "").includes(q))
    .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.label.localeCompare(b.label, "en-GB"));
  return { items: found.slice(0, RUN_NOW_SHOWN), more: Math.max(0, found.length - RUN_NOW_SHOWN) };
}

/** What Run now says when nothing is listed. */
export function runNowEmpty(query: string, anyRules: boolean): string {
  if (!anyRules) return "No commands, rules or timers are switched on yet. Make one in Studio.";
  return `Nothing matches "${query.trim().slice(0, 40)}".`;
}

/** One line of Run now's list: something to run, or (item null) a line that says something and does nothing. */
export interface RunNowLine {
  item: RunNowItem | null;
  label: string;
}

/**
 * Run now's list as the lines of a menu (UX-009, when Run now has moved into Activity's More menu): what can be run,
 * then "and 4 more: type to find them"; or one line saying why there is nothing, "Looking…" until the list has come.
 */
export function runNowLines(
  rules: readonly RuleView[] | null,
  query: string,
  wheels: readonly { id: string; name: string }[] = [],
  raffle = false,
): RunNowLine[] {
  if (!rules) return [{ item: null, label: "Looking…" }];
  const { items, more } = runNowItems(rules, query, wheels, raffle);
  if (items.length === 0) return [{ item: null, label: runNowEmpty(query, runNowItems(rules, "", wheels, raffle).items.length > 0) }];
  return [...items.map((item) => ({ item, label: item.label })), ...(more > 0 ? [{ item: null, label: `and ${more} more: type to find them` }] : [])];
}

/** Decision 68 (D-57 "In Activity"): giveaway and Coins raffle lines have the accent gift; a line with a tone keeps its own colour. */
export const GIVEAWAY_ENTRY = "giveaway:";
export function entryClass(entry: Pick<ActivityEntry, "id" | "tone">): string {
  if (entry.tone) return `ev ${entry.tone}`;
  return entry.id.startsWith(GIVEAWAY_ENTRY) ? "ev ev-giveaway" : "ev";
}
