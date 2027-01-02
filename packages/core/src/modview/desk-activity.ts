/**
 * Which of Activity's lines a mod sees (MV-16; owner, 2026-12-27): alerts, what mods did, and
 * what happened on stream, such as going live. Everything else is the streamer's own: what an AI assistant or a deck did,
 * recordings, backups, Discord, the mixer, music folders, and connections. A list of what is sent, not of what is held
 * back, so a new kind of line stays the streamer's until it is put here (lesson 31).
 */
import type { ActivityEntry, ActivityIcon } from "@showsteward/protocol";

/** How the id of "BlockByBlockBea gave you the mod view" starts: which channels the streamer mods for is their own. */
export const GIVEN_LINE = "given:";

/** The stream going live and ending, an ad break, and a new title or category (activity/describe.ts). */
const STREAM_ICONS: readonly ActivityIcon[] = ["play", "stop", "megaphone", "edit"];
/** Lines of ShowSteward's own that are about the stream, by how their ids start (activity/activity.ts). */
const STREAM_LINES = ["chat:", "giveaway:", "panic:", "points:", "quote:", "raid-welcome:", "refund:", "regular:", "show:", "wheel:"];

/** Whether a line is one for mods. */
export function forMods(entry: ActivityEntry): boolean {
  if (entry.test) return false;
  const itself = entry.eventId !== null && entry.eventId === entry.id;
  switch (entry.group) {
    case "alerts":
      return true;
    case "mod":
      return !entry.id.startsWith(GIVEN_LINE);
    case "system":
      return (itself || entry.id.startsWith("chat:")) && STREAM_ICONS.includes(entry.icon);
    case "other":
      // A command or a timer; not what the streamer, a deck or an assistant set off by hand.
      if (entry.id.startsWith("run:hand:")) return false;
      if (entry.id.startsWith("run:")) return entry.icon === "command" || entry.icon === "clock";
      return itself || STREAM_LINES.some((start) => entry.id.startsWith(start));
  }
}

/**
 * A line's words for a mod's page. Activity speaks to the streamer, so its "You spun Wheel" would read there as the mod's
 * own doing: the streamer is named instead. Only the words ShowSteward itself writes are changed, each by where it stands:
 * never a name, or something a viewer wrote, that has "you" in it.
 */
export function wordsForMods(entry: Pick<ActivityEntry, "words" | "forMods">, streamer: string | null): string {
  const start = streamer ?? "The streamer";
  const inside = streamer ?? "the streamer";
  return (entry.forMods ?? entry.words)
    .map(({ text, bold }, i) => {
      if (i === 0 && (text === "You" || (!bold && text.startsWith("You ")))) return start + text.slice(3);
      if (bold) return text === "you" ? inside : text;
      // Giveaways, raffles and shout-outs, and the line for #sounds.
      return text
        .replace(/ by you(?=$|:)/, () => ` by ${inside}`)
        .replace(/^ shouted you out/, () => ` shouted ${inside} out`)
        .replace(/^: the (link to your list was|names of your sounds were) sent$/, (line) => line.replace("your", () => `${inside}'s`));
    })
    .join("");
}
