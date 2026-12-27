/**
 * The now-playing widget (O-04, S-M11; milestone M9) as the overlay page gets it, and its own settings.
 *
 * - The Core puts what to show into the widget's `playing` prop just before it publishes the overlay
 *   state, as polls and counters are, so a page that loads or reconnects mid-track is right at once.
 *   No `playing`: nothing shows.
 * - Only what viewers can see goes there (decision record 24): the title, the artist, the cover's path
 *   on this overlay server and the line about who asked. Never the track's id, which can be a file's path.
 * - What it says and how long it stays is `musicSettingsSchema.card` (S-M11). Its place and size are the
 *   layout's, and `textSize` is the widget's only setting of its own.
 */
import { z } from "zod";
import { isBuiltInOverlayTheme, resolveOverlayTheme, type OverlayThemeSettings } from "./overlay-screens.js";
import type { OwnTheme } from "./overlay-own-themes.js";
import { playerThemeSchema, type PlayerTheme } from "./overlay-player.js";
import { fail, ok, type Result } from "./validate.js";

const epochMs = z.number().int().nonnegative();

export const nowPlayingOnStreamSchema = z.object({
  /** Changes with every track, and with "Show it now", so the card comes in again. Says nothing about the track. */
  id: z.string().min(1).max(64),
  title: z.string().max(300),
  /** "": no artist, or "Show artist" is off. */
  artist: z.string().max(300),
  /** "Show artwork". */
  art: z.boolean(),
  /** The cover on this page's own server; null: the theme's own drawing in its place. */
  artwork: z
    .string()
    .max(300)
    .regex(/^\/music-art\//)
    .nullable(),
  /** "Requested by Rookwood"; "" when nobody asked. */
  requested: z.string().max(200),
  /** When it tucks away, or null to stay. */
  until: epochMs.nullable(),
  /** "Show it now" with no music playing: a sample, marked as one. */
  test: z.boolean().optional(),
});
export type NowPlayingOnStream = z.output<typeof nowPlayingOnStreamSchema>;

export const NOW_PLAYING_WIDGET_LIMITS = { minTextSize: 50, maxTextSize: 200 } as const;
export interface NowPlayingWidgetSettings {
  /** Percent; 100 is the mock-up's size. */
  readonly textSize: number;
}
export const NOW_PLAYING_WIDGET_DEFAULTS: NowPlayingWidgetSettings = { textSize: 100 };

/**
 * Which side and edge of the stream it is nearer. The overlay page finds that out from where it is; the Studio's preview,
 * which draws it by itself, is told.
 */
export const nowPlayingAtSchema = z.strictObject({ side: z.enum(["left", "centre", "right"]), edge: z.enum(["top", "bottom"]) });
export type NowPlayingAt = z.output<typeof nowPlayingAtSchema>;
/** `x` and `y`: the middle of its box, as shares of the canvas. */
export const nowPlayingAt = (x: number, y: number): NowPlayingAt => ({
  side: x < 0.4 ? "left" : x > 0.6 ? "right" : "centre",
  edge: y < 0.5 ? "top" : "bottom",
});

export interface NowPlayingWidgetProps extends NowPlayingWidgetSettings {
  readonly playing: NowPlayingOnStream | null;
  /** The theme it is drawn in: the overlay's, or the one picked for it in S-M11. null: Marquee. */
  readonly theme: PlayerTheme | null;
  readonly at: NowPlayingAt | null;
}

/** The widget's props, defaults filled in. Never throws. */
export function parseNowPlayingWidgetProps(raw: Readonly<Record<string, unknown>>): Result<NowPlayingWidgetProps> {
  const { minTextSize, maxTextSize } = NOW_PLAYING_WIDGET_LIMITS;
  const textSize = raw.textSize ?? NOW_PLAYING_WIDGET_DEFAULTS.textSize;
  if (typeof textSize !== "number" || !Number.isInteger(textSize) || textSize < minTextSize || textSize > maxTextSize)
    return fail(`textSize must be a whole number from ${minTextSize} to ${maxTextSize}`);
  let playing: NowPlayingOnStream | null = null;
  if (raw.playing !== undefined && raw.playing !== null) {
    const parsed = nowPlayingOnStreamSchema.safeParse(raw.playing);
    if (!parsed.success) return fail("playing must be a track as the Core sends it");
    playing = parsed.data;
  }
  let theme: PlayerTheme | null = null;
  if (raw.theme !== undefined && raw.theme !== null) {
    const parsed = playerThemeSchema.safeParse(raw.theme);
    if (!parsed.success) return fail("theme must be an overlay theme");
    theme = parsed.data;
  }
  return ok({ textSize, playing, theme, at: nowPlayingAtSchema.safeParse(raw.at).data ?? null });
}

/**
 * The theme the card is drawn in. `picked` is S-M11's choice: null follows the overlay's, and so does a
 * theme of the streamer's own that has since been removed.
 */
export function nowPlayingTheme(picked: string | null, settings: OverlayThemeSettings, own: readonly OwnTheme[]): PlayerTheme {
  const there = picked !== null && (isBuiltInOverlayTheme(picked) || own.some((t) => t.id === picked));
  return resolveOverlayTheme(there ? { ...settings, theme: picked } : settings, own);
}

/** S-M11's line for a requested track: "Requested by {name}" with the name in. "" for nobody. */
export function requestWords(words: string, name: string | null): string {
  if (!name) return "";
  return words.replaceAll("{name}", name).trim().slice(0, 200);
}

/** The room its card can take: at more than the usual size it is bigger than its box, out from its corner of the canvas. */
export function nowPlayingRoom({ width, height, props = {} }: { width: number; height: number; props?: Readonly<Record<string, unknown>> | undefined }) {
  const size = typeof props.textSize === "number" ? Math.min(NOW_PLAYING_WIDGET_LIMITS.maxTextSize / 100, Math.max(1, props.textSize / 100)) : 1;
  return { width: Math.round(width * size), height: Math.round(height * size) };
}

/** The sample "Show it now" and the previews draw (the mock-up's). */
export const NOW_PLAYING_SAMPLE = { title: "Paperweight Waltz", artist: "Hold Music Heroes", requestedBy: "Rookwood" } as const;
