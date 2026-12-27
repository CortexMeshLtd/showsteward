/**
 * What the screens for your own animations and alert sets show (mock-ups S-A01's "..." menu,
 * Delete and "Your sets", S-A15 New alert set, S-A16 an alert set of your own), worked out from
 * `animations.list`. Pure, so it is tested alone.
 */
import { spell, spelt } from "@showsteward/ui";
import {
  ALERT_SET_SLOT_LABELS,
  ALERT_SETS,
  ALERT_TYPE_KEYS,
  animationKeptForProfiles,
  builtInFont,
  paletteOf,
  SET_PALETTES,
  type AlertSetSlot,
  type AnimationEntry,
  type AnimationRemoveResult,
  type AnimationSet,
  type AnimationSetLook,
  type AnimationsList,
  type RuleKind,
} from "@showsteward/protocol";
import { matches, type LibraryFilter } from "./animations-format.js";

/** S-A15's route, and S-A16's for one set. */
export const NEW_SET_ROUTE = "#animations/new-set";
export const setRoute = (id: string): string => `#animations/set/${encodeURIComponent(id)}`;

/** The set S-A16 shows for a route, or null. */
export function setRouteOf(hash: string): string | null {
  const parts = hash.split("/");
  if (parts[0] !== "#animations" || parts[1] !== "set" || !parts[2] || parts.length > 3) return null;
  try {
    return decodeURIComponent(parts[2]);
  } catch {
    return null;
  }
}

const isBuiltInSet = (id: string): boolean => ALERT_SETS.some((s) => s.id === id);

/**
 * A set's animations, built-in or the streamer's own: for an own set, each member's entry with the
 * alert it plays for as its `forAlert` (and the set's id), alerts first in S-09's order, then
 * variations. Members whose animation has gone are left out. An own set's members also carry the
 * `slot` they fill, so its Milestone and Big win (both made for no alert) can be told apart.
 */
export function membersOf(list: Pick<AnimationsList, "animations" | "ownSets">, set: string): (AnimationEntry & { readonly slot?: AlertSetSlot })[] {
  if (isBuiltInSet(set)) return list.animations.filter((e) => e.set === set);
  const own = list.ownSets?.find((s) => s.id === set);
  if (!own) return [];
  return slotsOf(own).flatMap(({ slot, id }) => {
    const entry = list.animations.find((e) => e.id === id);
    if (!entry) return [];
    return [
      {
        ...entry,
        set,
        slot,
        forAlert: (ALERT_TYPE_KEYS as readonly string[]).includes(slot) ? (slot as AnimationEntry["forAlert"]) : (entry.forAlert ?? null),
      },
    ];
  });
}

/** A set member's card title on Mine and S-A16: the alert it plays for ("Raid"), not "<set> · Raid" (UX-025). */
export const memberTitle = (member: AnimationEntry & { readonly slot?: AlertSetSlot }): string =>
  member.slot ? ALERT_SET_SLOT_LABELS[member.slot] : member.name;

export interface MineSet {
  readonly set: AnimationSet;
  /** Every animation in it, alerts first (membersOf). */
  readonly members: (AnimationEntry & { readonly slot?: AlertSetSlot })[];
  /** Those the search and filters leave; all of them when nothing is filtered. */
  readonly shown: (AnimationEntry & { readonly slot?: AlertSetSlot })[];
}

/**
 * S-A01's Mine, grouped (UX-025): the streamer's own animations that are in none of their sets
 * first, then one entry per own set with its animations. The search finds a set's animation by
 * the set's name, the alert's name or its own name; the other filters apply to each animation.
 */
export function mineGroups(list: Pick<AnimationsList, "animations" | "ownSets">, filter: LibraryFilter): { standalone: AnimationEntry[]; sets: MineSet[] } {
  const words = filter.search.trim().toLowerCase();
  const others = { ...filter, search: "" };
  const inSets = new Set<string>();
  const sets = (list.ownSets ?? []).map((set) => {
    const members = membersOf(list, set.id);
    for (const m of members) inSets.add(m.id);
    const shown = members.filter((m) => (!words || [set.name, memberTitle(m), m.name].some((t) => t.toLowerCase().includes(words))) && matches(m, others));
    return { set, members, shown };
  });
  const standalone = list.animations.filter((e) => e.group === "mine" && !inSets.has(e.id) && matches(e, filter));
  return { standalone, sets };
}

/** An own set's filled slots, alerts in S-09's order, then variations. */
export function slotsOf(set: Pick<AnimationSet, "members">): { slot: AlertSetSlot; id: string }[] {
  return (Object.keys(ALERT_SET_SLOT_LABELS) as AlertSetSlot[]).flatMap((slot) => (set.members[slot] ? [{ slot, id: set.members[slot] }] : []));
}

/** How many alerts play one of these animations: S-A01's "In use for 6 alerts". */
export function alertsUsing(members: readonly AnimationEntry[]): number {
  return members.reduce((n, e) => n + e.usedBy.filter((u) => u.kind === "alert").length, 0);
}

/** "Neon colours, Bungee and Nunito." / "Your theme's colours, Nunito." */
export function lookWords(look: AnimationSetLook): string {
  const palette = paletteOf(look);
  const colours =
    palette === "theme"
      ? spell("Your overlay theme's colours")
      : palette
        ? spelt`${SET_PALETTES.find((p) => p.id === palette)?.name ?? "Its"} colours`
        : spell("Colours of its own");
  const heading = builtInFont(look.headingFont)?.family ?? look.headingFont;
  const text = builtInFont(look.textFont)?.family ?? look.textFont;
  return `${colours}, ${heading === text ? heading : `${heading} and ${text}`}.`;
}

/** The thumbnail colouring for a set of your own (S-A01 `.th-ne` and the like, from its look). */
export function lookStyle(look: AnimationSetLook): Record<string, string> {
  const c = look.colours ?? SET_PALETTES.find((p) => p.id === "marquee")!.colours!;
  return { "--set-card": c.card, "--set-accent": c.accent };
}

/** One line of the Delete dialog: what plays it, and what it does once the animation has gone. */
export interface DeleteLine {
  readonly icon: "bell" | "chat" | "gift" | "clock" | "zap" | "sparkle";
  readonly title: string;
  readonly text: string;
}

const RULE_ICONS: Readonly<Record<RuleKind, DeleteLine["icon"]>> = { alert: "bell", command: "chat", reward: "gift", timer: "clock", custom: "zap" };

/** What happens to each kind of user when the animation goes (the Core does exactly this, animation-sets.ts). */
const AFTER: Readonly<Record<RuleKind, string>> = {
  alert: "Goes back to the animation ShowSteward gave it",
  command: "Stops playing an animation. Its chat reply still works",
  reward: "Stops playing an animation. Everything else it does stays",
  timer: "Stops playing an animation. Its messages still post",
  custom: "Stops playing an animation. Its other steps stay",
};

const commandName = (name: string, kind: RuleKind): string => (kind === "command" && !name.startsWith("!") ? `!${name}` : name);

/**
 * Why it can't be deleted while a profile not in use plays it (the Core refuses in the same words), or null. S-A01's
 * Delete says it instead of asking.
 */
export function keptForProfiles(entry: Pick<AnimationEntry, "usedBy">): string | null {
  const names = [...new Set(entry.usedBy.filter((u) => u.kind === "profile").map((u) => u.name))];
  return names.length > 0 ? animationKeptForProfiles(names) : null;
}

/** S-A01's Delete dialog: everything that plays the animation, then each own set that has it. */
export function deleteLines(entry: Pick<AnimationEntry, "id" | "usedBy">, ownSets: readonly AnimationSet[]): DeleteLine[] {
  const lines: DeleteLine[] = entry.usedBy.flatMap((u): DeleteLine[] => {
    const kind = u.kind;
    // A profile not in use is not moved off it: the animation can't be deleted then (keptForProfiles).
    if (kind === "profile") return [];
    return [{ icon: RULE_ICONS[kind], title: commandName(u.name, kind), text: AFTER[kind] }];
  });
  for (const set of ownSets) {
    const slots = slotsOf(set).filter((s) => s.id === entry.id);
    if (slots.length === 0) continue;
    const which = slots.map((s) => ALERT_SET_SLOT_LABELS[s.slot]).join(" and ");
    lines.push({ icon: "sparkle", title: `Your set "${set.name}"`, text: `Its ${which} animation is left empty` });
  }
  return lines;
}

/** The Delete dialog's lead line: "It is used in 3 places and in one of your sets. Before it goes:". */
export function deleteLead(entry: Pick<AnimationEntry, "usedBy">, sets: number): string {
  const uses = entry.usedBy.filter((u) => u.kind !== "profile").length;
  if (uses === 0 && sets === 0) return "Nothing uses it.";
  const places = uses === 0 ? "" : `in ${uses === 1 ? "one place" : `${uses} places`}`;
  const inSets = sets === 0 ? "" : `in ${sets === 1 ? "one of your sets" : `${sets} of your sets`}`;
  return `It is used ${[places, inSets].filter(Boolean).join(" and ")}. Before it goes:`;
}

/** The toast after a delete: "Party card deleted. 3 now play something else". */
export function deletedToast(name: string, result: Pick<AnimationRemoveResult, "changed">): string {
  const moved = result.changed.length;
  return moved === 0 ? `${name} deleted` : `${name} deleted. ${moved === 1 ? "1 now plays" : `${moved} now play`} something else`;
}

/** How many of your own animations a set has (what "Also delete its 8 animations" counts). */
export function ownAnimationsIn(set: Pick<AnimationSet, "members">, entries: readonly Pick<AnimationEntry, "id" | "builtIn">[]): number {
  const ids = new Set(slotsOf(set).map((s) => s.id));
  return entries.filter((e) => !e.builtIn && ids.has(e.id)).length;
}
