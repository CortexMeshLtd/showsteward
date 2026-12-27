/** "every alert but Cheer", "Cheer and 2 of its 3 variations": what has a look, in words (S-O63, S-O69). */
import type { AlertLookAlert } from "@showsteward/protocol";

/** "a", "a and b", "a, b and c". */
const listed = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`);
const short = (names: readonly string[]): string => (names.length <= 4 ? listed(names) : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`);

type Used = Pick<AlertLookAlert, "label" | "now"> & { readonly variations: readonly Pick<AlertLookAlert["variations"][number], "words" | "now">[] };

/** Null when nothing has it. */
export function usedByWords(look: string, alerts: readonly Used[]): string | null {
  const having = alerts.filter((a) => a.now.look === look);
  const without = alerts.filter((a) => a.now.look !== look);
  // "Cheer for 1 to 99": a variation of an alert that has another look.
  const some = without.flatMap((a) => {
    const lines = a.variations.filter((v) => v.now.look === look);
    if (lines.length === 0) return [];
    return [lines.length === 1 ? `${a.label} for ${lines[0]!.words}` : `${lines.length} variations of ${a.label}`];
  });
  if (having.length === 0) return some.length === 0 ? null : short(some).slice(0, 300);
  if (having.length >= 4 && without.length <= 3) {
    const most = without.length === 0 ? "every alert" : `every alert but ${listed(without.map((a) => a.label))}`;
    return (some.length === 0 ? most : `${most}, and ${short(some)}`).slice(0, 300);
  }
  const names = having.map((a) => {
    const following = a.variations.filter((v) => v.now.look === look).length;
    return following === a.variations.length || following === 0 ? a.label : `${a.label} and ${following} of its ${a.variations.length} variations`;
  });
  return short([...names, ...some]).slice(0, 300);
}
