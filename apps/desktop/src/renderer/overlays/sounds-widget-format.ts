/**
 * The Sounds widget's page in Widgets (S-O29; O-30 and O-31, decision record 66): its words and its preview, pure
 * so they are tested alone. The preview is the real overlay player on a 1920 × 1080 canvas with the Alerts
 * element (its made-up small alert) and the widget at the mock-up's place, bottom right.
 */
import {
  SOUND_ALERT_MS,
  SOUNDS_FEED_EVENTS,
  SOUNDS_WIDGET_DEFAULTS,
  soundsWidgetSettings,
  widgetPlaceWords,
  type PlayerState,
  type PlayerTheme,
  type PlayerWidget,
  type SoundsPlayPayload,
  type SoundsSettings,
  type SoundsState,
  type SoundsWidgetSettings,
  type SoundView,
  type StreamEvent,
} from "@showsteward/protocol";

/** The made-up viewer and sound the preview shows before a real one plays. */
export const SAMPLE_VIEWER = "mossy_owl";
export const SAMPLE_SOUND = "#bonk";

/** The widget's settings, with what a widget that has none starts with. */
export const soundsSettingsOf = (widget: Pick<PlayerWidget, "props">): SoundsWidgetSettings => soundsWidgetSettings(widget.props) ?? SOUNDS_WIDGET_DEFAULTS;

/** The page's lead after its first line: "In Gameplay, bottom right." */
export const whereWords = (layout: string, widget: Pick<PlayerWidget, "x" | "y" | "width" | "height">, canvas: { width: number; height: number }): string =>
  `In ${layout}, ${widgetPlaceWords(widget, canvas)}.`;

/** "A, B and C". */
const listWords = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/** The "Your sounds" card: "3 of your 18 sounds are videos. A sound's length, …" */
export function videosLine(views: readonly SoundView[] | null): string {
  const tail = "A sound's length, volume and the part that plays are set on the sound.";
  if (views === null) return tail;
  const all = views.length;
  const videos = views.filter((v) => v.sound.kind === "video").length;
  if (all === 0) return `You have no sounds yet. ${tail}`;
  if (videos === 0) return `None of your ${all === 1 ? "sounds is a video" : `${all} sounds are videos`}. ${tail}`;
  return `${videos} of your ${all} ${all === 1 ? "sound" : "sounds"} ${videos === 1 ? "is a video" : "are videos"}. ${tail}`;
}

/** The "In your layouts" card: which layouts show a video's picture, and which play only its sound. */
export function layoutsLine(layouts: SoundsState["layouts"] | null): string {
  if (layouts === null || layouts.length === 0) return "A layout without a Sounds widget plays a video's sound without its picture.";
  const have = layouts.filter((l) => l.widget !== null).map((l) => l.name);
  const without = layouts.filter((l) => l.widget === null).map((l) => l.name);
  if (without.length === 0) return have.length === 1 ? `${have[0]} has a Sounds widget.` : "Every layout has a Sounds widget.";
  const rest = `${listWords(without)} ${without.length === 1 ? "doesn't" : "don't"}, so there a video's sound plays without its picture.`;
  if (have.length === 0) return `None of your layouts has a Sounds widget, so a video's sound plays without its picture.`;
  return `${listWords(have)} ${have.length === 1 ? "has" : "have"} a Sounds widget. ${rest[0]?.toUpperCase()}${rest.slice(1)}`;
}

/** "Play a video sound": the most played video sound whose file is there, else null (the button is greyed). */
export function mostPlayedVideo(views: readonly SoundView[] | null): SoundView | null {
  let best: SoundView | null = null;
  for (const view of views ?? []) {
    if (view.sound.kind !== "video" || view.problem !== null) continue;
    if (!best || view.plays > best.plays || (view.plays === best.plays && view.sound.name < best.sound.name)) best = view;
  }
  return best;
}

/** The small alert's words, filled in as the Core fills them for a test. */
export const filledAlert = (text: string, user: string, sound: string, count: number): string =>
  text.replace(/\{(user|sound|count)\}/g, (_, word: string) => (word === "user" ? user : word === "sound" ? sound : count.toLocaleString("en-GB")));

/** The same settings with the small alert left out of what the player draws. */
export const withoutSmallAlert = (settings: SoundsSettings): SoundsSettings => ({ ...settings, alert: { ...settings.alert, on: false } });

/** The widget's box on the preview's canvas: 46% of it wide, 5% from the right and 8% from the bottom (the mock-up's). */
export const PREVIEW_BOX = { x: 941, y: 438, width: 883, height: 556 } as const;
const CANVAS = { width: 1920, height: 1080 } as const;

/** The preview: the Alerts element with its made-up small alert (when it is on), and the widget with its made-up video. */
export function soundsPreviewState(widget: PlayerWidget, theme: PlayerTheme, settings: SoundsSettings | null): PlayerState {
  const alert = settings?.alert ?? { on: true, text: "{user} played {sound}", place: "top-left" as const };
  const { locked: _locked, anchor: _anchor, ...rest } = widget;
  return {
    layout: {
      canvas: CANVAS,
      widgets: [
        {
          id: "preview-alerts",
          type: "animation-stage",
          x: 0,
          y: 0,
          ...CANVAS,
          layer: 1,
          visible: true,
          props: { lane: "alerts" },
          live: {
            look: theme.look,
            soundSample: alert.on
              ? { user: SAMPLE_VIEWER, name: SAMPLE_SOUND, place: alert.place, text: filledAlert(alert.text, SAMPLE_VIEWER, SAMPLE_SOUND, 1) }
              : null,
          },
        },
        { ...rest, ...PREVIEW_BOX, layer: 2, visible: true, live: { look: theme.look, sample: { name: SAMPLE_SOUND, by: SAMPLE_VIEWER } } },
      ],
    },
    theme,
  };
}

let played = 0;

/** "Play a video sound": the sound as the Core would send it for a test, played in the preview only. */
export function previewPlay(view: SoundView, settings: SoundsSettings | null, at: number): StreamEvent {
  const { sound } = view;
  const name = `#${sound.name}`;
  const durationMs = Math.max(100, sound.endMs - sound.startMs);
  const alert = settings?.alert ?? { on: true, text: "{user} played {sound}", place: "top-left" as const };
  const payload: SoundsPlayPayload = {
    id: `preview-sound-${++played}`,
    asset: sound.asset,
    kind: sound.kind,
    startMs: sound.startMs,
    durationMs,
    volume: sound.volumePercent / 100,
    alert: alert.on
      ? {
          user: SAMPLE_VIEWER,
          text: filledAlert(alert.text, SAMPLE_VIEWER, name, view.plays + 1),
          place: alert.place,
          showMs: Math.min(SOUND_ALERT_MS.max, Math.max(SOUND_ALERT_MS.min, durationMs)),
        }
      : null,
    name,
    by: SAMPLE_VIEWER,
    test: true,
  };
  return { id: `preview-event-${played}`, type: SOUNDS_FEED_EVENTS.play, timestamp: at, source: "overlay", payload };
}
