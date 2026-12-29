/** The Now playing widget's settings in Overlay layouts (S-O03): its card's settings, and its preview. Pure, so it is tested alone. */
import {
  MUSIC_SETTINGS_DEFAULTS,
  NOW_PLAYING_SAMPLE,
  NOW_PLAYING_WIDGET,
  type MusicSettingsView,
  type PlayerLayout,
  type PlayerState,
  type PlayerTheme,
  type PlayerWidget,
} from "@showsteward/protocol";

export type CardSettings = MusicSettingsView["card"];

/** What the widget is filled with in a preview: the made-up track, always on show. */
export function sampleProps(card: CardSettings = MUSIC_SETTINGS_DEFAULTS.card): Record<string, unknown> {
  const { title, artist } = NOW_PLAYING_SAMPLE;
  return { playing: { id: "sample", title, artist: card.artist ? artist : "", art: card.artwork, artwork: null, requested: "", until: null } };
}

/** The preview: this widget alone, where the layout has it. */
export function cardPreviewState(
  { x, y, width, height, props }: PlayerWidget,
  canvas: PlayerLayout["canvas"],
  card: CardSettings,
  theme: PlayerTheme,
): PlayerState {
  return {
    layout: {
      canvas,
      widgets: [
        { id: "now-playing", type: NOW_PLAYING_WIDGET, x, y, width, height, layer: 1, visible: true, props: { ...props, ...sampleProps(card), theme } },
      ],
    },
    theme,
  };
}
