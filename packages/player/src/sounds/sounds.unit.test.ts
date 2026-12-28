/**
 * Sounds on the overlay page (O-30, O-31; decision record 66): a sound is heard once, on the Alert sounds bus at
 * its own volume and silent while alert sounds are muted; its small alert shows in the Alerts element's corner;
 * a video shows in the Sounds widget, on the same element, so its sound is never heard twice; and a stop takes
 * all three away together.
 */
import { SOUNDS_FEED_EVENTS, type SoundsPlayPayload } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { animationStage } from "../animation/stage-widget.js";
import { animationWidgetHarness, fakeAnimator, type FakeAnimElement } from "../animation/testing.js";
import { createAudioGraph } from "../audio/audio-graph.js";
import type { PlacedWidget } from "../layout/layout.js";
import { FakeAudioContext, type FakeGain } from "../testing/fakes.js";
import type { FakeElement } from "../testing/fake-dom.js";
import { sounds } from "../widgets/sounds.js";
import { soundAlertPieces } from "./small-alert.js";
import { SOUNDS_GRACE_MS } from "./sounds-player.js";

class MediaContext extends FakeAudioContext {
  readonly sources: { element: FakeAnimElement; connections: object[] }[] = [];
  createMediaElementSource(element: FakeAnimElement) {
    const source = { element, connections: [] as object[], connect: (node: object) => source.connections.push(node), disconnect: () => {} };
    this.sources.push(source);
    return source;
  }
}

const at = (layer: number, visible = true) => ({ x: 0, y: 0, width: visible ? 1920 : 1, height: visible ? 1080 : 1, layer, visible });
/** What a layout page has (layout.ts): its Alerts element, the unseen stage that plays sounds, and maybe a Sounds widget. */
const page = (options: { alerts?: boolean; widget?: Record<string, unknown> | null } = {}): PlacedWidget[] => [
  ...(options.alerts === false ? [] : [{ id: "alert-animations", type: "animation-stage", props: { lane: "alerts", plays: "animations" }, placement: at(10) }]),
  { id: "alerts-sounds", type: "animation-stage", props: { lane: "alerts", plays: "sounds" }, placement: at(0, false) },
  { id: "effects-sounds", type: "animation-stage", props: { lane: "effects", plays: "sounds" }, placement: at(0, false) },
  ...(options.widget === null || options.widget === undefined
    ? []
    : [{ id: "sounds", type: "sounds", props: options.widget, placement: { x: 1392, y: 724, width: 480, height: 302, layer: 3, visible: true } }]),
];

const play = (over: Partial<SoundsPlayPayload> = {}): SoundsPlayPayload => ({
  id: "s1",
  asset: "a1b2c3d4e5f6a7b8",
  kind: "sound",
  startMs: 1500,
  durationMs: 2000,
  volume: 0.7,
  alert: { user: "tin_can_tom", text: "tin_can_tom played #airhorn", place: "top-left", showMs: 3000 },
  name: "#airhorn",
  by: "tin_can_tom",
  test: false,
  ...over,
});

function setup(widgets: PlacedWidget[]) {
  const context = new MediaContext();
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate }), sounds], {
    audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
  });
  h.host.apply(widgets);
  const audio = h.audio!;
  /** The media elements made, newest last. */
  const media = () => h.doc.created.filter((e) => e.tagName === "audio" || e.tagName === "video") as FakeAnimElement[];
  /** A media element's own gain level and the bus it feeds. */
  const route = (element: FakeAnimElement) => {
    const gain = context.sources.find((s) => s.element === element)?.connections[0] as FakeGain | undefined;
    return { level: gain?.gain.at(context.currentTime), bus: gain?.connections[0] === audio.input("alerts") ? "alerts" : "?" };
  };
  const smallAlert = (): FakeElement | undefined => h.root("alert-animations").one("ss-sound-alert");
  /** What is said of one, to be drawn: the small alert on show, unless it is another. */
  const said = (element: FakeElement | undefined = smallAlert()) => h.drawn.of(element)?.now;
  const widget = () => h.drawn.of(h.root("sounds"));
  return { h, audio, context, media, route, smallAlert, said, widget };
}

describe("a sound from Sounds on the overlay page", () => {
  it("plays once, from its part, on the Alert sounds bus at its own volume, with its small alert in the Alerts element's corner", () => {
    const { h, media, route, smallAlert, said } = setup(page());
    h.emit(SOUNDS_FEED_EVENTS.play, play());
    expect(media()).toHaveLength(1);
    const [sound] = media();
    expect([sound!.tagName, sound!.src, sound!.currentTime, sound!.paused]).toEqual(["audio", "/assets/a1b2c3d4e5f6a7b8", 1.5, false]);
    expect(route(sound!)).toEqual({ level: 0.7, bus: "alerts" });
    expect(smallAlert()?.parent?.dataset.place).toBe("top-left");
    expect(said()?.texts).toEqual({ name: "tin_can_tom", sound: "#airhorn", line: "tin_can_tom played #airhorn" });
    // Only the Alerts element shows it: the unseen stage has none.
    expect(h.root("alerts-sounds").one("ss-sound-alert")).toBeUndefined();
    expect(h.host.busy()).toBe(true);

    // Timed from when it starts playing: the file took half a second to start.
    h.timers.advance(500);
    sound!.dispatch("playing");
    h.timers.advance(1999);
    expect(sound!.paused).toBe(false);
    h.timers.advance(1);
    expect(sound!.paused).toBe(true);
    // The small alert stays its own 3 seconds, from when it showed.
    expect(smallAlert()).toBeDefined();
    h.timers.advance(500);
    expect(smallAlert()).toBeUndefined();
    expect(h.host.busy()).toBe(false);
    // Nothing of its own is left waiting: only the audio graph's rest after the last sound (idleSuspendMs).
    expect(h.timers.pending()).toBe(1);
    h.timers.advance(3000);
    expect(h.timers.pending()).toBe(0);
    expect(h.reports).toEqual([]);
  });

  it("is silent while alert sounds are muted, and follows a mute or unmute mid-sound at once", () => {
    const { h, audio, media, route } = setup(page());
    audio.applyState({ master: 1, buses: { alerts: 0.5 }, ducks: [], alertsMuted: true });
    h.emit(SOUNDS_FEED_EVENTS.play, play());
    const [sound] = media();
    expect(route(sound!).level).toBe(0);
    audio.applyState({ master: 1, buses: { alerts: 0.5 }, ducks: [], alertsMuted: false });
    expect(route(sound!).level).toBe(0.7);
    audio.applyState({ master: 1, buses: { alerts: 0.5 }, ducks: [], alertsMuted: true });
    expect(route(sound!).level).toBe(0);
  });

  it("shows a video in the Sounds widget on the element that plays its sound, with its name under it, and a stop ends all three together", () => {
    const { h, media, route, smallAlert, widget } = setup(page({ widget: {} }));
    h.emit(
      SOUNDS_FEED_EVENTS.play,
      play({
        id: "v1",
        kind: "video",
        name: "#bonk",
        by: "mossy_owl",
        alert: { user: "mossy_owl", text: "mossy_owl played #bonk", place: "bottom-right", showMs: 3000 },
      }),
    );
    // One element: the video. No audio element besides it, so the sound is heard once.
    expect(media().map((m) => m.tagName)).toEqual(["video"]);
    const [video] = media();
    expect(route(video!)).toEqual({ level: 0.7, bus: "alerts" });
    expect(widget()?.slots.get("video")).toBe(video);
    expect(widget()?.now).toMatchObject({ texts: { name: "#bonk", by: "mossy_owl", still: "" }, classes: ["framed"], vars: { "--length": 2 } });
    expect(smallAlert()?.parent?.dataset.place).toBe("bottom-right");
    video!.dispatch("playing");
    expect(widget()?.now).toMatchObject({ classes: ["framed", "playing"], start: { vars: { "--at": 0 } } });

    h.emit(SOUNDS_FEED_EVENTS.stop, { id: "someone-else" });
    expect(video!.paused).toBe(false);
    h.emit(SOUNDS_FEED_EVENTS.stop, { id: "v1" });
    expect(video!.paused).toBe(true);
    expect([widget()?.now, widget()?.slots.size]).toEqual([null, 0]);
    expect(smallAlert()).toBeUndefined();
    expect(h.host.busy()).toBe(false);
    // Nothing of its own is left waiting: only the audio graph's rest after the last sound (idleSuspendMs).
    expect(h.timers.pending()).toBe(1);
    h.timers.advance(3000);
    expect(h.timers.pending()).toBe(0);
  });

  it("plays a video's sound only, with nothing on screen but its small alert, when the layout has no Sounds widget", () => {
    const { h, media, smallAlert } = setup(page());
    h.emit(SOUNDS_FEED_EVENTS.play, play({ kind: "video" }));
    expect(media().map((m) => m.tagName)).toEqual(["audio"]);
    expect(smallAlert()).toBeDefined();
  });

  it("still plays in a layout with no Alerts element, with no small alert, and a sound with no video leaves the widget empty", () => {
    const { h, media, widget } = setup(page({ alerts: false, widget: {} }));
    h.emit(SOUNDS_FEED_EVENTS.play, play());
    expect(media().map((m) => m.tagName)).toEqual(["audio"]);
    expect(h.doc.created.some((e) => e.classList.contains("ss-sound-alert"))).toBe(false);
    expect(widget()?.now).toBeNull();
    expect(h.reports).toEqual([]);
  });

  it("carries on from where it was after a scene change (decision 61), its small alert for what is left of its time", () => {
    const { h, media, smallAlert, widget } = setup(page({ widget: {} }));
    h.emit(SOUNDS_FEED_EVENTS.play, play({ kind: "video", startAtMs: 1200 }));
    const [video] = media();
    expect(video!.currentTime).toBeCloseTo(2.7);
    expect(widget()?.now?.vars["--share"]).toBe(0.6);
    video!.dispatch("playing");
    expect(widget()?.now?.start?.vars["--at"]).toBeCloseTo(1.2);
    h.timers.advance(800);
    expect(video!.paused).toBe(true);
    expect(smallAlert()).toBeDefined();
    h.timers.advance(1000);
    expect(smallAlert()).toBeUndefined();

    // Carried on past its small alert's time: the alert is not shown again.
    h.emit(SOUNDS_FEED_EVENTS.play, play({ id: "s2", durationMs: 8000, startAtMs: 3500 }));
    expect(smallAlert()).toBeUndefined();
    expect(media().at(-1)!.paused).toBe(false);
  });

  it("ends at its time when the file never plays, ends one still going when the next comes, and ignores a repeat of the same play", () => {
    const { h, media, said } = setup(page());
    h.emit(SOUNDS_FEED_EVENTS.play, play());
    h.emit(SOUNDS_FEED_EVENTS.play, play());
    expect(media()).toHaveLength(1);
    h.emit(SOUNDS_FEED_EVENTS.play, play({ id: "s2", name: "#bonk", alert: { user: "Rookwood", text: "Rookwood played #bonk", place: "top", showMs: 3000 } }));
    expect(media().map((m) => m.paused)).toEqual([true, false]);
    expect(said()?.texts.line).toBe("Rookwood played #bonk");
    expect(h.doc.created.filter((e) => e.classList.contains("ss-sound-alert") && e.parent)).toHaveLength(1);
    h.timers.advance(2000 + SOUNDS_GRACE_MS);
    expect(media()[1]!.paused).toBe(true);
    // Nothing of its own is left waiting: only the audio graph's rest after the last sound (idleSuspendMs).
    expect(h.timers.pending()).toBe(1);
    h.timers.advance(3000);
    expect(h.timers.pending()).toBe(0);
  });

  it("follows the Sounds widget's settings at once, also while a video shows, and refuses ones it can't use", () => {
    const { h, media, widget } = setup(page({ widget: {} }));
    h.emit(SOUNDS_FEED_EVENTS.play, play({ kind: "video" }));
    h.host.apply(page({ widget: { fit: "fill", frame: false, caption: false, look: "neon" } }));
    expect([widget()?.now?.classes, widget()?.theme?.look, widget()?.slots.get("video")]).toEqual([["fill", "no-caption"], "neon", media()[0]]);
    h.host.apply(page({ widget: { fit: "stretch" } }));
    expect(h.reports.at(-1)).toMatch(/fit must be "inside" or "fill"/);
  });

  it("draws the previews' made-up video and small alert while nothing real plays (S-O29)", () => {
    const widgets = page({ widget: { sample: { name: "#bonk", by: "mossy_owl" } } });
    const sample = { user: "mossy_owl", text: "mossy_owl played #bonk", name: "#bonk", place: "top-left" };
    widgets[0] = { ...widgets[0]!, props: { ...widgets[0]!.props, soundSample: sample } };
    const { h, smallAlert, said, widget } = setup(widgets);
    expect(widget()?.now?.texts).toEqual({ name: "#bonk", by: "mossy_owl", still: "BONK!" });
    expect([smallAlert()?.dataset.sample, said()?.texts.line]).toEqual(["true", "mossy_owl played #bonk"]);
    h.emit(SOUNDS_FEED_EVENTS.play, play({ kind: "video" }));
    expect(widget()?.now?.texts.still).toBe("");
    // The real one takes the made-up one's place, never beside it.
    expect(
      h
        .root("alert-animations")
        .find("ss-sound-alert")
        .map((e) => said(e)?.texts.line),
    ).toEqual(["tin_can_tom played #airhorn"]);
    h.emit(SOUNDS_FEED_EVENTS.stop, { id: "s1" });
    expect(widget()?.now?.texts.still).toBe("BONK!");
    expect(smallAlert()?.dataset.sample).toBe("true");
  });
});

describe("the small alert's words", () => {
  it("marks the viewer's name and the sound's name wherever the streamer's own words put them", () => {
    expect(soundAlertPieces("ThatOneSuperLongNameHere1 played #record-scratch", "ThatOneSuperLongNameHere1", "#record-scratch")).toEqual([
      { kind: "user", text: "ThatOneSuperLongNameHere1" },
      { kind: "text", text: " played " },
      { kind: "sound", text: "#record-scratch" },
    ]);
    expect(soundAlertPieces("#bonk! Thanks mossy_owl", "mossy_owl", "#bonk")).toEqual([
      { kind: "sound", text: "#bonk" },
      { kind: "text", text: "! Thanks " },
      { kind: "user", text: "mossy_owl" },
    ]);
    // A sound's name inside the viewer's: the one after it is the sound.
    expect(soundAlertPieces("dee#tom played #tom", "dee#tom", "#tom").map((p) => p.kind)).toEqual(["user", "text", "sound"]);
    expect(soundAlertPieces("Here we go", "mossy_owl", "#bonk")).toEqual([{ kind: "text", text: "Here we go" }]);
    expect(soundAlertPieces("", "mossy_owl", "#bonk").map((p) => p.text)).toEqual(["mossy_owl", " played ", "#bonk"]);
  });
});
