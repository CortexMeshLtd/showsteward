/**
 * S-A02 (New animation): the new document's id, and the name a template card starts with. Pure, so
 * it is tested alone.
 */

/** Words after #animations/ that are screens, not animations (S-A02, S-A03, S-A04). */
export const RESERVED_ANIMATION_IDS: readonly string[] = ["new", "assets", "new-set", "set"];

/** "My text pop" -> "my-text-pop"; "my-text-pop-2" and on when taken. Never a screen's word or a built-in's id. */
export function newAnimationId(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56)
      .replace(/-+$/, "") || "animation";
  const free = (id: string): boolean => !taken.has(id) && !RESERVED_ANIMATION_IDS.includes(id);
  if (free(base)) return base;
  for (let n = 2; ; n++) {
    const id = `${base}-${n}`;
    if (free(id)) return id;
  }
}

/** The name field follows the chosen card until the streamer types their own. */
export function nameAfterSwitch(current: string, previousDefault: string, nextDefault: string): string {
  return current.trim() === "" || current === previousDefault ? nextDefault : current;
}
