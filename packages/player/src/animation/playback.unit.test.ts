import {
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  parseAnimationDocument,
  TEMPLATE_STAGES,
  type AnimationDocument,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { templateDocument } from "../animation-packs/templates.js";
import { createAudioGraph } from "../audio/audio-graph.js";
import { createFrameLoop } from "../frames/frame-loop.js";
import { FakeAudioContext, fakeFrames, fakeTimers, type FakeGain } from "../testing/fakes.js";
import { createAnimationLibrary } from "./library.js";
import { playAnimation, SCRUB_SNIPPET_MS, type PlayAnimationOptions } from "./player.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, fakeContainer, fakePages, type FakeAnimDocument, type FakeAnimElement } from "./testing.js";

const doc = (id: string) => {
  const found = builtInLibrary().get(id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};

/** A document of the streamer's own: a line, a video for part of it, and a short sound. */
function ownDocument(more: Record<string, unknown> = {}): AnimationDocument {
  const r = parseAnimationDocument({
    ...{ format: ANIMATION_FORMAT, version: ANIMATION_VERSION, kind: "html", id: "blocky-card", name: "Blocky card" },
    ...{ stage: { width: 1920, height: 1080 }, durationMs: 2000, css: "" },
    html: `<p data-line="main">{user} is here</p>
<p class="small" data-hide-blank data-line="second">{message}</p>
<ss-video asset="clip.webm" at="1s" for="0.5s" trim="0.2s"></ss-video>
<ss-sound asset="chime.ogg" at="0.5s" for="1s"></ss-sound>`,
    ...more,
  });
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function setup(played: AnimationDocument = doc("marquee-follow"), extra: Partial<PlayAnimationOptions> = {}) {
  const timers = fakeTimers(0);
  const frameSource = fakeFrames();
  const frames = createFrameLoop(frameSource);
  const pages = fakePages();
  const container = fakeContainer(960, 540);
  const finished: number[] = [];
  const playback = playAnimation(container as unknown as HTMLElement, played, {
    variables: { user: "mossy_owl" },
    timers,
    frames: (onFrame) => frames.demand(onFrame),
    page: { draw: pages.draw },
    onFinish: () => finished.push(timers.now()),
    ...extra,
  });
  const root = playback.element as unknown as FakeAnimElement;
  const made = (tag: string) => (root.ownerDocument as FakeAnimDocument).created.filter((e) => e.tagName === tag) as FakeAnimElement[];
  const canvases = () => root.all().filter((e) => e.tagName === "canvas") as FakeAnimElement[];
  return { timers, frameSource, frames, pages, container, playback, root, finished, canvases, made, page: pages.last() };
}

describe("animation player", () => {
  it("plays a document scaled to its element, its page told where it is, then finishes and leaves nothing running", () => {
    const h = setup();
    expect(h.container.children).toEqual([h.root]);
    expect(h.root.styles.get("transform")).toBe("translate(0px, 0px) scale(0.5)");
    expect(h.page).toMatchObject({ played: "alert", closed: false });
    expect(h.page.plays.at(-1)).toMatchObject({ at: 0, held: false, lengthMs: 6000, state: { texts: { title: "mossy_owl", main: "New follower" } } });
    expect(h.playback.state()).toBe("playing");

    // Nothing needs frames until the light comes on at 0.2 s; then the sparks have a canvas only while they run.
    expect(h.frames.running()).toBe(false);
    h.timers.advance(300);
    expect(h.canvases()).toHaveLength(1);
    expect(h.frames.running()).toBe(true);
    h.frameSource.frame(16);
    expect(h.canvases()[0]?.context.calls).toContain("clearRect");
    h.timers.advance(2200); // 2.5 s: the sparks end
    expect(h.canvases()).toHaveLength(0);
    expect(h.frames.running()).toBe(false);

    h.timers.advance(3499);
    expect(h.finished).toEqual([]);
    h.timers.advance(1);
    expect(h.finished).toEqual([6000]);
    expect(h.playback.state()).toBe("finished");
    expect(h.page.plays.at(-1)).toMatchObject({ at: 6000, held: true });
    expect(h.timers.pending()).toBe(0);
    h.playback.stop();
    h.playback.stop(); // twice is fine
    expect([h.container.children, h.pages.live(), h.finished]).toEqual([[], [], [6000]]);
  });

  it("pauses, seeks and plays on from where it was, and seeking to t always gives the same picture", () => {
    const h = setup(doc("marquee-raid"));
    h.timers.advance(500);
    h.playback.pause();
    expect(h.playback.time()).toBe(500);
    expect(h.page.plays.at(-1)).toMatchObject({ at: 500, held: true });
    expect([h.timers.pending(), h.frames.running()]).toEqual([0, false]);
    h.timers.advance(10_000);
    expect(h.playback.time()).toBe(500); // paused: time stands still

    for (const c of h.canvases()) c.context.calls.length = 0;
    h.playback.seek(1234);
    expect(h.page.plays.at(-1)).toMatchObject({ at: 1234, held: true });
    const drawn = [...(h.canvases()[0]?.context.calls ?? [])];
    expect(drawn.length).toBeGreaterThan(0);

    // A second player put straight at 1234 draws exactly the same picture.
    const other = setup(doc("marquee-raid"), { autoplay: false });
    other.playback.seek(1234);
    expect(other.canvases()[0]?.context.calls).toEqual(drawn);

    h.playback.play();
    h.timers.advance(6000 - 1234);
    expect(h.finished).toEqual([10_500 + 6000 - 1234]);
  });

  it("puts what a viewer wrote on screen as text, and takes away a line whose values are all empty", () => {
    const h = setup(ownDocument(), { variables: { user: "<img src=x onerror=alert(1)>" } });
    // Anybody's HTML is in a closed frame, ShowSteward's own only as it was made here.
    expect([h.page.closed, h.page.played]).toEqual([true, "animation"]);
    expect(h.page.words()).toEqual(["<img src=x onerror=alert(1)> is here"]);
    expect(h.root.all().some((e) => e.tagName === "img")).toBe(false);
    h.playback.setVariables({ message: "hello {user}" });
    expect(h.page.words()).toEqual(["<img src=x onerror=alert(1)> is here", "hello {user}"]);
    // An alert's or a command's own words stand in the same place (S-10); one left empty takes the line away.
    const said = (text: Record<string, string>) => setup(ownDocument(), { variables: { user: "Ada", bits: "250", message: "hi" }, text }).page.words();
    expect(said({ main: "{user} cheered {bits|# bit|# bits}", second: "" })).toEqual(["Ada cheered 250 bits"]);
  });

  it("starts and stops the videos and sounds of its tags by its clock, and lets go of them", () => {
    const h = setup(ownDocument());
    const [video] = h.made("video");
    expect(video!.attributes.get("src")).toBe("/assets/clip.webm");
    expect([video!.paused, video!.styles.get("visibility"), h.made("audio").length]).toEqual([true, "hidden", 0]);
    h.timers.advance(500);
    expect(h.made("audio").map((e) => [e.src, e.paused])).toEqual([["/assets/chime.ogg", false]]);
    h.timers.advance(500);
    expect([video!.paused, video!.styles.get("visibility"), video!.currentTime]).toEqual([false, "inherit", 0.2]);
    h.timers.advance(500);
    expect([video!.paused, h.made("audio")[0]!.paused]).toEqual([true, true]);
    h.playback.stop();
    expect(h.timers.pending()).toBe(0);
  });

  it("plays a short snippet of the sound under the playhead while scrubbing (S-A06)", () => {
    const h = setup(ownDocument(), { autoplay: false, scrubSound: true });
    const audio = () => h.made("audio");
    h.playback.seek(300); // before the sound starts
    expect(audio()).toHaveLength(0);
    h.playback.seek(800);
    expect(audio()[0]).toMatchObject({ src: "/assets/chime.ogg", currentTime: 0.3, paused: false });
    h.timers.advance(SCRUB_SNIPPET_MS);
    expect(audio()[0]?.paused).toBe(true);
    h.playback.seek(900);
    expect(audio()).toHaveLength(1); // one element per sound, reused
    expect(audio()[0]).toMatchObject({ currentTime: 0.4, paused: false });
    h.playback.stop();
    expect([audio()[0]?.paused, h.timers.pending()]).toEqual([true, 0]);
  });
});

describe("animation stage widget", () => {
  const play = (h: ReturnType<typeof animationWidgetHarness>, id: string, animation: string, lane = "alerts") =>
    h.emit(ANIMATION_FEED_EVENTS.play, { id, animation, lane, variables: { user: `viewer ${id}` } });

  it("plays animations for its lane one at a time in arrival order, and is idle between them", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })]);
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => [e.dataset.animation, e.dataset.play]);

    play(h, "a", "marquee-gift");
    play(h, "b", "marquee-follow");
    play(h, "c", "marquee-follow", "effects"); // another lane's
    play(h, "d", "no-such-animation");
    play(h, "a", "marquee-gift"); // the same play again
    expect(playing()).toEqual([["marquee-gift", "a"]]);

    h.timers.advance(5000);
    expect(playing()).toEqual([["marquee-follow", "b"]]);
    h.timers.advance(6000);
    expect(playing()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);
    expect(h.reports).toEqual([]);
  });

  it("stops the play on show early, drops a waiting one, and cleans up when removed", () => {
    const pages = fakePages();
    const h = animationWidgetHarness([animationStage({ library: () => createAnimationLibrary([doc("marquee-cheer")]), drawPage: pages.draw })]);
    h.place("effects", "animation-stage", { lane: "effects" });
    const playing = () =>
      h
        .root("effects")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    play(h, "a", "marquee-cheer", "effects");
    play(h, "b", "marquee-cheer", "effects");
    play(h, "c", "marquee-cheer", "effects");
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "b" });
    h.timers.advance(1000);
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "a" });
    expect(playing()).toEqual(["c"]);
    expect(pages.live()).toHaveLength(1);

    h.timers.advance(500); // sparkles on show: frames running
    expect(h.frames.running()).toBe(true);
    h.host.apply([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false);
    expect(pages.live()).toEqual([]);
  });

  it("holds an animation that stays until hidden at its leaving point and steps aside so the lane plays on; a hide plays it out; a hide drops a waiting one; a set time still wins", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })]);
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    // S-A02's Lower third: 6 s, its leaving point at 5.5 s.
    const third = templateDocument("lower-third", { id: "my-lower-third", name: "My lower third", stage: TEMPLATE_STAGES[0] });
    const held = (id: string, extra: Record<string, unknown> = {}) =>
      h.emit(ANIMATION_FEED_EVENTS.play, { id, animation: third.id, document: third, lane: "alerts", ...extra });
    held("a");
    held("b");
    play(h, "f", "marquee-follow");
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "b" }); // waiting: dropped
    h.timers.advance(5500);
    expect(playing()).toEqual(["a", "f"]); // holding at its marker, aside; the follow plays beside it
    h.timers.advance(60_000);
    expect(playing()).toEqual(["a"]); // long after its own length, still on screen
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "a" });
    h.timers.advance(499);
    expect(playing()).toEqual(["a"]); // playing its way out from the marker
    h.timers.advance(1);
    expect(playing()).toEqual([]);
    held("c", { durationMs: 3000 });
    h.timers.advance(3000); // given a time: timed, not held
    expect(playing()).toEqual([]);
    // Hidden before it reached the marker: it jumps there and leaves. A stop takes one aside off at once.
    held("d");
    h.timers.advance(1000);
    h.emit(ANIMATION_FEED_EVENTS.hide, { id: "d" });
    h.timers.advance(500);
    expect(playing()).toEqual([]);
    held("e");
    h.timers.advance(6000);
    h.emit(ANIMATION_FEED_EVENTS.stop, { id: "e" });
    expect(playing()).toEqual([]);
    expect(h.timers.pending()).toBe(0);
    expect(h.reports).toEqual([]);
  });

  it("plays an alert's sound from the asset store through the page's audio graph, whole, and lets it go when the play ends", () => {
    /** A context that can take a media element, as a browser's AudioContext can. */
    class MediaContext extends FakeAudioContext {
      readonly sources: { element: FakeAnimElement; connections: object[]; disconnected: boolean }[] = [];
      createMediaElementSource(element: FakeAnimElement) {
        const source = {
          element,
          connections: [] as object[],
          disconnected: false,
          connect: (node: object) => source.connections.push(node),
          disconnect: () => void (source.disconnected = true),
        };
        this.sources.push(source);
        return source;
      }
    }
    const context = new MediaContext();
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })], {
      audio: (timers) => createAudioGraph({ createContext: () => context, timers }),
    });
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const sounds = () => h.doc.created.filter((e) => e.tagName === "audio") as FakeAnimElement[];
    const asset = "0123456789abcdef0123456789abcdef.wav";
    // "Set a time" shorter than the animation: the picture jumps to its leaving point; the sound must not.
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "a", animation: "marquee-cheer", lane: "alerts", durationMs: 3000, sound: { asset, volume: 0.4 } });

    expect(sounds()).toHaveLength(1);
    const [element] = sounds();
    expect(element?.src).toBe(`/assets/${asset}`);
    expect(element?.paused).toBe(false);
    // element -> its own gain at the alert's volume -> the alerts bus.
    const source = context.sources[0];
    const gain = source?.connections[0] as FakeGain | undefined;
    expect(gain?.gain.at(context.currentTime)).toBe(0.4);
    expect(gain?.connections).toEqual([h.audio?.input("alerts")]);

    h.timers.advance(2000); // past the jump to the leaving point
    expect(sounds()).toHaveLength(1);
    expect(element?.paused).toBe(false);
    h.timers.advance(1000); // the play has ended
    expect(h.root("alerts").find("ss-anim")).toEqual([]);
    expect(element?.paused).toBe(true);
    expect(element?.attributes.has("src") ?? true).toBe(false);
    expect(source?.disconnected).toBe(true);
    expect(h.reports).toEqual([]);
  });

  it("plays a document sent with the play, puts a test ahead of anything waiting, and keeps quiet sounds silent while alerts are muted", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })], {
      audio: (timers) => createAudioGraph({ createContext: () => new FakeAudioContext(), timers }),
    });
    h.place("alerts", "animation-stage", { lane: "alerts" });
    const playing = () =>
      h
        .root("alerts")
        .find("ss-anim")
        .map((e) => e.dataset.play);
    const sounds = () => h.doc.created.filter((e) => e.tagName === "audio");
    h.audio?.applyState({ master: 1, buses: {}, ducks: [], alertsMuted: true });
    play(h, "a", "marquee-follow");
    play(h, "b", "marquee-cheer");
    h.emit(ANIMATION_FEED_EVENTS.play, { id: "t", animation: "blocky-card", document: ownDocument(), first: true, test: true, lane: "alerts" });
    expect(playing()).toEqual(["a"]);
    h.timers.advance(6000);
    expect(playing()).toEqual(["t"]);
    expect(h.root("alerts").find("ss-anim")[0]?.dataset.test).toBe("true");
    h.timers.advance(1000); // the chime would start at 0.5 s; alerts are muted and it stays silent
    expect(sounds()).toHaveLength(0);
    h.timers.advance(1000);
    expect(playing()).toEqual(["b"]);
  });

  it("shows no name tag when it is switched off", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })]);
    const tags = (nameTag: boolean) => {
      h.place("effects", "animation-stage", { lane: "effects", nameTag });
      h.emit(ANIMATION_FEED_EVENTS.play, { id: "a", animation: "marquee-follow", lane: "effects", tag: { kind: "command", name: "tom", what: "!gg" } });
      const shown = [h.root("effects").find("ss-anim").length, h.root("effects").find("ss-anim-tag").length];
      h.timers.advance(builtInLibrary().get("marquee-follow")!.durationMs);
      return shown;
    };
    expect([tags(true), tags(false)]).toEqual([
      [1, 1],
      [1, 0],
    ]);
  });

  it("muting alerts silences every one of those playing at once", () => {
    const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw })], {
      audio: (timers) => createAudioGraph({ createContext: () => new FakeAudioContext(), timers }),
    });
    h.place("alerts", "animation-stage", { lane: "alerts" });
    for (const [n, id] of ["a", "b"].entries())
      h.emit(ANIMATION_FEED_EVENTS.play, {
        ...{ id, animation: "marquee-follow", lane: "alerts", together: true },
        sound: { asset: `${String(n + 1).repeat(32)}.wav`, volume: 0.5 },
      });
    const quiet = () => (h.doc.created.filter((e) => e.tagName === "audio") as FakeAnimElement[]).map((s) => s.paused);
    expect(quiet()).toEqual([false, false]);
    h.audio?.applyState({ master: 1, buses: {}, ducks: [], alertsMuted: true });
    expect(quiet()).toEqual([true, true]);
  });
});
