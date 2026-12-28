/** The settings the small cards share (O-07: image, countdown, goal bar, next stream, latest follower and latest donation). */
import { fail, ok, type Result } from "@showsteward/protocol";
import { parseLook, textProp, type OverlayLook } from "./look.js";
import type { RawProps } from "./types.js";

export const CARD_ALIGNS = ["left", "center", "right"] as const;
export type CardAlign = (typeof CARD_ALIGNS)[number];

/** Label text: short, as the cards in the approved design ("Nether trip in", "Latest follower"). */
export const CARD_LABEL_MAX = 60;

export interface CardProps {
  readonly label: string;
  readonly align: CardAlign;
  readonly look: OverlayLook;
}

/** The props every card widget has: label (with this default), align and look. */
export function parseCardProps(raw: RawProps, defaults: { label: string; align: CardAlign }): Result<CardProps> {
  const label = textProp(raw, "label", CARD_LABEL_MAX, defaults.label);
  if (!label.ok) return label;
  const align = raw.align ?? defaults.align;
  if (!CARD_ALIGNS.includes(align as CardAlign)) return fail('align must be "left", "center" or "right"');
  const look = parseLook(raw);
  if (!look.ok) return look;
  return ok({ label: label.value, align: align as CardAlign, look: look.value });
}
