/**
 * Whether a microphone is heard, from how loud OBS says it is. Levels are looked at and let go of:
 * none is kept or logged.
 *
 * OBS's meters run from 0 to 1 of full scale, about 20 times a second. Talking peaks at 0.1 (-20 dB) and over.
 * A quiet voice, or a microphone turned low, peaks between 0.006 and 0.1, and so can a fan or a PC: what tells
 * them apart is that a voice comes and goes while a hum stays. So a quiet reading counts only when it stands well
 * above the quiet parts between, and a few must come in a row: a word lasts longer than a key or a knock.
 */

/** -20 dB: a voice whatever the room. */
const LOUD = 0.1;
/** -45 dB: less than this is never somebody talking into it. */
const QUIETEST = 0.0056;
/** A quiet voice stands at least 12 dB above the room. */
const ABOVE_ROOM = 4;
/** -60 dB: less than this is no sound at all. */
const ANYTHING = 0.001;
/** The readings the room is judged by, 5 seconds of them; half a second is the least to go by. */
const ROOM = 100;
const ROOM_LEAST = 10;
/** About 150 ms, a short word. */
const IN_A_ROW = 3;

export interface Hearing {
  /** One reading, 0 to 1, before OBS's slider. True once a voice has been heard. */
  add(peakIn: number): boolean;
  /** "silence": nothing came in at all. "noise": something did, but no voice. */
  sound(): "voice" | "noise" | "silence";
}

export function createHearing(): Hearing {
  let readings: number[] = [];
  let heard = false;
  let anything = false;
  return {
    add(peakIn) {
      if (peakIn >= ANYTHING) anything = true;
      readings = [...readings, peakIn].slice(-ROOM);
      const room = [...readings].sort((a, b) => a - b)[Math.floor(readings.length / 5)] ?? 0;
      const quietVoice = readings.length >= ROOM_LEAST ? Math.max(QUIETEST, room * ABOVE_ROOM) : LOUD;
      const last = readings.slice(-IN_A_ROW);
      if (last.length === IN_A_ROW && last.every((peak) => peak >= Math.min(LOUD, quietVoice))) heard = true;
      return heard;
    },
    sound: () => (heard ? "voice" : anything ? "noise" : "silence"),
  };
}

/** A level as a bar shows it: -60 dB is empty and full scale is full, so talking fills about two thirds. */
export const barLevel = (peak: number): number => (peak > 0 ? Math.min(1, Math.max(0, 1 + (20 * Math.log10(peak)) / 60)) : 0);
