/** What a theme's alerts play, in words and small sums (S-O84, decision 92). Pure, so it is tested alone. */
import {
  BASE_FOLDER,
  lookNamedAt,
  OVERLAY_THEMES,
  type AnyAlertKey,
  type LookPlace,
  type LookSummary,
  type OwnTheme,
  type ThemeAlert,
} from "@showsteward/protocol";
import { showing } from "../alert-looks/alert-looks-format.js";
import type { AlertTry } from "../alert-looks/alert-view.js";
import type { PreviewedLook } from "./look-preview.js";
import { placesAbove } from "./theme-places.js";

/** The animation it plays in this theme: the streamer's pick while there is one, or the theme's own. */
export const plays = ({ own, pick, pickGone }: Pick<ThemeAlert, "own" | "pick" | "pickGone">): string => (pickGone ? own : (pick ?? own));
export const isPicked = ({ pick, pickGone }: Pick<ThemeAlert, "pick" | "pickGone">): boolean => pick !== null && !pickGone;

/** Under "Looks as in Hearth" on the alert's own page. */
export const looksLine = (alert: Pick<ThemeAlert, "pick" | "pickGone" | "name" | "ownHtml">): string =>
  isPicked(alert) ? `Your pick: ${alert.name}` : alert.ownHtml ? "HTML of its own" : "The theme's own animation";

const seconds = (ms: number): string => `${Number((ms / 1000).toFixed(1))} s`;
/** Under an alert's name in the list: "Hearth's own · 6 s", "Party · 6 s". */
export const playsLine = (alert: ThemeAlert, theme: string): string => `${isPicked(alert) ? alert.name : `${theme}'s own`} · ${seconds(alert.durationMs)}`;

/** Under "Sound": whose it is, and which. */
export const soundLine = ({ sound, ownSound, ...alert }: Pick<ThemeAlert, "sound" | "ownSound" | "pick" | "pickGone">): string =>
  ownSound
    ? `The alert's own: ${sound ?? "none"}. It is the same in every theme.`
    : sound === null
      ? "None comes with this animation. An alert can have its own."
      : `${isPicked(alert) ? "Comes with the animation" : "The theme's"}: ${sound}. An alert can have another.`;

/** Whose folder a picked animation is in: "Base animations", "Neon". */
export const folderWords = (folder: string | null, own: readonly Pick<OwnTheme, "id" | "name">[]): string =>
  folder === null || folder === BASE_FOLDER ? "Base animations" : ([...own, ...OVERLAY_THEMES].find((t) => t.id === folder)?.name ?? "another theme");

export const placeOf = ({ alert, variation }: Pick<ThemeAlert, "alert" | "variation">): LookPlace => ({ kind: "alert", alert, variation });

/**
 * The HTML viewers see an alert in, in one of the streamer's own themes: its own, that of the alert it varies, or that of all alerts.
 * Whatever plays has it on its card. A video, or an animation made to be on its own, has no card and plays as it is.
 */
export function themeAlertLook(
  theme: OwnTheme | null,
  alert: Pick<ThemeAlert, "alert" | "variation" | "label" | "hasCard">,
  type: AnyAlertKey,
  looks: readonly LookSummary[],
): PreviewedLook {
  if (!theme || !alert.hasCard) return "built-in";
  const place = placeOf(alert);
  const look = [place, ...placesAbove(place)].map((p) => lookNamedAt(theme, p)).find((id) => id !== undefined) ?? null;
  // "Sub, Tier 2": what the size is for comes last.
  const variation = alert.variation === null ? null : { number: alert.variation, words: alert.label.split(", ").at(-1)! };
  return showing(looks, { look }, { type, variation });
}

/** What an alert is tried in, in this theme: a preview of a theme that isn't on stream would otherwise have what plays now. */
export function playsIn({ kind, id, variation, animation }: AlertTry, alerts: readonly ThemeAlert[] | null): Pick<AlertTry, "animation"> {
  if (animation !== undefined || !alerts) return {};
  const its =
    id === undefined
      ? alerts.find((a) => a.variation === null && a.key === `alert-${kind}`)
      : alerts.find((a) => a.alert === id && a.variation === (variation ?? null));
  return its ? { animation: plays(its) } : {};
}

/** The one an address names, else the first. */
export const openAlert = (alerts: readonly ThemeAlert[], key: string | null): ThemeAlert | null => alerts.find((a) => a.key === key) ?? alerts[0] ?? null;
