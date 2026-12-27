/**
 * "Chat went wild" (S-45): many more people chatting in the minute just gone than, on average, in a
 * minute of the stream's 10 before it. It counts people, not messages, so one person sending a lot
 * doesn't count, and it compares the stream with itself, so it works for small channels too.
 *
 * Kept in memory only. It is told when it could first hear the stream's chat (the stream's start, or later when
 * ShowSteward was opened or restarted during it): it judges only WILD_NEEDS_MS after that, and minutes before it
 * are not counted as quiet ones.
 */
import { RECAP_LIMITS, RECAP_WILD } from "@showsteward/protocol";

export interface ChatLine {
  readonly at: number;
  /** Who said it: their Twitch id. */
  readonly who: string;
  readonly text: string;
}

export interface WildMoment {
  /** When the busy minute began. */
  readonly at: number;
  /** How many times as many people as usual, rounded down. */
  readonly times: number;
  readonly quotes: string[];
}

/** Chat this long into a stream (and into hearing it) before it is judged, so the hellos as a stream starts aren't a moment. */
export const WILD_NEEDS_MS = 5 * 60_000;

export interface WildWatch {
  /** A chat line. `heardFrom`: when its chat could first be heard. Returns the minute as a moment while it is wild. */
  line(line: ChatLine, heardFrom: number): WildMoment | null;
  /** The stream came back after a drop: what was before doesn't count. */
  clear(): void;
}

const MINUTE = RECAP_WILD.windowMs;
const BEFORE = RECAP_WILD.baselineMs / MINUTE;

/** Up to two things most people said, each said by two people or more, as the first of them wrote it. */
export function quotesOf(lines: readonly ChatLine[]): string[] {
  const said = new Map<string, { text: string; who: Set<string>; first: number }>();
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, " ").trim();
    if (!text || text.startsWith("!") || [...text].length > RECAP_LIMITS.quote) continue;
    const key = text.toLowerCase().replace(/[!?.]+$/u, "");
    const entry = said.get(key) ?? { text, who: new Set<string>(), first: line.at };
    entry.who.add(line.who);
    said.set(key, entry);
  }
  return [...said.values()]
    .filter((e) => e.who.size >= 2)
    .sort((a, b) => b.who.size - a.who.size || a.first - b.first)
    .slice(0, RECAP_LIMITS.quotes)
    .map((e) => e.text);
}

export function createWildWatch(): WildWatch {
  /** The last minute's lines, oldest first. */
  let recent: ChatLine[] = [];
  /** Who chatted in each whole minute (by its number since the Unix epoch), for the 10 before. */
  const minutes = new Map<number, Set<string>>();
  return {
    line(line, heardFrom) {
      recent.push(line);
      if (recent[0]!.at <= line.at - MINUTE) recent = recent.filter((l) => l.at > line.at - MINUTE);
      const now = Math.floor(line.at / MINUTE);
      const who = minutes.get(now) ?? new Set<string>();
      who.add(line.who);
      minutes.set(now, who);
      for (const m of minutes.keys()) if (m < now - BEFORE - 2) minutes.delete(m);
      if (line.at - heardFrom < WILD_NEEDS_MS) return null;
      const people = new Set(recent.map((l) => l.who)).size;
      if (people < RECAP_WILD.people) return null;
      // The whole minutes before the one just gone, from when chat could be heard: a quiet one counts as nobody.
      const first = Math.max(now - 1 - BEFORE, Math.ceil(heardFrom / MINUTE));
      let total = 0;
      let counted = 0;
      for (let m = first; m < now - 1; m++, counted++) total += minutes.get(m)?.size ?? 0;
      const usual = Math.max(counted === 0 ? 0 : total / counted, 1);
      const times = Math.floor(people / usual);
      if (times < RECAP_WILD.times) return null;
      return { at: recent[0]!.at, times, quotes: quotesOf(recent) };
    },
    clear() {
      recent = [];
      minutes.clear();
    },
  };
}
