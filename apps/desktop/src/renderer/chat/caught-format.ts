/** Wording and working-out for the messages the chat filters took out (D-40), in the Chat panel and in Activity. Pure. */
import {
  CAUGHT_WHAT,
  CHAT_FILTER_IDS,
  CHAT_FILTER_LIMITS,
  type ChatCaught,
  type ChatFilterAnswerParams,
  type ChatFilterId,
  type ChatPanelEntry,
} from "@showsteward/protocol";
import { lengthWords } from "./chat-people.js";

/** "When more than five are taken out within a minute they fold into one line." */
export const FOLD_OVER = 5;
export const FOLD_MS = 60_000;

export type CaughtEntry = ChatPanelEntry & { caught: ChatCaught };
export const isCaught = (entry: ChatPanelEntry): entry is CaughtEntry => !!entry.caught;

/** What the panel draws, top to bottom: a line of chat, or many caught messages as one line in the first one's place. */
export type ChatRow = { key: string; entry: ChatPanelEntry; fold: null } | { key: string; entry: CaughtEntry; fold: CaughtEntry[] };

export function chatRows(lines: readonly ChatPanelEntry[]): ChatRow[] {
  const caught = lines.filter(isCaught);
  const folds = new Map<string, CaughtEntry[]>();
  const folded = new Set<string>();
  for (let from = 0, to = 0; from < caught.length;) {
    while (to < caught.length && caught[to]!.at < caught[from]!.at + FOLD_MS) to++;
    if (to - from <= FOLD_OVER) {
      from++;
      continue;
    }
    const fold = caught.slice(from, to);
    folds.set(fold[0]!.key, fold);
    for (const entry of fold) folded.add(entry.key);
    from = to;
  }
  return lines.flatMap((entry): ChatRow[] => {
    const fold = folds.get(entry.key);
    if (fold) return [{ key: `fold:${entry.key}`, entry: fold[0]!, fold }];
    return folded.has(entry.key) ? [] : [{ key: entry.key, entry, fold: null }];
  });
}

// ---------- one message ----------

/** "deleted: a link", beside a message that is shown again. */
const NOTE: Readonly<Record<ChatFilterId, string>> = {
  swearing: "a swear word",
  links: "a link",
  capitals: "capitals",
  emotes: "too many emotes",
};
/** The filters' names, as on S-34. */
const FILTER_NAME: Readonly<Record<ChatFilterId, string>> = { swearing: "Swearing", links: "Links", capitals: "Capitals", emotes: "Emote spam" };

/** "Deleted a link from", then the name, then " and timed them out for 10 minutes.". */
export function caughtWords(caught: ChatCaught): { before: string; after: string } {
  const { status, filter, timeoutSeconds } = caught;
  return {
    before: `${status === "deleting" ? "Deleting" : "Deleted"} ${CAUGHT_WHAT[filter]} from `,
    after: timeoutSeconds > 0 ? ` and timed them out for ${lengthWords(timeoutSeconds)}.` : ".",
  };
}

/** What was done about it since; null for nothing. */
export function caughtSince(caught: ChatCaught): string | null {
  if (caught.letThrough) return "You let them post it";
  return caught.timeoutUndone ? "Time-out undone" : null;
}

export const caughtNote = (caught: ChatCaught): string => `${caught.status === "failed" ? "not deleted" : "deleted"}: ${NOTE[caught.filter]}`;
export const notDeletedWords = (caught: ChatCaught): string =>
  `${FILTER_NAME[caught.filter]} caught this, but ${caught.flood ? "ShowSteward" : "Twitch"} did not delete it`;

/** Twitch has not allowed messages to be deleted: said once, not for each message. */
export const waitsForPermission = (caught: ChatCaught, needs: boolean): boolean => needs && caught.status === "failed" && caught.feature !== null;

/** When the time-out it came with ends by itself; null when there is none to undo. */
export const timeoutEnds = (caught: ChatCaught): number | null =>
  caught.timeoutSeconds > 0 && !caught.timeoutUndone ? caught.at + caught.timeoutSeconds * 1000 : null;

/** Whether links to the site are allowed already ("Always allow" was pressed, here or in the Studio). */
export function siteAllowed(site: string | null, sites: readonly string[]): boolean {
  return site !== null && sites.some((allowed) => site === allowed || site.endsWith(`.${allowed}`));
}

export interface CaughtButton {
  answer: ChatFilterAnswerParams["answer"];
  label: string;
}

/** The buttons after "Show it". While they are timed out, only that can be undone: they could not post anything. */
export function caughtButtons(caught: ChatCaught, now: { timedOut: boolean; siteAllowed: boolean }): CaughtButton[] {
  if (caught.status === "failed") return [{ answer: "delete-again", label: "Try again" }];
  if (now.timedOut) return [{ answer: "undo-timeout", label: "Undo time-out" }];
  if (caught.filter !== "links") return [];
  const buttons: CaughtButton[] = [];
  if (!caught.letThrough) buttons.push({ answer: "let-through", label: "Let them post it" });
  if (caught.site !== null && !now.siteAllowed) buttons.push({ answer: "allow-site", label: `Always allow ${caught.site}` });
  return buttons;
}

// ---------- many at once ----------

/** One of a wave's buttons on its summary line, and the messages it answers. */
export interface FoldButton extends CaughtButton {
  messageIds: string[];
}

/**
 * UX-109: a wave's buttons, once each on its summary line (the opened lines show only the messages): Let them post it
 * for every link not yet let through, Always allow for each site not yet allowed, Undo time-out for every time-out still
 * running. Try again is the summary's own already. `timedOut`: whether a message's time-out is still running now.
 */
export function foldButtons(fold: readonly CaughtEntry[], now: { timedOut: (caught: ChatCaught) => boolean; sites: readonly string[] }): FoldButton[] {
  const buttons = new Map<string, FoldButton>();
  /** Who each button already answers for: letting a person post, or undoing their time-out, is done once for them. */
  const people = new Map<string, Set<string>>();
  for (const { caught } of fold) {
    if (caught.status === "failed") continue;
    for (const b of caughtButtons(caught, { timedOut: now.timedOut(caught), siteAllowed: siteAllowed(caught.site, now.sites) })) {
      const key = `${b.answer}:${b.label}`;
      const known = buttons.get(key);
      const done = people.get(key) ?? new Set<string>();
      people.set(key, done);
      // Allowing a site once allows it for all of them.
      if (done.has(caught.userId) || (known && b.answer === "allow-site")) continue;
      done.add(caught.userId);
      if (known) known.messageIds.push(caught.messageId);
      else buttons.set(key, { ...b, messageIds: [caught.messageId] });
    }
  }
  const order: readonly CaughtButton["answer"][] = ["undo-timeout", "let-through", "allow-site"];
  return [...buttons.values()]
    .sort((x, y) => order.indexOf(x.answer) - order.indexOf(y.answer))
    .map((b) => (b.answer === "undo-timeout" && b.messageIds.length > 1 ? { ...b, label: "Undo time-outs" } : b));
}

const TALLY: Readonly<Record<ChatFilterId, readonly [one: string, many: string]>> = {
  swearing: ["swear word", "swear words"],
  links: ["link", "links"],
  capitals: ["capitals", "capitals"],
  emotes: ["emote spam", "emote spam"],
};

/**
 * "Deleted 14 messages from 9 people in the last minute: 12 links, 2 capitals." `live`: its minute is
 * not over. `cut`: the panel keeps no more than it holds, so there may have been more.
 */
export function foldWords(fold: readonly CaughtEntry[], { live, cut = false }: { live: boolean; cut?: boolean }): string {
  const failed = fold.filter((e) => e.caught.status === "failed");
  const counted = failed.length === fold.length ? failed : fold.filter((e) => e.caught.status !== "failed");
  const did = counted === failed ? "The filters caught" : counted.some((e) => e.caught.status === "deleting") ? "Deleting" : "Deleted";
  const people = new Set(counted.map((e) => e.caught.userId));
  const from = people.size === 1 ? counted[0]!.caught.name : `${people.size} people`;
  const when = live ? "in the last minute" : "within a minute";
  const more = cut ? " or more" : "";
  const tally = CHAT_FILTER_IDS.flatMap((id) => {
    const count = counted.filter((e) => e.caught.filter === id).length;
    return count === 0 ? [] : [{ id, count, text: `${count} ${TALLY[id][count === 1 ? 0 : 1]}` }];
  }).sort((a, b) => b.count - a.count);
  const messages = `${counted.length}${more} ${counted.length === 1 && !cut ? "message" : "messages"}`;
  const sentence = cut ? `${did} ${messages} ${when}.` : `${did} ${messages} from ${from} ${when}: ${tally.map((t) => t.text).join(", ")}.`;
  // Those ShowSteward left as too many came, and those Twitch would not delete.
  const left = failed.filter((e) => e.caught.flood).length;
  const refused = failed.length - left;
  const rest = counted === failed ? "" : " more";
  return [
    sentence,
    ...(left > 0 ? [left === fold.length ? "Too many came at once to delete one by one." : `${left}${rest} came too fast to delete one by one.`] : []),
    ...(refused > 0 ? [refused === fold.length ? "Twitch did not delete them." : `Twitch did not delete ${refused}${rest}.`] : []),
  ].join(" ");
}

/** The panel holds as many caught messages as it can, and this is the oldest of them. */
export const foldIsCut = (fold: readonly CaughtEntry[], lines: readonly ChatPanelEntry[]): boolean => {
  const caught = lines.filter(isCaught);
  return caught.length >= CHAT_FILTER_LIMITS.maxCaught && caught[0]?.key === fold[0]?.key;
};
