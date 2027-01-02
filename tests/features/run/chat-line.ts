/** What a line of the Chat panel says, where the panel has no page: the words its page has for it. Here, as every area may read one. */
import { caughtNote } from "../../../apps/desktop/src/renderer/chat/caught-format.js";
import {
  displayName,
  heldNote,
  heldSystemLine,
  lineBadges,
  lineNote,
  linkAllowedNote,
  waitingHeld,
} from "../../../apps/desktop/src/renderer/chat/chat-format.js";
import type { ChatPanelEntry } from "../../../packages/protocol/src/index.js";

export interface Line {
  who: string;
  says: string;
  /** What has become of it, and where it is from. */
  marks: string[];
  /** Who they are, and whether it is their first: only told of where a scenario speaks of it. */
  about: string[];
}
const mine = (words: string): string => words.replace(/ by you$/, " by me");
export function lineOf(entry: ChatPanelEntry): Line {
  const { notice, event, caught, held, source } = entry;
  const none = { who: "", marks: [], about: [] };
  if (notice) return { ...none, says: notice };
  const who = displayName(entry);
  if (event) return { ...none, says: `${entry.user ? `${who} ` : ""}${event.words}`, marks: entry.text ? [`beneath: ${entry.text}`] : [] };
  const badges = lineBadges(entry).map(({ label }) => label);
  const allowed = linkAllowedNote(entry);
  return {
    who,
    says: entry.text,
    marks: [
      ...(source ? [`from ${source.name}`] : []),
      ...(waitingHeld(entry) ? ["held"] : held?.state === "denied" ? [heldSystemLine(entry)!.replace(/^You denied.*/, "denied by me")] : []),
      ...[heldNote(held)].flatMap((one) => (one ? [mine(one)] : [])),
      ...(allowed ? [allowed] : []),
      // One a filter caught says only that, whoever took it out.
      ...(caught ? [caughtNote(caught)] : []),
      ...[caught ? null : lineNote(entry)?.text].flatMap((one) => (one ? [one === "Removed by a moderator" ? "removed" : one] : [])),
      ...badges.filter((one) => one === "ShowSteward"),
    ],
    about: badges.filter((one) => one !== "ShowSteward"),
  };
}
