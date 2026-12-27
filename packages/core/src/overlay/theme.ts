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
 * - The matching alert set (S-O01: "Each theme also brings a matching alert set. Your own
 *   animations keep their own look."): "Use this theme" moves the alerts to the new theme's
 *   built-in set only when they all play one of the four built-in themed sets now. Alerts on a set
 *   of the streamer's own, or a mix, stay as they are, and the result says so.
 * - Themes of the streamer's own (decision 37, own-themes.ts): the saved theme id may be one of
 *   theirs. What is drawn comes from the one resolver, `resolveOverlayTheme` in the protocol: the
 *   look it was made from keeps the widgets' shapes, and its parts' styles go on the stage. The
 *   alert stages also get the Alerts part (`ownCard`), so the themed alert sets' cards are drawn in
 *   it. Using one moves the alerts to the set it brings, as for a built-in theme.
 */
import {
  ALERT_SETS,
  OVERLAY_THEME_IDS,
  OVERLAY_THEMES,
  OWN_CARD_PROP,
  overlayThemeSettingsSchema,
  overlayThemeTweak,
  ownAlertCard,
  ownProps,
  resolveOverlayTheme,
  widgetTypeOf,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OverlayThemeSettings,
  type OverlayThemeUseResult,
  type OwnTheme,
  type PlayerState,
  type PlayerStateWidget,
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
  version: 1,
  defaults: parseOverlayThemeSettings({}),
  parse: parseOverlayThemeSettings,
});

/** The animation stage's prop for an own theme's Alerts part (the protocol's, kept here for the Core's own imports). */
export { OWN_CARD_PROP };

/** A copy of the state that draws in the theme: each themed widget's look, and the accent and font (or an own theme) for the stage. */
export function withTheme(state: PlayerState, settings: OverlayThemeSettings, own: readonly OwnTheme[] = []): PlayerState {
  const theme = resolveOverlayTheme(settings, own);
  const look = theme.look;
  const card = theme.own ? ownAlertCard(theme.own) : null;
  const widgets = state.layout.widgets.map((widget): PlayerStateWidget => {
    if (!widgetTypeOf(widget.type)?.themed) return widget;
    const live = { ...widget.live, look, ...(card && widget.type === "animation-stage" ? { [OWN_CARD_PROP]: card } : {}) };
    return { ...widget, props: ownProps(widget.type, widget.props), live };
  });
  return { ...state, layout: { ...state.layout, widgets }, theme };
}

/** What the theme needs from the alerts module (S-09's set). */
export interface ThemeAlerts {
  /** The one set every alert plays now, or null for a mix. */
  list(): { readonly set: string | null };
  useSet(set: string): Promise<{ readonly changed: number; readonly skipped: readonly { readonly reason: string }[] }>;
}

export interface OverlayThemeDeps {
  /** Must be open, with `overlayThemeArea` registered. */
  settings: Settings;
  alerts: ThemeAlerts;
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

const themeName = (id: string): string => OVERLAY_THEMES.find((t) => t.id === id)?.name ?? id;
const isBuiltInThemeSet = (set: string | null): set is OverlayThemeId => set !== null && (OVERLAY_THEME_IDS as readonly string[]).includes(set);

export function createOverlayTheme(deps: OverlayThemeDeps): OverlayTheme {
  const log = deps.logger.child("overlay-theme");
  const get = (): OverlayThemeSettings => deps.settings.get(overlayThemeArea);

  /** Moves alerts on a built-in themed set to the theme's set; anything else stays. */
  async function matchAlerts(theme: OverlayThemeId): Promise<OverlayThemeUseResult["alerts"]> {
    const now = deps.alerts.list().set;
    if (now === theme) return { changed: 0, note: null };
    if (!isBuiltInThemeSet(now)) {
      const own = now !== null && !ALERT_SETS.some((s) => s.id === now);
      return {
        changed: 0,
        note: own ? "Your alerts use a set of your own, so they keep their look." : "Your alerts use animations you chose one by one, so they keep their look.",
      };
    }
    try {
      const result = await deps.alerts.useSet(theme);
      const skipped = result.skipped.length;
      const note =
        result.changed > 0
          ? `Your alerts now use the ${themeName(theme)} set${skipped > 0 ? `; ${skipped} you changed in the rule editor stay as they are` : ""}.`
          : skipped > 0
            ? `Your alerts keep their look. ${result.skipped[0]?.reason ?? ""}`.trim().slice(0, 300)
            : null;
      return { changed: result.changed, note };
    } catch (err) {
      log.warn("could not move the alerts to the theme's set", { theme, error: err instanceof Error ? err.message : String(err) });
      return {
        changed: 0,
        note: `Your alerts could not be moved to the ${themeName(theme)} set: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300),
      };
    }
  }

  /**
   * A theme of the streamer's own that brings a set of their own (decision record 59's
   * "Intermission"): the alerts move to it, unless they use animations chosen one by one. A set that
   * has gone since leaves them as they are.
   */
  async function matchOwnSet(set: string, theme: string): Promise<OverlayThemeUseResult["alerts"]> {
    const now = deps.alerts.list().set;
    if (now === set) return { changed: 0, note: null };
    if (now === null) return { changed: 0, note: "Your alerts use animations you chose one by one, so they keep their look." };
    try {
      const result = await deps.alerts.useSet(set);
      const skipped = result.skipped.length;
      const note =
        result.changed > 0
          ? `Your alerts now use the ${theme} set${skipped > 0 ? `; ${skipped} you changed in the rule editor stay as they are` : ""}.`
          : skipped > 0
            ? `Your alerts keep their look. ${result.skipped[0]?.reason ?? ""}`.trim().slice(0, 300)
            : null;
      return { changed: result.changed, note };
    } catch (err) {
      log.warn("could not move the alerts to the theme's own set", { set, error: err instanceof Error ? err.message : String(err) });
      return { changed: 0, note: "The theme's own alert set isn't there any more, so your alerts keep their look." };
    }
  }

  return {
    get,
    async use(theme) {
      const own = (OVERLAY_THEME_IDS as readonly string[]).includes(theme) ? null : (deps.ownThemes?.().find((t) => t.id === theme) ?? null);
      if (!own && !(OVERLAY_THEME_IDS as readonly string[]).includes(theme)) throw new Error("That theme is not there any more. Pick another.");
      const before = get();
      if (before.theme !== theme) await deps.settings.set(overlayThemeArea, { ...before, theme });
      const alerts = own?.ownSet ? await matchOwnSet(own.ownSet, own.name) : await matchAlerts(own ? own.alertSet : (theme as OverlayThemeId));
      log.info("overlay theme used", { theme, alertsChanged: alerts.changed });
      return { settings: get(), alerts };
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
