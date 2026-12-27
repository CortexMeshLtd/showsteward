/**
 * The marks beside chat messages that named a sound (mock-ups D-05 and D-54, decision record 66): "played",
 * "in the queue, 2nd", "waiting, 22 s", "turned away, queue full". The Core sends the whole list on
 * `sounds.marks` each time (it replaces the last); a message with no mark (a # with no sound of that name) shows
 * none. Marks are only on the dashboard, never in Twitch's chat. Pure.
 */
import type { SoundMark } from "@showsteward/protocol";

/** How one mark shows: its words, its tip, and whether it is the "played" look (accent, with the sound's icon). */
export interface SoundMarkLook {
  text: string;
  title: string;
  played: boolean;
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 22nd. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

/** What is left of a wait: "22 s", "5 min", "2 h". */
export function waitLeft(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.max(1, Math.round(seconds / 3600))} h`;
}

export function soundMarkLook(mark: SoundMark): SoundMarkLook {
  const sound = `#${mark.name}`;
  switch (mark.mark) {
    case "played":
      return { text: "played", title: `${sound} played`, played: true };
    case "queued":
      return mark.place === null
        ? { text: "in the queue", title: `${sound} is in the queue`, played: false }
        : { text: `in the queue, ${ordinal(mark.place)}`, title: `${sound} is ${ordinal(mark.place)} in the queue`, played: false };
    case "waiting":
      return mark.seconds === null
        ? { text: "waiting", title: `${sound} was waiting between plays`, played: false }
        : { text: `waiting, ${waitLeft(mark.seconds)}`, title: `${sound} had ${waitLeft(mark.seconds)} of its wait between plays left`, played: false };
    case "away":
      return mark.why
        ? { text: `turned away, ${mark.why}`, title: `${sound} was turned away: ${mark.why}`, played: false }
        : { text: "turned away", title: `${sound} was turned away`, played: false };
  }
}

/**
 * Each mark's look by the message it is on. A mark that has not changed keeps the same object, so its chat line is
 * not drawn again (`before`: the last map made).
 */
export function marksByMessage(
  marks: readonly SoundMark[] | null | undefined,
  before: ReadonlyMap<string, SoundMarkLook> = new Map(),
): Map<string, SoundMarkLook> {
  const looks = new Map<string, SoundMarkLook>();
  for (const mark of marks ?? []) {
    const look = soundMarkLook(mark);
    const known = before.get(mark.messageId);
    looks.set(mark.messageId, known && known.text === look.text && known.title === look.title && known.played === look.played ? known : look);
  }
  return looks;
}

/** The mark for one chat line: the first of its messages (a line can join up to three) that has one. */
export function markFor(messageIds: readonly string[], looks: ReadonlyMap<string, SoundMarkLook>): SoundMarkLook | null {
  for (const id of messageIds) {
    const look = looks.get(id);
    if (look) return look;
  }
  return null;
}
