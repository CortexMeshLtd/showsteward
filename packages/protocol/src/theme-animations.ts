/**
 * Decision 92: a theme owns its alerts and its animations.
 *
 * - An alert's rule names no animation. Its step has `themeSlotRef(slot)` where an id would be ("theme:raid"), and which
 *   animation plays is worked out when it plays: the pick the theme on stream has for that alert or variation, or else the
 *   theme's own for the slot.
 * - Picks are in the `overlay-theme` area, by theme (`picks[theme][key]`), for built-in themes and the streamer's own alike.
 *   Copying a theme copies them and deleting it deletes them.
 * - Every animation is in one folder: "base", or a theme's id.
 */
import { z } from "zod";
import { ALERT_SET_SLOTS, type AlertSetSlot } from "./animation-catalogue.js";
import { animationIdSchema } from "./animation.js";

export const BASE_FOLDER = "base";
/** "base", or the id of a built-in theme or one of the streamer's own. */
export const animationFolderSchema = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/, "must be a folder");
export type AnimationFolder = z.output<typeof animationFolderSchema>;

export const ANIMATION_KINDS = ["html", "video"] as const;
export type AnimationKind = (typeof ANIMATION_KINDS)[number];

const REF = "theme:";
/** What an alert's step has in place of an animation's id. */
export const themeSlotRef = (slot: AlertSetSlot): string => `${REF}${slot}`;
export function themeSlotOf(animation: string): AlertSetSlot | null {
  const slot = animation.startsWith(REF) ? animation.slice(REF.length) : null;
  return ALERT_SET_SLOTS.find((s) => s === slot) ?? null;
}

/** Which alert a pick is for: the alert's id, or that and a variation's own number, "alert-cheer/2". */
export const themePickKeySchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}(?:\/[1-9][0-9]{0,5})?$/, "must be an alert, or an alert and one of its sizes");
export type ThemePickKey = z.output<typeof themePickKeySchema>;
export const themePickKey = (alert: string, variation?: number | null): ThemePickKey => (variation ? `${alert}/${variation}` : alert);

export const themePicksSchema = z.record(themePickKeySchema, animationIdSchema);
export type ThemePicks = z.output<typeof themePicksSchema>;
/** The alert a pick is for, and the variation's own number; null for the alert itself. */
export function themePickOf(key: ThemePickKey): { alert: string; variation: number | null } {
  const [alert = "", variation] = key.split("/");
  return { alert, variation: variation === undefined ? null : Number(variation) };
}

/** One alert, or one variation of an alert, in a theme (S-O84). */
export const themeAlertSchema = z.object({
  key: themePickKeySchema,
  alert: z.string().max(64),
  /** A variation's own number; null for the alert itself. */
  variation: z.number().int().positive().nullable(),
  /** "Raid", or "Cheer, 1,000 bits or more". */
  label: z.string().max(160),
  enabled: z.boolean(),
  slot: z.enum(ALERT_SET_SLOTS),
  /** The theme's own animation for it. */
  own: animationIdSchema,
  /** The streamer's pick in this theme; null when it plays the theme's own. */
  pick: animationIdSchema.nullable(),
  /** The pick isn't there any more, so the theme's own plays. */
  pickGone: z.boolean(),
  /** What plays: its name, how long, and the name of its sound (null: silent). */
  name: z.string().max(80),
  durationMs: z.number().int().positive(),
  sound: z.string().max(80).nullable(),
  /** The alert has a sound of its own, which plays in every theme. */
  ownSound: z.boolean(),
  /** What plays has a card, one of ShowSteward's or of the streamer's own: the theme's HTML is drawn in its place. A video has none. */
  hasCard: z.boolean(),
  /** The theme has HTML of its own for this one alert or variation (decision 76). */
  ownHtml: z.boolean(),
});
export type ThemeAlert = z.output<typeof themeAlertSchema>;

/** themeAlerts.list: every alert in a theme, in the Alerts page's order, each followed by its variations. */
export const themeAlertsParamsSchema = z.object({ theme: animationFolderSchema });
export const themeAlertsSchema = z.object({ theme: animationFolderSchema, alerts: z.array(themeAlertSchema).max(1000) });
export type ThemeAlerts = z.output<typeof themeAlertsSchema>;

/** themeAlerts.pick: plays this animation for the alert in this theme only; null goes back to the theme's own. Returns `themeAlerts.list`. */
export const themeAlertPickParamsSchema = z.object({ theme: animationFolderSchema, key: themePickKeySchema, animation: animationIdSchema.nullable() });

/** animations.move: the streamer's own only, to another folder. */
export const animationMoveParamsSchema = z.object({ id: animationIdSchema, folder: animationFolderSchema });

/** An animation as its editor has it (S-O87). The text is the whole of it: effects and sounds are tags in the HTML. */
export interface HtmlAnimationText {
  readonly html: string;
  readonly css: string;
}
/** A mistake in it. `line` is in the part named, from 1. */
export interface HtmlAnimationFault {
  readonly part: "html" | "css";
  readonly line: number;
  readonly text: string;
  /** An error stops the save. */
  readonly level: "error" | "warning";
}
