import { describe, expect, it } from "vitest";
import {
  SOUNDS_FEED_EVENTS,
  SOUNDS_STARTING_SETTINGS,
  soundsPlayPayloadSchema,
  type PlayerTheme,
  type PlayerWidget,
  type SoundView,
} from "@showsteward/protocol";
import {
  layoutsLine,
  mostPlayedVideo,
  previewPlay,
  soundsPreviewState,
  soundsSettingsOf,
  videosLine,
  whereWords,
  withoutSmallAlert,
} from "./sounds-widget-format.js";

const view = (name: string, kind: "sound" | "video", plays: number, problem: string | null = null): SoundView =>
  ({
    sound: { id: `id${name}xx`, name, kind, asset: `${name}.mp4`, startMs: 1000, endMs: 3500, volumePercent: 80 },
    plays,
    last: null,
    problem,
    rewardSent: false,
  }) as unknown as SoundView;

const widget: PlayerWidget = { id: "w1", type: "sounds", x: 1392, y: 724, width: 480, height: 302, layer: 3, visible: true, props: { fit: "fill" } };

describe("the Sounds widget's page (S-O29)", () => {
  it("says where the widget is, and fills in settings it leaves out", () => {
    expect(whereWords("Gameplay", widget, { width: 1920, height: 1080 })).toBe("In Gameplay, bottom right.");
    expect(soundsSettingsOf(widget)).toEqual({ fit: "fill", frame: true, caption: true });
    expect(soundsSettingsOf({ props: { fit: "stretch" } })).toEqual({ fit: "inside", frame: true, caption: true });
  });

  it("counts the videos and names the layouts with and without the widget, as the mock-up words them", () => {
    const views = [view("bonk", "video", 3), view("yeet", "sound", 9), view("boo", "video", 1)];
    expect(videosLine(views)).toBe("2 of your 3 sounds are videos. A sound's length, volume and the part that plays are set on the sound.");
    expect(videosLine([view("yeet", "sound", 1)])).toMatch(/^None of your sounds is a video\./);
    expect(videosLine([])).toMatch(/^You have no sounds yet\./);
    const layouts = [
      { id: "a", name: "Gameplay", widget: "bottom right", onAir: true },
      { id: "b", name: "Just Chatting", widget: null, onAir: false },
      { id: "c", name: "Breaks", widget: null, onAir: false },
    ];
    expect(layoutsLine(layouts)).toBe("Gameplay has a Sounds widget. Just Chatting and Breaks don't, so there a video's sound plays without its picture.");
    expect(layoutsLine([layouts[0]!])).toBe("Gameplay has a Sounds widget.");
    expect(layoutsLine(layouts.slice(1))).toBe("None of your layouts has a Sounds widget, so a video's sound plays without its picture.");
  });

  it("plays the most played video whose file is there, as a test the overlay page reads", () => {
    const views = [view("bonk", "video", 3), view("yeet", "sound", 9), view("gone", "video", 50, "The file is missing.")];
    const best = mostPlayedVideo(views);
    expect(best?.sound.name).toBe("bonk");
    expect(mostPlayedVideo([view("yeet", "sound", 9)])).toBeNull();
    const event = previewPlay(best!, SOUNDS_STARTING_SETTINGS, 5000);
    expect(event.type).toBe(SOUNDS_FEED_EVENTS.play);
    const payload = soundsPlayPayloadSchema.parse(event.payload);
    expect(payload).toMatchObject({ kind: "video", startMs: 1000, durationMs: 2500, volume: 0.8, name: "#bonk", by: "mossy_owl", test: true });
    expect(payload.alert).toEqual({ user: "mossy_owl", text: "mossy_owl played #bonk", place: "top-left", showMs: 3000 });
  });

  it("draws the Alerts element's sample small alert, unless it is off, and the widget at the mock-up's place", () => {
    const theme = { look: "neon" } as PlayerTheme;
    const state = soundsPreviewState(widget, theme, SOUNDS_STARTING_SETTINGS);
    const [alerts, sounds] = state.layout.widgets;
    expect(alerts?.live?.soundSample).toEqual({ user: "mossy_owl", name: "#bonk", place: "top-left", text: "mossy_owl played #bonk" });
    expect(sounds).toMatchObject({
      type: "sounds",
      x: 941,
      y: 438,
      width: 883,
      height: 556,
      props: { fit: "fill" },
      live: { look: "neon", sample: { name: "#bonk" } },
    });
    const off = soundsPreviewState(widget, theme, withoutSmallAlert(SOUNDS_STARTING_SETTINGS));
    expect(off.layout.widgets[0]?.live?.soundSample).toBeNull();
    // Nor when a video is played: the theme's own HTML is laid over it.
    expect(previewPlay(view("bonk", "video", 3), withoutSmallAlert(SOUNDS_STARTING_SETTINGS), 5000).payload).toMatchObject({ alert: null });
  });
});
