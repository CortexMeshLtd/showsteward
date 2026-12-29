/**
 * S-19 Appearance: how ShowSteward's own windows look on the streamer's screen. Kept by the Core in the
 * settings area "appearance", so every window (the dashboard and its compact strip, the setup wizard, the
 * Studio) shows the same, and it is there after a restart. None of
 * it reaches the overlay or anything viewers see.
 */
import { z } from "zod";

/** "system": as Windows is set (Settings, Personalisation, Colours). */
export const APPEARANCE_THEMES = ["dark", "light", "system"] as const;
export type AppearanceTheme = (typeof APPEARANCE_THEMES)[number];

export const APPEARANCE_DENSITIES = ["comfortable", "compact"] as const;
export type AppearanceDensity = (typeof APPEARANCE_DENSITIES)[number];

/** Chat text, compared with the rest: the same size, or larger. */
export const CHAT_TEXT_SIZES = ["same", "larger", "largest"] as const;
export type ChatTextSize = (typeof CHAT_TEXT_SIZES)[number];

/** The swatches S-19 draws, in its order. Their colours for each theme are in packages/ui tokens.css ([data-accent]). */
export const ACCENTS = ["pink", "cyan", "violet", "green", "amber"] as const;
export type Accent = (typeof ACCENTS)[number];

/** "system": as Windows is set (Settings, Accessibility, Visual effects, Animation effects). */
export const REDUCE_MOTION = ["system", "on", "off"] as const;
export type ReduceMotion = (typeof REDUCE_MOTION)[number];

/** Text size in percent: the smallest, the largest, and the step between. */
export const TEXT_SIZE = { min: 80, max: 130, step: 5, usual: 100 } as const;

/** "auto": worked out for each window from its own width (decision 98). A size the streamer picked is always the one used. */
export type TextPercent = number | "auto";

/** What "auto" is in a window this wide, in the monitor's own pixels. A maximised window is a little under the monitor's 2,560 or 3,840 where the taskbar is at the side. */
export const automaticTextPercent = (windowWidth: number): number => (windowWidth >= 3700 ? 125 : windowWidth >= 2450 ? 110 : TEXT_SIZE.usual);

export const appearanceSchema = z.strictObject({
  theme: z.enum(APPEARANCE_THEMES),
  density: z.enum(APPEARANCE_DENSITIES),
  /** Percent of the usual size, for every ShowSteward window; "auto" is each window's own. */
  textPercent: z.union([
    z.literal("auto"),
    z
      .number()
      .int()
      .min(TEXT_SIZE.min)
      .max(TEXT_SIZE.max)
      .refine((n) => n % TEXT_SIZE.step === 0, `text size goes in steps of ${TEXT_SIZE.step}`),
  ]),
  chatText: z.enum(CHAT_TEXT_SIZES),
  accent: z.enum(ACCENTS),
  reduceMotion: z.enum(REDUCE_MOTION),
  /** "Show colour names with status dots": the colour's name beside every dot. */
  dotNames: z.boolean(),
});
export type Appearance = z.output<typeof appearanceSchema>;

/** How ShowSteward looks until the streamer changes it. */
export const APPEARANCE_DEFAULTS: Appearance = {
  theme: "dark",
  density: "comfortable",
  textPercent: "auto",
  chatText: "same",
  accent: "pink",
  reduceMotion: "system",
  dotNames: false,
};

/** S-19's words for each choice. */
export const APPEARANCE_WORDS = {
  theme: { dark: "Dark", light: "Light", system: "Match Windows" },
  density: { comfortable: "Comfortable", compact: "Compact" },
  chatText: { same: "Same", larger: "Larger", largest: "Largest" },
  accent: { pink: "Marquee pink", cyan: "Cyan", violet: "Violet", green: "Green", amber: "Amber" },
  reduceMotion: { system: "Match Windows", on: "On", off: "Off" },
} as const satisfies {
  theme: Record<AppearanceTheme, string>;
  density: Record<AppearanceDensity, string>;
  chatText: Record<ChatTextSize, string>;
  accent: Record<Accent, string>;
  reduceMotion: Record<ReduceMotion, string>;
};

/**
 * Reads a saved appearance. Each part that is missing or can't be read is the default, so one bad value
 * never throws the rest away (an older or newer copy of the file, edited by hand).
 */
export function readAppearance(data: unknown): Appearance {
  const given = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(APPEARANCE_DEFAULTS) as (keyof Appearance)[]) {
    const one = appearanceSchema.shape[key].safeParse(given[key]);
    out[key] = one.success ? one.data : APPEARANCE_DEFAULTS[key];
  }
  return out as Appearance;
}
