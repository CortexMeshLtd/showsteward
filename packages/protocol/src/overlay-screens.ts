/**
 * The overlay settings screens (mock-ups S-O01 overlay themes, S-O03 widget settings): what crosses between the Core and the Studio window, and the countdown's "reached zero"
 * event for rules (O-07: "the countdown can run an action when it reaches zero").
 *
 * - Theme: one setting for everything ShowSteward draws (alerts' name tags, chat, widgets,
 *   counters), with an accent colour and a font kept for each theme ("Colour and font changes are
 *   kept with each theme, so you can switch back without losing them"). The saved theme id is not
 *   limited to the built-in ones: it may be a theme of their own (decision 37).
 * - Widgets: each placed widget's own settings, in one layout (decision record 47), checked by the
 *   player's own rules for its type.
 */
import { z } from "zod";
import {
  OVERLAY_THEME_FONTS,
  OVERLAY_THEME_IDS,
  overlayLayoutIdSchema,
  playerWidgetIdSchema,
  playerWidgetSchema,
  PLAYER_LIMITS,
  type OverlayThemeFont,
  type OverlayThemeId,
  type PlayerTheme,
} from "./overlay-player.js";
import { fail, ok, parseWith, type Result } from "./validate.js";
import { ownThemeLook, type OwnTheme } from "./overlay-own-themes.js";
import { animationFolderSchema, themePicksSchema } from "./theme-animations.js";
import { GOAL_REACHED_EVENT, GOAL_REACHED_SAMPLE, goalReachedPayloadSchema } from "./goal-bar.js";

const text = (max: number) => z.string().max(max);
const hex6 = z.string("must be a colour").regex(/^#[0-9a-fA-F]{6}$/, "must be a colour written as #rrggbb");

// ---------------------------------------------------------------- S-O01 themes

export const OVERLAY_THEME_FONT_LABELS: Readonly<Record<OverlayThemeFont, string>> = {
  theme: "Theme default",
  system: "System",
  rounded: "Rounded",
  condensed: "Condensed",
  typewriter: "Typewriter",
};

export const overlayThemeIdSchema = z.enum(OVERLAY_THEME_IDS, `must be one of ${OVERLAY_THEME_IDS.join(", ")}`);
export const overlayThemeFontSchema = z.enum(OVERLAY_THEME_FONTS, `must be one of ${OVERLAY_THEME_FONTS.join(", ")}`);

/** One theme's changes: an accent of the streamer's own (null: the theme's) and a font. */
export const overlayThemeTweakSchema = z.strictObject({
  accent: hex6.nullable().default(null),
  font: overlayThemeFontSchema.default("theme"),
});
export type OverlayThemeTweak = z.output<typeof overlayThemeTweakSchema>;

const untouched = (): OverlayThemeTweak => ({ accent: null, font: "theme" });

/** The most themes whose changes are kept (the built-in ones, and room for more). */
export const OVERLAY_THEME_TWEAKS_MAX = 64;

/**
 * A saved theme's id: a built-in one's, or a theme of the streamer's own (decision 37,
 * "own-…"). An own theme that no longer exists draws in Marquee (`resolveOverlayTheme`).
 */
export const overlayThemeRefSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "must be a theme id: lower-case letters, digits and dashes");

/** The `overlay-theme` settings area, and what overlayTheme.get returns. */
export const overlayThemeSettingsSchema = z.strictObject({
  theme: overlayThemeRefSchema.default("marquee"),
  /** Each theme's accent and font changes, by theme id; a theme with none here is untouched. */
  tweaks: z
    .record(overlayThemeRefSchema, overlayThemeTweakSchema)
    .refine((tweaks) => Object.keys(tweaks).length <= OVERLAY_THEME_TWEAKS_MAX, `must keep at most ${OVERLAY_THEME_TWEAKS_MAX} themes' changes`)
    .default(() => ({})),
  /** Decision 92: what the streamer picked for a theme's alerts, by theme, a built-in one's or their own. One with none plays its own. */
  picks: z.record(animationFolderSchema, themePicksSchema).default(() => ({})),
  /** Only while a set-up from before decision 92 is being moved: its picks are worked out, and its rules still name the animations. */
  moving: z.boolean().optional(),
});
export type OverlayThemeSettings = z.output<typeof overlayThemeSettingsSchema>;

export const isBuiltInOverlayTheme = (id: string): id is OverlayThemeId => (OVERLAY_THEME_IDS as readonly string[]).includes(id);

/** One theme's accent and font changes (untouched when none are saved). */
export const overlayThemeTweak = (settings: OverlayThemeSettings, id: string): OverlayThemeTweak => settings.tweaks[id] ?? untouched();

/**
 * The one place the theme setting becomes what the overlay draws with: the look every themed part
 * follows, and the accent and font. The Core's publish and the window's previews both read it. A
 * theme of the streamer's own (decision 37) draws with the shapes of the look it was made from and
 * its own parts' styles; one that is gone draws in Marquee.
 */
export function resolveOverlayTheme(settings: OverlayThemeSettings, own: readonly OwnTheme[]): PlayerTheme {
  if (!isBuiltInOverlayTheme(settings.theme)) {
    const mine = own.find((t) => t.id === settings.theme);
    if (mine) return { look: mine.look, accent: null, font: "theme", own: ownThemeLook(mine) };
    return { look: "marquee", accent: null, font: "theme" };
  }
  const tweak = overlayThemeTweak(settings, settings.theme);
  return { look: settings.theme, accent: tweak.accent, font: tweak.font };
}

/** S-O01 "Use this theme": a built-in theme or one of the streamer's own. */
export const overlayThemeUseParamsSchema = z.object({ theme: overlayThemeRefSchema });

export const overlayThemeUseResultSchema = z.object({
  settings: overlayThemeSettingsSchema,
  /** Every alert follows the theme (decision 92). `changed`: how many play something else now. `note` is always null. */
  alerts: z.object({ changed: z.number().int().nonnegative(), note: text(300).nullable() }),
});
export type OverlayThemeUseResult = z.output<typeof overlayThemeUseResultSchema>;

export const overlayThemeTweakParamsSchema = z.object({
  theme: overlayThemeIdSchema,
  /** Null puts the theme's own accent back; absent leaves it. */
  accent: hex6.nullable().optional(),
  font: overlayThemeFontSchema.optional(),
});

// ---------------------------------------------------------------- S-O03 widgets

/** The longest a countdown may be started for: 30 days. */
export const COUNTDOWN_MAX_SECONDS = 30 * 24 * 60 * 60;

export const overlayWidgetsParamsSchema = z.object({ layout: overlayLayoutIdSchema });

export const overlayWidgetsListSchema = z.object({
  /** Every widget of the layout, with its own saved settings (values the Core fills in on publish are not here). */
  widgets: z.array(playerWidgetSchema).max(PLAYER_LIMITS.maxWidgets),
  canvas: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  /** The overlay theme now, for the live preview. */
  theme: overlayThemeSettingsSchema,
  /** The Core's clock, ms since the Unix epoch, for showing a countdown's time left. */
  now: z.number().int().nonnegative(),
});
export type OverlayWidgetsList = z.output<typeof overlayWidgetsListSchema>;

export const overlayWidgetSetPropsParamsSchema = z.object({
  layout: overlayLayoutIdSchema,
  id: playerWidgetIdSchema,
  /** The widget's whole settings, or with `merge` only the changed ones. Checked by the player's own rules for its type. */
  props: z.record(z.string(), z.unknown()),
  /** Put `props` into the settings saved now, so a change made meanwhile (a donation moving a goal on) is kept. */
  merge: z.boolean().optional(),
  /** With `merge`: settings to take off. */
  remove: z.array(z.string().min(1).max(64)).max(50).optional(),
});

/** A countdown that is in several layouts runs in all of them. */
export const overlayCountdownParamsSchema = z.object({
  layout: overlayLayoutIdSchema,
  id: playerWidgetIdSchema,
  /** Starts it again from now; null stops it (shows nothing). */
  seconds: z.number().int().min(1).max(COUNTDOWN_MAX_SECONDS).nullable(),
});

// ---------------------------------------------------------------- the countdown's event

/** O-07 "the countdown can run an action when it reaches zero": a rule can start from it. */
export const countdownFinishedPayloadSchema = z.object({
  /** The countdown widget's id (a rule's "field equals" check picks one countdown). */
  widget: playerWidgetIdSchema,
  /** Its label as shown on stream ("Nether trip in"); may be empty. */
  label: text(60),
});

const entry = <S extends z.ZodType>(schema: S, label: string, example: z.input<S>) => ({ schema, label, example });

export const OVERLAY_EVENT_CATALOGUE = {
  "overlay.countdown.finished": entry(countdownFinishedPayloadSchema, "A countdown reached zero", { widget: "countdown", label: "Nether trip in" }),
  // S-O16: a goal bar with a target of its own reached it (goal-bar.ts).
  [GOAL_REACHED_EVENT]: entry(goalReachedPayloadSchema, "Goal reached", GOAL_REACHED_SAMPLE),
};
export type OverlayEventType = keyof typeof OVERLAY_EVENT_CATALOGUE;
export const OVERLAY_EVENT_TYPES = Object.keys(OVERLAY_EVENT_CATALOGUE) as OverlayEventType[];

function isOverlayEventType(type: string): type is OverlayEventType {
  return Object.hasOwn(OVERLAY_EVENT_CATALOGUE, type);
}
const unknownType = (type: string): Result<unknown> => fail(`"${type.slice(0, 64)}" is not a known event type`);

/** The same shape as `eventCatalogue` and `obsEventCatalogue`, for the overlay's own events. */
export const overlayEventCatalogue = {
  types: (): readonly string[] => OVERLAY_EVENT_TYPES,
  check: (type: string, payload: unknown): Result<unknown> =>
    isOverlayEventType(type) ? parseWith(OVERLAY_EVENT_CATALOGUE[type].schema as z.ZodType, payload, `payload of ${type}`) : unknownType(type),
  label: (type: string): string | null => (isOverlayEventType(type) ? OVERLAY_EVENT_CATALOGUE[type].label : null),
  example: (type: string): Result<unknown> =>
    isOverlayEventType(type) ? ok(JSON.parse(JSON.stringify(OVERLAY_EVENT_CATALOGUE[type].example)) as unknown) : unknownType(type),
};
