/**
 * Undo for something taken out of a list: it goes back between the same neighbours, whatever was taken out, moved, added
 * or put back since. A place counted from the top, or "after that one", is wrong as soon as something else goes too.
 * Used by the windows and by the Core.
 */

/** A list's order, with what was taken out of it still in its place. One for each list, for as long as its Undo can be pressed. */
export interface Places {
  /** The list's ids as they are now in, and the order they make with everything taken out since. */
  order(ids: readonly string[]): readonly string[];
}

/** `kept`: whether one that has gone can still be put back. Left out, all of them are remembered. */
export function createPlaces(kept: (id: string) => boolean = () => true): Places {
  let known: readonly string[] = [];
  return {
    order(ids) {
      const all = [...ids];
      known = known.filter((id) => all.includes(id) || kept(id));
      // One that has gone comes after the one it came after before; that one is there, here or put in a moment ago.
      known.forEach((id, i) => {
        if (!all.includes(id)) all.splice(i === 0 ? 0 : all.indexOf(known[i - 1]!) + 1, 0, id);
      });
      known = all;
      return all;
    },
  };
}

/** Where one goes back among `ids`, 0 for the top: after the nearest that came before it in `order` and is still there. */
export function placeBack(ids: readonly string[], id: string, order: readonly string[]): number {
  const before = order.slice(0, order.indexOf(id)).findLast((x) => ids.includes(x));
  return before === undefined ? 0 : ids.indexOf(before) + 1;
}

/** Puts an item back in its place. One that is there already stays as it is. */
export function putBack<T extends { readonly id: string }>(items: readonly T[], item: T, order: readonly string[]): T[] {
  const ids = items.map((x) => x.id);
  return ids.includes(item.id) ? [...items] : items.toSpliced(placeBack(ids, item.id, order), 0, item);
}
