/**
 * The names a theme is made of. Apart from the settings' schemas (overlay-player.ts), so that what draws a theme on an
 * exported theme page doesn't bring the reader of schemas with it.
 */

/** S-O01: ShowSteward's own overlay themes. */
export const OVERLAY_THEME_IDS = [
  "marquee",
  "clean",
  "neon",
  "cosy",
  "ammo-crate",
  "paintball",
  "standing-stone",
  "stained-glass",
  "patchwork",
  "blueprint",
  "night-tape",
  "bramble",
  "pit-board",
  "heritage-stripes",
] as const;
export type OverlayThemeId = (typeof OVERLAY_THEME_IDS)[number];

/** The kinds of game they are made for, as the screens that offer them sort them. */
export const THEME_GAMES = ["any", "shooters", "fantasy", "cosy", "horror", "racing"] as const;
export type ThemeGame = (typeof THEME_GAMES)[number];

/** S-O06's five parts: each is styled on its own. */
export const OWN_THEME_PARTS = ["alerts", "chat", "now-playing", "widgets", "tags"] as const;
export type OwnThemePart = (typeof OWN_THEME_PARTS)[number];
