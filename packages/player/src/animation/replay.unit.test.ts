import { REPLAY_FEED_EVENTS, REPLAY_WIPE_MS } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { REPLAY_UNPLAYABLE, replayClock } from "./replay.js";
import { animationStage } from "./stage-widget.js";
import { animationWidgetHarness, fakeAnimator, FakeAnimElement } from "./testing.js";

const asset = "replay-5b0e9c1e-8f8a-4a43-9d7e-0d6f2b7c1a11";

function setup() {
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, animate: fakeAnimator().animate })]);
  const at = (layer: number) => ({ x: 0, y: 0, width: 1920, height: 1080, layer, visible: true });
  const layout = (alerts = 10) =>
    h.host.apply([
      { id: "alerts", type: "animation-stage", props: { lane: "alerts" }, placement: at(alerts) },
      { id: "effects", type: "animation-stage", props: { lane: "effects", look: "neon" }, placement: at(11) },
    ]);
  layout();
  const replay = () => h.root("effects").one("ss-replay") as FakeAnimElement | undefined;
  const said = () => h.drawn.of(replay());
  const video = () => said()!.slots.get("video") as FakeAnimElement;
  return { h, layout, replay, said, video };
}

describe("instant replay on the effects stage (O-14)", () => {
  it("wipes in, plays the served clip muted with the Replay tag, lifts alerts in front, then wipes out and puts them back", () => {
    const { h, layout, replay, said, video: clip } = setup();
    h.emit(REPLAY_FEED_EVENTS.play, { id: "p1", asset, durationMs: 20_000 });
    expect(h.root("alerts").find("ss-replay")).toEqual([]);
    const shown = replay()!;
    expect([said()?.now?.classes, said()?.theme?.look]).toEqual([["coming-in"], "neon"]);
    const video = clip();
    expect([video.src, video.muted, video.paused]).toEqual([`/assets/${asset}`, true, false]);
    expect(said()?.now?.texts).toEqual({ at: "0:00", length: "0:20" });
    // An alert during the replay plays in front of it.
    expect(h.root("alerts").style.getPropertyValue("z-index")).toBe("12");
    layout(9); // any change to the overlay places every widget again
    expect(h.root("alerts").style.getPropertyValue("z-index")).toBe("12");

    h.timers.advance(REPLAY_WIPE_MS);
    expect(shown.dataset.state).toBe("on-show");
    video.currentTime = 12.4;
    video.dispatch("timeupdate");
    expect([said()?.now?.texts.at, said()?.now?.vars["--share"]]).toEqual(["0:12", 0.62]);

    // The clip ends: it wipes off to the right, then goes.
    video.dispatch("ended");
    expect(said()?.now?.classes).toEqual(["going-out"]);
    h.timers.advance(REPLAY_WIPE_MS);
    expect(replay()).toBeUndefined();
    expect(h.root("alerts").style.getPropertyValue("z-index")).toBe("9");
    expect(h.timers.pending()).toBe(0);
  });

  it("leaves at its time if the clip never ends, goes at once on stop, plays sound only when asked, and ignores the alerts stage", () => {
    const { h, replay, video } = setup();
    h.emit(REPLAY_FEED_EVENTS.play, { id: "p1", asset, durationMs: 5_000 });
    h.timers.advance(REPLAY_WIPE_MS + 5_000);
    expect(replay()?.dataset.state).toBe("going-out");
    h.timers.advance(REPLAY_WIPE_MS);
    expect(replay()).toBeUndefined();

    h.emit(REPLAY_FEED_EVENTS.play, { id: "p2", asset, durationMs: 30_000, sound: true });
    expect(video().muted).toBe(false);
    h.emit(REPLAY_FEED_EVENTS.stop, { id: "someone-else" });
    expect(replay()?.dataset.state).toBe("coming-in");
    h.emit(REPLAY_FEED_EVENTS.stop, { id: "p2" });
    expect(replay()?.dataset.state).toBe("going-out");
    h.timers.advance(REPLAY_WIPE_MS);
    expect(replay()).toBeUndefined();

    // Not an asset id the Core makes: nothing is shown.
    h.emit(REPLAY_FEED_EVENTS.play, { id: "p3", asset: "../../secret.mp4", durationMs: 5_000 });
    expect(replay()).toBeUndefined();
    expect(h.reports).toEqual([]);
  });

  it("goes at once, and says so, when the clip cannot be played; a play cut short is not that", async () => {
    const { h, replay, video } = setup();
    h.emit(REPLAY_FEED_EVENTS.play, { id: "p1", asset, durationMs: 20_000 });
    video().dispatch("error");
    expect(replay()).toBeUndefined();
    expect(h.reports).toEqual([REPLAY_UNPLAYABLE]);
    expect(h.timers.pending()).toBe(0);

    const refusing = (name: string) => {
      vi.spyOn(FakeAnimElement.prototype, "play").mockRejectedValueOnce(Object.assign(new Error("no"), { name }));
      h.emit(REPLAY_FEED_EVENTS.play, { id: name, asset, durationMs: 20_000 });
      return new Promise((resolve) => setTimeout(resolve));
    };
    await refusing("AbortError");
    expect(replay()?.dataset.play).toBe("AbortError");
    await refusing("NotSupportedError");
    expect(replay()).toBeUndefined();
    expect(h.reports).toHaveLength(2);
  });

  it("reads time as the tag does", () => {
    expect([replayClock(0), replayClock(12.9), replayClock(75), replayClock(Number.NaN)]).toEqual(["0:00", "0:12", "1:15", "0:00"]);
  });
});
