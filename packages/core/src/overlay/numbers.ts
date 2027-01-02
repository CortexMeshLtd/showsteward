/**
 * Address numbers (decisions 61 and 77), pure: `/overlay/<number>` is one source in OBS, in all of its layout's scenes.
 *
 * Decision 77: a number always means the same set of scenes, in every layout group that uses it. A layout takes the
 * number of one in another group that is on exactly the same scenes, so the same source draws whichever group is in use
 * and picking a game adds and removes nothing in OBS. One on other scenes has a number of its own. Default's layouts always keep
 * theirs, so an address copied by hand stays right.
 */
import type { SavedLayoutGroup } from "@showsteward/protocol";
import type { OverlaySettings, SavedLayout } from "./area.js";
import { allGroups, everyLayout, withGroups } from "./groups.js";

/** The highest address number a layout can have (protocol's overlayLayoutNumberSchema). */
const HIGHEST_NUMBER = 9999;

/** A layout's address number (every layout has one once read). */
export const numberOf = (layout: SavedLayout): number => layout.number ?? 1;

/** The first number no layout of any group has had. */
export const nextNumberOf = (state: OverlaySettings): number => Math.max(state.nextNumber ?? 1, ...everyLayout(state).map((l) => numberOf(l) + 1));

/** Gives numbers none of `taken` has, from `from` on; when those run out, the lowest that is free. */
function numberGiver(taken: Set<number>, from: number): { give(): number; next(): number } {
  let at = from;
  return {
    give() {
      while (taken.has(at)) at++;
      let number = at;
      if (number > HIGHEST_NUMBER) for (number = 1; taken.has(number);) number++;
      taken.add(number);
      return number;
    },
    next: () => Math.min(HIGHEST_NUMBER, Math.max(at, ...[...taken].map((n) => n + 1))),
  };
}

/** The scenes a layout is on, as one string; empty when it is on none. */
export function scenesKey(group: Pick<SavedLayoutGroup, "scenes">, layout: string): string {
  const on = group.scenes.filter((s) => s.layout === layout).map((s) => s.uuid ?? `name:${s.name}`);
  return on.length === 0 ? "" : JSON.stringify([...new Set(on)].sort());
}

/**
 * Every layout with an address number, matched between the groups. Default's keep their own; then each other group's, in
 * an order that doesn't depend on which is in use: its own number while that still means its scenes, else the number that
 * does, else its own if no group before it has it, else a new one. The same again when nothing has changed since.
 */
export function numbered(state: OverlaySettings): OverlaySettings {
  const groups = allGroups(state);
  /** What each number given so far means. */
  const means = new Map<number, string>();
  const taken = new Set(groups.flatMap((g) => g.layouts.flatMap((l) => (l.number === undefined ? [] : [l.number]))));
  const giver = numberGiver(taken, Math.max(state.nextNumber ?? 1, ...[...taken].map((n) => n + 1)));
  const matched = groups.map((group) => {
    /** Within a group, no two layouts have the same. */
    const here = new Set<number>();
    const layouts = group.layouts.map((layout) => {
      const key = scenesKey(group, layout.id);
      const own = layout.number !== undefined && !here.has(layout.number) ? layout.number : null;
      const same = key === "" ? undefined : [...means].find(([n, meant]) => meant === key && !here.has(n))?.[0];
      let number: number;
      if (own !== null && means.get(own) === key) number = own;
      else if (same !== undefined) number = same;
      else if (own !== null && !means.has(own)) number = own;
      else number = giver.give();
      here.add(number);
      return number === layout.number ? layout : { ...layout, number };
    });
    for (const l of layouts) means.set(numberOf(l), scenesKey(group, l.id));
    return layouts.some((l, i) => l !== group.layouts[i]) ? { ...group, layouts } : group;
  });
  return { ...withGroups(state, matched), nextNumber: giver.next() };
}

/**
 * S-02 Profiles: `state` with no address number that a layout of `others` (the other profiles' overlays) has, so an
 * address never means layouts of two profiles. A layout whose number is taken gets one never given in any of them; with
 * `every`, all of them do (a set-up from a file: its numbers mean nothing on this PC). Layouts of two groups that share a
 * number go on sharing one. The same object when none changes.
 */
export function withOwnNumbers(state: OverlaySettings, others: readonly OverlaySettings[], every = false): OverlaySettings {
  const elsewhere = new Set(others.flatMap((o) => everyLayout(o).map(numberOf)));
  const mine = new Set(allGroups(state).flatMap((g) => g.layouts.map(numberOf)));
  const changing = [...mine].filter((n) => every || elsewhere.has(n));
  if (changing.length === 0) return state;
  const taken = new Set([...elsewhere, ...[...mine].filter((n) => !changing.includes(n))]);
  // What a file says is next counts for nothing either: it could leave no number to give.
  const giver = numberGiver(taken, Math.max(1, ...others.map(nextNumberOf), ...(every ? [] : [nextNumberOf(state)])));
  const now = new Map(changing.map((n) => [n, giver.give()]));
  const groups = allGroups(state).map((g) => ({ ...g, layouts: g.layouts.map((l) => ({ ...l, number: now.get(numberOf(l)) ?? numberOf(l) })) }));
  return { ...withGroups(state, groups), nextNumber: giver.next() };
}
