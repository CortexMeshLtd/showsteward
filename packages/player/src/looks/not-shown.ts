/**
 * Which alerts nobody sees a look's words in (LookFrame's `hides`, protocol alert-look-rules.ts). It is found out in
 * two places: out of sight, before any viewer (look-over.ts), and while an alert plays (look-frame/seen.ts). The Core keeps both.
 */
import { allOf, sortOf } from "@showsteward/protocol";

/** What a look hides, of the alerts it was laid out as. One seen in any of its tries, with a short name or a long one, is shown. */
export function createHidden(): { saw(kind: string, classes: readonly string[], shown: boolean): void; all(): string[] } {
  const kinds = new Map<string, Map<string, boolean>>();
  return {
    saw(kind, classes, shown) {
      const sorts = kinds.get(kind) ?? new Map<string, boolean>();
      kinds.set(kind, sorts);
      const sort = sortOf(kind, classes);
      sorts.set(sort, (sorts.get(sort) ?? false) || shown);
    },
    all: () =>
      [...kinds].flatMap(([kind, sorts]) => {
        const hidden = [...sorts].flatMap(([sort, shown]) => (shown ? [] : [sort]));
        return kind !== "" && hidden.length === sorts.size ? [allOf(kind)] : hidden;
      }),
  };
}
