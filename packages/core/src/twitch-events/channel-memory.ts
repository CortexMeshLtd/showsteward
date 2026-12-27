/**
 * What the channel's title and category were, so a `channel.update` (which carries only the new
 * values) can say what changed, and whether a rule's own action made the change.
 *
 * The stream info module seeds it from Get Channel Information when Twitch connects, and marks a
 * change a rule is about to make; twitch-events.ts fills each `twitch.channel.updated` in from it.
 * Only Twitch's own update moves what a change is compared with. What is read or saved afterwards
 * is kept apart, as what the channel shows now: taken as already known, it would swallow the very
 * update that announces it.
 * An update that changes neither the title nor the category (a language or content label change)
 * becomes no event.
 */
import type { EventPayloads } from "@showsteward/protocol";

type ChannelUpdated = EventPayloads["twitch.channel.updated"];

/** How long a rule's change waits for Twitch's channel.update before it no longer counts as the rule's. */
export const RULE_CHANGE_WINDOW_MS = 30_000;

export interface ChannelSnapshot {
  title: string;
  category: { id: string; name: string } | null;
}

export interface ChannelMemory {
  /** What Twitch says the channel shows, before any change: kept as what it was only when nothing is known yet. */
  seed(snapshot: ChannelSnapshot, now?: number): void;
  /** What the channel shows now, read or saved after a change that Twitch may still announce. */
  show(snapshot: Partial<ChannelSnapshot>, now: number): void;
  /** The last title and category seen, or null before the first. */
  current(): ChannelSnapshot | null;
  /** When `current` was last seen, or null. */
  currentAt(): number | null;
  /** A rule is about to change the title or category: the change it makes is marked as that rule's. */
  expect(ruleId: string, now: number): void;
  /** Fills an update in from what was known and remembers it; null when neither the title nor the category changed. */
  step(update: ChannelUpdated, now: number): ChannelUpdated | null;
  /** Another channel: nothing is known of it yet. */
  clear(): void;
}

export function createChannelMemory(): ChannelMemory {
  /** What the last update is compared with. */
  let known: ChannelSnapshot | null = null;
  /** What the channel shows now, as last read, saved or announced. */
  let shown: { snapshot: ChannelSnapshot; at: number } | null = null;
  const copy = (s: ChannelSnapshot): ChannelSnapshot => ({ title: s.title, category: s.category && { ...s.category } });
  let pending: { ruleId: string; until: number } | null = null;

  return {
    seed(snapshot, now = 0) {
      known ??= copy(snapshot);
      shown = { snapshot: copy(snapshot), at: now };
    },
    show(snapshot, now) {
      if (shown) shown = { snapshot: copy({ ...shown.snapshot, ...snapshot }), at: now };
      else if (snapshot.title !== undefined && snapshot.category !== undefined)
        shown = { snapshot: copy({ title: snapshot.title, category: snapshot.category }), at: now };
    },
    current: () => shown && copy(shown.snapshot),
    currentAt: () => shown && shown.at,
    expect(ruleId, now) {
      pending = { ruleId: ruleId.slice(0, 64), until: now + RULE_CHANGE_WINDOW_MS };
    },
    step(update, now) {
      const before = known;
      const category = update.category.id ? update.category : null;
      known = { title: update.title, category: category && { ...category } };
      shown = { snapshot: copy(known), at: now };
      const titleChanged = before ? before.title !== update.title : true;
      const categoryChanged = before ? (before.category?.id ?? "") !== update.category.id : true;
      if (!titleChanged && !categoryChanged) return null;
      const byRule = pending && pending.until >= now ? pending.ruleId : null;
      pending = null;
      return {
        ...update,
        oldTitle: before ? before.title : null,
        oldCategory: before ? (before.category?.name ?? "") : null,
        titleChanged,
        categoryChanged,
        changedByRule: byRule,
      };
    },
    clear() {
      known = null;
      shown = null;
      pending = null;
    },
  };
}
