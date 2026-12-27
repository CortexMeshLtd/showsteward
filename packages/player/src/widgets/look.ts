/**
 * The four overlay looks (O-01 to O-07: Marquee, Clean, Neon and Cosy). A widget that draws on
 * stream takes a `look` prop and puts it on its container as `data-look`; player.css restyles
 * everything inside from there (custom properties first, a few rules of its own where a look
 * changes a shape). Marquee is the page's default look, so a widget without `look` is Marquee.
 *
 * The theme browser (S-O01) will set one look for the whole overlay; until then each widget
 * carries its own.
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import type { RawProps } from "./types.js";

export const OVERLAY_LOOKS = ["marquee", "clean", "neon", "cosy"] as const;
export type OverlayLook = (typeof OVERLAY_LOOKS)[number];

export const DEFAULT_LOOK: OverlayLook = "marquee";

/** The `look` prop: one of the four, default Marquee. */
export function parseLook(raw: RawProps): Result<OverlayLook> {
  const look = raw.look ?? DEFAULT_LOOK;
  if (typeof look !== "string" || !(OVERLAY_LOOKS as readonly string[]).includes(look)) return fail(`look must be ${OVERLAY_LOOKS.join(", ")}`);
  return ok(look as OverlayLook);
}

/**
 * Decision 37: marks a widget whose text size the streamer set (S-O03), so a theme of their own leaves
 * that size alone and scales only widgets on their default size (player.css, data-own-size).
 */
export function ownSize(element: HTMLElement, own: boolean): void {
  if (own) element.dataset.ownSize = "";
  else delete element.dataset.ownSize;
}

export function applyLook(element: HTMLElement, look: OverlayLook): void {
  element.dataset.look = look;
}

/** A plain-text field of a widget's props: a string of at most `max` characters, `fallback` when absent. */
export function textProp(raw: RawProps, key: string, max: number, fallback = ""): Result<string> {
  const value = raw[key] ?? fallback;
  if (typeof value !== "string" || value.length > max) return fail(`${key} must be text of up to ${max} characters`);
  return ok(value);
}
