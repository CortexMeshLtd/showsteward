/**
 * Small pieces the mod view's desk shares (decision record 64): versions for "someone else changed it first" (MV-10),
 * and the words of times and lists in D-50 and D-51.
 */

/**
 * A version of what a mod sees of something (a wheel, the games, a reward, a quote, the title): FNV-1a over its JSON,
 * as a whole number. A change only to what mods never see (a wheel's command) leaves it as it was, so it never stops a
 * mod's change to the rest; any change they can see makes a new one.
 */
export function versionOf(value: unknown): number {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** "20:55", in the streamer's own time. */
export function clockWords(at: number): string {
  return new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "Today 09:40", "Yesterday 23:52", "20 Dec 23:52" (D-51's question). */
export function whenWords(at: number, now: number): string {
  const day = (t: number): string => new Date(t).toDateString();
  if (day(at) === day(now)) return `Today ${clockWords(at)}`;
  if (day(at) === day(now - 24 * 60 * 60 * 1000)) return `Yesterday ${clockWords(at)}`;
  return `${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${clockWords(at)}`;
}

/** "Minecraft, Stardew, Tetris": a list in words, cut short with how many more there are. */
export function listWords(items: readonly string[], most = 6): string {
  if (items.length <= most) return items.join(", ");
  return `${items.slice(0, most).join(", ")} and ${items.length - most} more`;
}

/** "1 change", "3 changes". */
export const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;

/** Cuts text to `max` characters, with "…" when it was longer. */
export const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** "10 minutes", "1 hour", "2 weeks": a time-out's length. */
export function lengthWords(seconds: number): string {
  const units: [number, string, string][] = [
    [7 * 24 * 3600, "week", "weeks"],
    [24 * 3600, "day", "days"],
    [3600, "hour", "hours"],
    [60, "minute", "minutes"],
  ];
  for (const [size, one, many] of units) if (seconds >= size && seconds % size === 0) return plural(seconds / size, one, many);
  return plural(seconds, "second", "seconds");
}
