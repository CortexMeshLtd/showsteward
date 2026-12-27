/**
 * D-20 on the overlay page: muting alert sounds silences only sounds set to "Stay silent too", at
 * once, even mid-play; each sound plays through its "Counts as" category's volume; music still dips
 * for the sounds that play.
 */
import {
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  parseAnimationDocument,
  READ_ALOUD_FEED_EVENTS,
  REPLAY_FEED_EVENTS,
  SOUND_FEED_EVENTS,
  type AnimationDocument,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { createAudioGraph } from "../audio/audio-graph.js";
import { FakeAudioContext, type FakeGain } from "../testing/fakes.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, fakeAnimator, type FakeAnimElement } from "./testing.js";

/** A chime that keeps quiet while muted (Alert sounds) and a siren that plays anyway (Effect sounds). */
function twoSounds(): AnimationDocument {
  const r = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "two-sounds",
    name: "Two sounds",
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    layers: [
      { type: "sound", id: "chime", name: "Chime", asset: "chime.ogg", start: 0, end: 4000, volume: 0.8, duck: "off", whenMuted: "silent", bus: "alerts" },
      { type: "sound", id: "siren", name: "Siren", asset: "siren.ogg", start: 0, end: 4000, volume: 0.5, duck: "half", whenMuted: "play", bus: "effects" },
    ],
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

class MediaContext extends FakeAudioContext {
  readonly sources: { element: FakeAnimElement; connections: object[] }[] = [];
  createMediaElementSource(element: FakeAnimElement) {
    const source = { element, connections: [] as object[], connect: (node: object) => source.connections.push(node), disconnect: () => {} };
    this.sources.push(source);
    return source;
  }
}

describe("alert sounds muted and their volumes on the overlay page", () => {
  it("keeps quiet sounds silent while muted, plays the rest through their category's volume, and follows mute changes mid-play", () => {
    const context = new MediaContext();
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
    });
    const audio = h.audio!;
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const live = () => h.doc.created.filter((e) => e.tagName === "audio" && !(e as FakeAnimElement).paused).map((e) => (e as FakeAnimElement).src);
    /** The bus a sound's own gain feeds, and that gain's level. */
    const route = (src: string) => {
      const source = context.sources.find((s) => s.element.src === src);
      const gain = source?.connections[0] as FakeGain | undefined;
      const bus = gain?.connections[0];
      return { level: gain?.gain.at(context.currentTime), bus: bus === audio.input("alerts") ? "alerts" : bus === audio.input("effects") ? "effects" : "?" };
    };
    const busLevel = (bus: string) => (audio.input(bus) as FakeGain).gain.at(context.currentTime);

    audio.applyState({ master: 1, buses: { alerts: 0.4, effects: 0.25, music: 1 }, ducks: [], alertsMuted: true });
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "p", animation: "two-sounds", document: twoSounds(), lane: "alerts" });

    // Muted: only "Play anyway" sounds, at their own volume, into the Effect sounds bus at 25%.
    expect(live()).toEqual(["/assets/siren.ogg"]);
    expect(route("/assets/siren.ogg")).toEqual({ level: 0.5, bus: "effects" });
    expect([busLevel("alerts"), busLevel("effects"), busLevel("music")]).toEqual([0.4, 0.25, 1]);
    // The music still dips for the sound that plays.
    expect(audio.duckGain("music", h.timers.now() + 1000)).toBeLessThan(1);

    h.timers.advance(1000);
    audio.applyState({ master: 1, buses: { alerts: 0.4, effects: 0.25, music: 1 }, ducks: [], alertsMuted: false });
    // Unmuted mid-play: the chime comes in where it would be, through Alert sounds.
    expect(live()).toEqual(["/assets/siren.ogg", "/assets/chime.ogg"]);
    expect(route("/assets/chime.ogg")).toEqual({ level: 0.8, bus: "alerts" });

    h.timers.advance(500);
    audio.applyState({ master: 1, buses: { alerts: 0.4, effects: 0.25, music: 1 }, ducks: [], alertsMuted: true });
    // Muted again: the chime stops at once, the siren carries on.
    expect(live()).toEqual(["/assets/siren.ogg"]);
    expect(h.reports).toEqual([]);
  });

  it("plays a video's own sound on the Alert sounds volume too, silent while alerts are muted, with the picture playing on", () => {
    const context = new MediaContext();
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
    });
    const audio = h.audio!;
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const state = (alertsMuted: boolean) => audio.applyState({ master: 1, buses: { alerts: 0.4, effects: 1, music: 1 }, ducks: [], alertsMuted });
    state(false);
    const parsed = parseAnimationDocument({
      ...twoSounds(),
      id: "clip",
      layers: [{ type: "video", id: "clip", name: "Clip", asset: "clip.webm", x: 0, y: 0, width: 640, height: 360, volume: 0.5 }],
    });
    if (!parsed.ok) throw new Error(parsed.error);
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "v", animation: "clip", document: parsed.value, lane: "alerts" });
    const video = h.doc.created.find((e) => e.tagName === "video") as FakeAnimElement;
    expect([video.muted, video.paused]).toEqual([false, false]);
    expect(context.sources.map((s) => s.element)).toEqual([video]);
    const gain = context.sources[0]!.connections[0] as FakeGain;
    expect(gain.gain.at(context.currentTime)).toBe(0.5);
    expect(gain.connections).toEqual([audio.input("alerts")]);
    h.timers.advance(1000);
    state(true);
    expect([video.muted, video.paused]).toEqual([true, false]);
    state(false);
    expect(video.muted).toBe(false);
    h.timers.advance(3000);
    expect(video.paused).toBe(true);
    // Nothing keeps the audio awake once it has gone.
    h.timers.advance(10_000);
    expect(context.state).toBe("suspended");
  });

  it("plays a replay's sound and a reading on their buses, so the sliders reach them while they play", () => {
    const context = new MediaContext();
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
    });
    const audio = h.audio!;
    const placement = { x: 0, y: 0, width: 1920, height: 1080, layer: 0, visible: true };
    h.host.apply(["alerts", "effects"].map((lane) => ({ id: lane, type: "animation-stage", props: { lane }, placement })));
    h.emit(REPLAY_FEED_EVENTS.play, { id: "p", asset: "replay-5b0e9c1e-8f8a-4a43-9d7e-0d6f2b7c1a11", durationMs: 5000, sound: true });
    h.emit(READ_ALOUD_FEED_EVENTS.play, { id: "r", asset: "tts-5b0e9c1e-8f8a-4a43-9d7e-0d6f2b7c1a11", durationMs: 5000, volume: 0.6, test: false });
    const routes = context.sources.map((s) => {
      const gain = s.connections[0] as FakeGain;
      return { tag: s.element.tagName, own: s.element.volume, level: gain.gain.at(context.currentTime), to: gain.connections[0] };
    });
    expect(routes).toEqual([
      { tag: "video", own: 1, level: 1, to: audio.input("effects") },
      { tag: "audio", own: 1, level: 0.6, to: audio.input("voice") },
    ]);
  });

  it("plays a sound on its own on the stage of its bus, silent while muted, until it ends or is stopped", () => {
    const context = new MediaContext();
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })], {
      audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
    });
    const audio = h.audio!;
    h.place("effects", "animation-stage", { lane: "effects" });
    const live = () => h.doc.created.filter((e) => e.tagName === "audio" && !(e as FakeAnimElement).paused).map((e) => (e as FakeAnimElement).src);
    const state = (alertsMuted: boolean) => audio.applyState({ master: 1, buses: { alerts: 1, effects: 0.5, music: 1 }, ducks: [], alertsMuted });

    state(false);
    // Each layout has a stage per lane; a sound on the Alert sounds bus is the alerts stage's to play.
    h.emit(SOUND_FEED_EVENTS.play, { id: "s0", asset: "chime.ogg", volume: 1, bus: "alerts", durationMs: 5000 });
    expect(live()).toEqual([]);
    h.emit(SOUND_FEED_EVENTS.play, { id: "s1", asset: "airhorn.ogg", volume: 0.6, durationMs: 2000 });
    // The effects stage plays it through the Effect sounds bus, with nothing drawn.
    expect(live()).toEqual(["/assets/airhorn.ogg"]);
    const source = context.sources.find((s) => s.element.src === "/assets/airhorn.ogg");
    expect((source?.connections[0] as FakeGain).connections[0]).toBe(audio.input("effects"));
    state(true);
    expect(live()).toEqual([]);
    state(false);
    expect(live()).toEqual(["/assets/airhorn.ogg"]);
    h.timers.advance(2100);
    expect(live()).toEqual([]);

    h.emit(SOUND_FEED_EVENTS.play, { id: "s2", asset: "horn.ogg", volume: 1, durationMs: 5000 });
    expect(live()).toEqual(["/assets/horn.ogg"]);
    h.emit(SOUND_FEED_EVENTS.stop, { id: "s2" });
    expect(live()).toEqual([]);
    expect(h.reports).toEqual([]);
  });
});
