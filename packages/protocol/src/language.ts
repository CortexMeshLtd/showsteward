/**
 * S-02's Language (General › Language and region): which English ShowSteward's own windows are in.
 * The Core keeps it in the `app` area (`language`); every window follows it at once, as it does the
 * clock. English (United States) changes the spelling of ShowSteward's own words and the way dates
 * and times are written (packages/ui's spelling.ts, apps/desktop/src/renderer/language.ts); it never
 * changes what viewers wrote, the streamer's own words, file names, the overlay, or anything sent to
 * Twitch, OBS or Discord. Only the languages the mock-up draws are here: more come over time.
 */

/** The choices, in the order the menu lists them. A new copy starts on the first. */
export const APP_LANGUAGES = ["en-GB", "en-US"] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];

/** The language a new copy starts on. */
export const DEFAULT_APP_LANGUAGE: AppLanguage = "en-GB";

/** What the menu calls each one. */
export const APP_LANGUAGE_NAMES: Readonly<Record<AppLanguage, string>> = {
  "en-GB": "English (United Kingdom)",
  "en-US": "English (United States)",
};

export const isAppLanguage = (value: unknown): value is AppLanguage => typeof value === "string" && (APP_LANGUAGES as readonly string[]).includes(value);
