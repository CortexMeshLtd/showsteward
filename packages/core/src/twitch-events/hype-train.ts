/**
 * Hype Train level-ups. Twitch sends channel.hype_train.progress "periodically while the train is
 * making progress", with the current level, and has no event of its own for a new level. So the
 * highest level seen per train is kept here, and a progress event above it also raises
 * `twitch.hype_train.level_up`: what the Hype Train alert plays on, instead of every contribution.
 *
 * Twitch does not promise the order: progress may come before its begin. The first level seen for
 * a train (begin or progress) is only noted; the begin event itself is the train's first alert.
 */
import type { MappedEvent } from "./map.js";

/** Trains remembered at once. Only one runs per channel; the rest are trains whose end never came. */
const MAX_TRAINS = 20;

export interface HypeTrainLevels {
  /** The level-up a mapped event means, if any. Call once per event, in arrival order. */
  levelUp(event: MappedEvent): MappedEvent | null;
  /**
   * The event to publish: an end gains `record: true` when the train beat the channel's best level,
   * which Twitch gave on its begin (all_time_high_level; decision record 40, O-20 "New record").
   * Call before levelUp, once per event.
   */
  withRecord(event: MappedEvent): MappedEvent;
  clear(): void;
}

export function createHypeTrainLevels(): HypeTrainLevels {
  const levels = new Map<string, number>();
  /** The channel's best level before each train, from its begin. */
  const highs = new Map<string, number>();

  const note = (trainId: string, level: number): void => {
    levels.delete(trainId); // re-inserted last, so the oldest train is the first to go
    levels.set(trainId, level);
    if (levels.size > MAX_TRAINS) levels.delete(levels.keys().next().value as string);
  };

  return {
    levelUp(event) {
      switch (event.type) {
        case "twitch.hype_train.begin": {
          const { trainId, level } = event.payload;
          note(trainId, Math.max(levels.get(trainId) ?? 0, level));
          return null;
        }
        case "twitch.hype_train.progress": {
          const p = event.payload;
          const before = levels.get(p.trainId);
          note(p.trainId, Math.max(before ?? 0, p.level));
          return before !== undefined && p.level > before ? { type: "twitch.hype_train.level_up", payload: { ...p, previousLevel: before } } : null;
        }
        case "twitch.hype_train.end":
          levels.delete(event.payload.trainId);
          return null;
        default:
          return null;
      }
    },
    withRecord(event) {
      if (event.type === "twitch.hype_train.begin") {
        const { trainId, allTimeHigh } = event.payload;
        if (allTimeHigh !== undefined) {
          highs.delete(trainId);
          highs.set(trainId, allTimeHigh);
          if (highs.size > MAX_TRAINS) highs.delete(highs.keys().next().value as string);
        }
        return event;
      }
      if (event.type === "twitch.hype_train.end") {
        const high = highs.get(event.payload.trainId);
        highs.delete(event.payload.trainId);
        // A channel's first train (high 0) is not a record: there was nothing to beat.
        if (high !== undefined && high > 0 && event.payload.level > high) return { ...event, payload: { ...event.payload, record: true } };
      }
      return event;
    },
    clear: () => {
      levels.clear();
      highs.clear();
    },
  };
}
