/**
 * The overlay theme (S-O01): one setting that everything ShowSteward draws on stream follows.
 *
 * - Kept in the `overlay-theme` settings area: the theme in use, and for each theme the accent
 *   colour and font the streamer picked ("kept with each theme, so you can switch back without
 *   losing them"). Never saved in the layout.
 * - Just before the overlay state is published, `withTheme` puts the theme's look into every
 *   widget that draws in a look (chat, counters, the info cards, the text card
 *   and the animation stages' name tags), and the accent and font into the state for the page's stage. A widget's own
 *   saved `look` is overridden: the theme decides.
 * - The alerts follow it (decision 92): an alert names no animation, and what plays is the streamer's pick in the theme on
 *   stream, or the theme's own (themePlays). Picks are here too, by theme.
 * - Themes of the streamer's own (decision 37, own-themes.ts): the saved theme id may be one of
 *   theirs. What is drawn comes from the one resolver, `resolveOverlayTheme` in the protocol: the
 *   look it was made from keeps the widgets' shapes, and its parts' styles go on the stage.
 */
import {
  isBuiltInOverlayTheme,
  overlayThemeSettingsSchema,
  overlayThemeTweak,
  ownProps,
  resolveOverlayTheme,
  slotAnimation,
  widgetTypeOf,
  type AlertSetSlot,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OverlayThemeSettings,
  type OverlayThemeUseResult,
  type OwnTheme,
  type PlayerState,
  type PlayerStateWidget,
  type ThemePickKey,
  type ThemePicks,
} from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

export function parseOverlayThemeSettings(data: unknown): OverlayThemeSettings {
  const parsed = overlayThemeSettingsSchema.safeParse(data);
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "not overlay theme settings");
  return parsed.data;
}

export const overlayThemeArea = defineArea<OverlayThemeSettings>({
  name: "overlay-theme",
  version: 2,
  defaults: parseOverlayThemeSettings({}),
  parse: parseOverlayThemeSettings,
  // Decision 92: no theme had picks. What the alerts played becomes picks in ../theme-alerts/move.ts, which has the rules too.
  migrations: [{ from: 1, migrate: (data) => ({ ...(data as object), picks: {} }) }],
});

/** A copy of the state that draws in the theme: each themed widget's look, and the accent and font (or an own theme) for the stage. */
export function withTheme(state: PlayerState, settings: OverlayThemeSettings, own: readonly OwnTheme[] = []): PlayerState {
  const theme = resolveOverlayTheme(settings, own);
  const look = theme.look;
  const widgets = state.layout.widgets.map((widget): PlayerStateWidget => {
    if (!widgetTypeOf(widget.type)?.themed) return widget;
    return { ...widget, props: ownProps(widget.type, widget.props), live: { ...widget.live, look } };
  });
  return { ...state, layout: { ...state.layout, widgets }, theme };
}

/** Which built-in theme's animations are a theme's own: its own, or those of the one the streamer's was made from. */
export function themeAnimations(theme: string, own: readonly OwnTheme[]): OverlayThemeId {
  return isBuiltInOverlayTheme(theme) ? theme : (own.find((t) => t.id === theme)?.alertSet ?? "marquee");
}

/** What a theme plays for an alert, or a variation of one: the streamer's pick while it is there, or else the theme's own. Worked out nowhere else. */
export function themePlays(
  settings: OverlayThemeSettings,
  own: readonly OwnTheme[],
  { theme = settings.theme, slot, key }: { readonly theme?: string; readonly slot: AlertSetSlot; readonly key: ThemePickKey | null },
  isThere: (animation: string) => boolean,
): string {
  const pick = key === null ? undefined : settings.picks[theme]?.[key];
  if (pick !== undefined && isThere(pick)) return pick;
  const set = themeAnimations(theme, own);
  return slotAnimation(set, slot)?.id ?? `${set}-${slot}`;
}

/** The same settings with another set of picks for a theme; one with none isn't written. */
export function withPicks(settings: OverlayThemeSettings, theme: string, picks: ThemePicks): OverlayThemeSettings {
  const { [theme]: _had, ...others } = settings.picks;
  return { ...settings, picks: Object.keys(picks).length > 0 ? { ...others, [theme]: picks } : others };
}

export interface OverlayThemeDeps {
  /** Must be open, with `overlayThemeArea` registered. */
  settings: Settings;
  /** What each alert plays in a theme, by the alert's id. */
  alertsIn: (theme: string) => ReadonlyMap<string, string>;
  logger: Logger;
  /** The streamer's own themes (own-themes.ts); none when not given. */
  ownThemes?: () => readonly OwnTheme[];
}

export interface OverlayTheme {
  get(): OverlayThemeSettings;
  /** A built-in theme's id, or one of the streamer's own. */
  use(theme: string): Promise<OverlayThemeUseResult>;
  tweak(theme: OverlayThemeId, change: { accent?: string | null; font?: OverlayThemeFont }): Promise<OverlayThemeSettings>;
  /** Called after every change, from here or outside (a profile import, a restore). */
  subscribe(listener: (settings: OverlayThemeSettings) => void): () => void;
}

export function createOverlayTheme(deps: OverlayThemeDeps): OverlayTheme {
  const log = deps.logger.child("overlay-theme");
  const get = (): OverlayThemeSettings => deps.settings.get(overlayThemeArea);

  return {
    get,
    async use(theme) {
      if (!isBuiltInOverlayTheme(theme) && !deps.ownThemes?.().some((t) => t.id === theme)) throw new Error("That theme is not there any more. Pick another.");
      const before = get();
      const played = deps.alertsIn(before.theme);
      if (before.theme !== theme) await deps.settings.set(overlayThemeArea, { ...before, theme });
      const changed = [...deps.alertsIn(theme)].filter(([alert, animation]) => played.get(alert) !== animation).length;
      log.info("overlay theme used", { theme, alertsChanged: changed });
      return { settings: get(), alerts: { changed, note: null } };
    },
    async tweak(theme, change) {
      const now = get();
      const tweak = { ...overlayThemeTweak(now, theme) };
      if (change.accent !== undefined) tweak.accent = change.accent === null ? null : change.accent.toLowerCase();
      if (change.font !== undefined) tweak.font = change.font;
      await deps.settings.set(overlayThemeArea, { ...now, tweaks: { ...now.tweaks, [theme]: tweak } });
      return get();
    },
    subscribe: (listener) => deps.settings.subscribe(overlayThemeArea, listener),
  };
}
