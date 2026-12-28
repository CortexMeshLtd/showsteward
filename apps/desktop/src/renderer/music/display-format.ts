/** S-M11 Now-playing display: where the corner buttons put the widget, its themes and its preview. Pure, so it is tested alone. */
import {
  isBuiltInOverlayTheme,
  MUSIC_SETTINGS_DEFAULTS,
  NOW_PLAYING_SAMPLE,
  NOW_PLAYING_WIDGET,
  nowPlayingTheme,
  OVERLAY_THEMES,
  type MusicSettingsView,
  type OverlayThemeSettings,
  type OwnTheme,
  type PlayerLayout,
  type PlayerState,
  type PlayerWidget,
} from "@showsteward/protocol";

export type CardSettings = MusicSettingsView["card"];
type Canvas = PlayerLayout["canvas"];
type Box = Pick<PlayerWidget, "x" | "y" | "width" | "height">;

export const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export type Corner = (typeof CORNERS)[number];
export const CORNER_NAMES: Readonly<Record<Corner, string>> = {
  "top-left": "Top left",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};

/** The widget's size on a 1920 x 1080 canvas when it is added, for the preview of a layout without one. */
const NEW_BOX = { width: 860, height: 300 };
/** The room the widget keeps around its card for the glow, at 100% (player.css .ss-np). */
const INSET = 46;

const sizeOf = (widget: Pick<PlayerWidget, "props"> | null): number => (typeof widget?.props.textSize === "number" ? widget.props.textSize / 100 : 1);

/** The box's place in a corner: the card 2.5% in from the side and 5% from the edge, as O-04 draws it. */
export function cornerPlace(corner: Corner, widget: Pick<PlayerWidget, "width" | "height" | "props">, canvas: Canvas): { x: number; y: number } {
  const inset = INSET * sizeOf(widget);
  const x = Math.max(0, Math.round(canvas.width * 0.025 - inset));
  const y = Math.max(0, Math.round(canvas.height * 0.05 - inset));
  return {
    x: corner.endsWith("left") ? x : canvas.width - widget.width - x,
    y: corner.startsWith("top") ? y : canvas.height - widget.height - y,
  };
}

/** The corner the widget is in, or null when it has been put somewhere else. */
export function cornerOf(widget: Box & Pick<PlayerWidget, "props">, canvas: Canvas): Corner | null {
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 2;
  return (
    CORNERS.find((corner) => {
      const at = cornerPlace(corner, widget, canvas);
      return near(at.x, widget.x) && near(at.y, widget.y);
    }) ?? null
  );
}

export interface ThemeChoice {
  id: string;
  label: string;
}

/** The built-in themes, and the one of the streamer's own that the overlay or the card is in. */
export function themeChoices(settings: OverlayThemeSettings, picked: string | null, own: readonly OwnTheme[]): ThemeChoice[] {
  const mine = own.filter((t) => t.id === settings.theme || t.id === picked).map((t) => ({ id: t.id, label: t.name }));
  return [...OVERLAY_THEMES.map((t) => ({ id: t.id, label: t.name })), ...mine];
}

/** The theme the card is drawn in, as one of the choices. */
export function themeInUse(settings: OverlayThemeSettings, picked: string | null, own: readonly OwnTheme[]): string {
  const there = (id: string): boolean => isBuiltInOverlayTheme(id) || own.some((t) => t.id === id);
  return picked !== null && there(picked) ? picked : there(settings.theme) ? settings.theme : "marquee";
}

/** What picking a theme saves: the overlay's own is "follow it", so a new overlay theme changes the card too. */
export const pickedTheme = (id: string, settings: OverlayThemeSettings): string | null => (id === settings.theme ? null : id);

/** What the widget is filled with in a preview: the mock-up's track, always on show. */
export function sampleProps(card: CardSettings = MUSIC_SETTINGS_DEFAULTS.card): Record<string, unknown> {
  const { title, artist } = NOW_PLAYING_SAMPLE;
  return { playing: { id: "sample", title, artist: card.artist ? artist : "", art: card.artwork, artwork: null, requested: "", until: null } };
}

/** The preview: this widget alone, where the layout has it (or where a new one goes). */
export function cardPreviewState(
  widget: PlayerWidget | null,
  canvas: Canvas,
  card: CardSettings,
  settings: OverlayThemeSettings,
  own: readonly OwnTheme[],
): PlayerState {
  const at = widget ?? { ...NEW_BOX, ...cornerPlace("bottom-right", { ...NEW_BOX, props: {} }, { width: 1920, height: 1080 }), props: {} };
  const { x, y, width, height } = at;
  const theme = nowPlayingTheme(card.theme, settings, own);
  return {
    layout: {
      canvas: widget ? canvas : { width: 1920, height: 1080 },
      widgets: [
        { id: "now-playing", type: NOW_PLAYING_WIDGET, x, y, width, height, layer: 1, visible: true, props: { ...at.props, ...sampleProps(card), theme } },
      ],
    },
    theme,
  };
}
