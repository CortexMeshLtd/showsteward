/**
 * What a press on "Exclude" was meant for (S-M18): the track that was shown when the mouse went down, and
 * none at all just after the player went on to another one, as that press was meant for the one before. Pure.
 */

/** How long a track has been shown before a press can be meant for it. */
export const SETTLED_MS = 700;

export type Press<T> =
  | { track: T }
  /** Another track had only just taken its place. */
  | { tooSoon: T }
  /** The second half of a double press. */
  | null;

export class ExcludePress<T> {
  private shown: { key: string; track: T; at: number } | null = null;
  private down: Press<T> | null = null;
  private last: { key: string; at: number } | null = null;

  constructor(
    private readonly keyOf: (track: T) => string,
    private readonly now: () => number = Date.now,
  ) {}

  /** The track the button is for now; null while it is not there. `heardAt`: when it begins, where the one before it is still heard. */
  show(track: T | null, heardAt = 0): void {
    if (!track) return;
    const key = this.keyOf(track);
    const same = this.shown?.key === key;
    // The first one shown was there before the button was.
    this.shown = { key, track, at: same ? this.shown!.at : this.shown ? Math.max(this.now(), heardAt) : -Infinity };
  }

  /** The mouse or a finger went down: what is shown now is what is meant, whatever is there when it lets go. */
  hold(): void {
    this.down = this.meant();
  }

  press(): Press<T> {
    const meant = this.down ?? this.meant();
    this.down = null;
    if (meant && "track" in meant) this.last = { key: this.keyOf(meant.track), at: this.now() };
    return meant;
  }

  /** The last press did nothing, so the next one counts. */
  failed(): void {
    this.last = null;
  }

  private meant(): Press<T> {
    if (!this.shown) return null;
    const now = this.now();
    const { key, track, at } = this.shown;
    const again = this.last !== null && now - this.last.at < 2 * SETTLED_MS;
    if (again && key === this.last!.key) return null;
    if (now - at >= SETTLED_MS) return { track };
    return again ? null : { tooSoon: track };
  }
}
