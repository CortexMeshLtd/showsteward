/**
 * Loudness levelling (S-M12): quiet and loud tracks at a similar volume, without changing the files.
 *
 * How, and why:
 * - What is already known is used: a file's own loudness tag (ReplayGain, Opus's R128), or what Plex measured.
 *   Both were measured over the whole track, so the level is right from the first note.
 * - Without one the page measures while the track plays (the way streaming services measure: ITU-R
 *   BS.1770's weighting and gating), starts from a guess at a usual master, and eases to what it
 *   hears. Reading a whole file ahead to measure it would mean decoding up to a few hundred megabytes
 *   inside OBS's own page at every track, during a game. What it measured is kept, so the same track is
 *   right from the start the next time.
 * - It only ever turns a track DOWN to the target, never up. Music is mastered louder than the target
 *   almost without exception, and a gain that is never above 1 cannot clip, whatever is in the file. A
 *   rare quiet recording is left as it is.
 */

/** The loudness tracks are brought down to, in LUFS. Room for speech over it; streaming services sit at -14 to -16. */
export const TARGET_LUFS = -16;
/** ReplayGain 2's own reference: a tag says how far the track is from this. */
const REPLAY_GAIN_LUFS = -18;
/** A usual modern master, assumed until there is something to go on. */
const USUAL_LUFS = -10;
/** Never turned down further than this: a broken tag must not silence a track. */
const MIN_GAIN_DB = -20;
/** Heard this long before the measurement is trusted. */
const TRUST_AFTER_SEC = 3;

const clamp = (db: number): number => Math.min(0, Math.max(MIN_GAIN_DB, db));

export const dbToGain = (db: number): number => 10 ** (db / 20);

/** What a tag says to do, in decibels: 0 or less. */
export const gainFromTag = (gainDb: number): number => clamp(gainDb + (TARGET_LUFS - REPLAY_GAIN_LUFS));
/** What a measured loudness says to do, in decibels: 0 or less. */
export const gainFromLoudness = (lufs: number): number => clamp(TARGET_LUFS - lufs);

/** BS.1770's loudness of a weighted mean square, summed over the channels. */
const lufs = (meanSquare: number): number => -0.691 + 10 * Math.log10(meanSquare);

export interface LoudnessMeter {
  /** One reading: the weighted mean square, summed over the channels, of a piece `seconds` long. */
  add(meanSquare: number, seconds: number): void;
  /** The loudness so far in LUFS, quiet passages left out; null until enough was heard. */
  loudness(): number | null;
  /** How long it has heard, in seconds. */
  heard(): number;
}

/** Integrated loudness from short readings, gated as BS.1770 says: below -70 LUFS never counts, nor what is 10 dB under the rest. */
export function createLoudnessMeter(): LoudnessMeter {
  // Readings counted by loudness in tenths of a decibel, so a long track takes no more memory than a short one.
  const bins = new Map<number, { sum: number; seconds: number }>();
  let heard = 0;
  return {
    heard: () => heard,
    add(meanSquare, seconds) {
      if (!(meanSquare > 0) || !(seconds > 0)) return;
      const level = lufs(meanSquare);
      if (level < -70) return;
      heard += seconds;
      const key = Math.round(level * 10);
      const bin = bins.get(key) ?? { sum: 0, seconds: 0 };
      bin.sum += meanSquare * seconds;
      bin.seconds += seconds;
      bins.set(key, bin);
    },
    loudness() {
      if (heard < TRUST_AFTER_SEC) return null;
      const mean = (from: number): number => {
        let sum = 0;
        let seconds = 0;
        for (const [key, bin] of bins) {
          if (key < from) continue;
          sum += bin.sum;
          seconds += bin.seconds;
        }
        return lufs(sum / seconds);
      };
      return mean(Math.round((mean(-700) - 10) * 10));
    },
  };
}

/** One track's level, in decibels (0 or less). */
export interface TrackLevel {
  add(meanSquare: number, seconds: number): void;
  gainDb(): number;
}

export interface Levelling {
  /** `key` names the track's file (its address), so what was measured is remembered for the next time. */
  track(key: string, tagDb: number | null): TrackLevel;
}

/** Tracks whose measurement is remembered. */
const MAX_REMEMBERED = 500;

export function createLevelling(): Levelling {
  const remembered = new Map<string, { lufs: number; heard: number }>();
  return {
    track(key, tagDb) {
      if (tagDb !== null) return { add: () => undefined, gainDb: () => gainFromTag(tagDb) };
      const meter = createLoudnessMeter();
      const known = remembered.get(key);
      return {
        add(meanSquare, seconds) {
          meter.add(meanSquare, seconds);
          const loudness = meter.loudness();
          if (loudness === null || meter.heard() <= (known?.heard ?? 0)) return;
          remembered.delete(key);
          remembered.set(key, { lufs: loudness, heard: meter.heard() });
          if (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value as string);
        },
        // Measured before: that level until more of the track has been heard than then, rather than wandering again.
        gainDb: () => gainFromLoudness((known && known.heard >= meter.heard() ? known.lufs : null) ?? meter.loudness() ?? known?.lufs ?? USUAL_LUFS),
      };
    },
  };
}
