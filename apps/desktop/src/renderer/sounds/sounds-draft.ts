/**
 * What #sounds/new opens with (S-57): nothing (the file is chosen first), a name ("Add #yeet" on S-56), or a
 * command to make into a sound (S-13 "Make it a sound"). Kept here between the page that asks and the editor,
 * as the route can't carry it; a window opened again starts with nothing, so the file is chosen first.
 */
import type { SoundStart } from "./sounds-format.js";

export interface PendingSound {
  /** The file, when it is already known (a command's sound). */
  asset?: string;
  /** What the new sound starts with besides what Settings and the file give. */
  start?: SoundStart;
  /** S-13: the command (its rule id) deleted once the sound is saved. */
  fromCommand?: string;
}

let pending: PendingSound = {};

/** Opens #sounds/new with this to start from. */
export function addSound(draft: PendingSound = {}): void {
  pending = draft;
  location.hash = "#sounds/new";
}

/** What #sounds/new starts from now. */
export const pendingSound = (): PendingSound => pending;

/** Forgets it once the sound is added or the editor is left without adding. */
export function clearPendingSound(): void {
  pending = {};
}
