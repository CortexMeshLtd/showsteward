/**
 * A change that is in use though the disk wouldn't take it (decision 108). It is saved by itself once there is room; if
 * there is none until ShowSteward closes, it is gone. The Core says these words, and a window that is given them shows
 * them in place of a title of its own such as "The icons did not change", which would not be so.
 */
const DISK_IS_FULL = "Not saved: your disk is full.";
const DISK_REFUSED = "Not saved: ShowSteward couldn't write to your disk.";
const KEPT = "It is kept until you close ShowSteward.";

export const keptWords = (full: boolean): string => `${full ? DISK_IS_FULL : DISK_REFUSED} ${KEPT}`;

/** Those words as a title and the line under it; null for any other text. */
export function keptIn(text: string | undefined): { title: string; text: string } | null {
  const title = [DISK_IS_FULL, DISK_REFUSED].find((words) => text === `${words} ${KEPT}`);
  return title === undefined ? null : { title: title.slice(0, -1), text: KEPT };
}
