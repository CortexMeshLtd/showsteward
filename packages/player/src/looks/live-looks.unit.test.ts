/**
 * HTML of the streamer's own for what moves by itself or has a live thing of the page's in it (decision 96): the wheel, the
 * emote wall, a sound's video, a name tag and a replay, from the real widgets. The frame is a stand-in that keeps what it is
 * told; the frames themselves are tried in a real browser (packages/core/src/widget-looks).
 */
import {
  ANIMATION_FEED_EVENTS,
  REPLAY_FEED_EVENTS,
  REPLAY_WIPE_MS,
  SOUNDS_FEED_EVENTS,
  WHEEL_TIMES,
  type LookState,
  type WheelOnStream,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLibrary } from "../animation-packs/index.js";
import { animationStage } from "../animation/stage-widget.js";
import { animationWidgetHarness, fakePages, type FakeAnimElement } from "../animation/testing.js";
import type { PlacedWidget } from "../layout/layout.js";
import { emoteWall } from "../widgets/emote-wall.js";
import { sounds } from "../widgets/sounds.js";
import { wheel } from "../widgets/wheel.js";
import { createLooks, type LookFrames, type OpenLookHandlers } from "./looks.js";

const LOOK = { look: "mine", hash: "a".repeat(64), at: 1, turn: 0 };
const AT = { x: 0, y: 0, width: 1920, height: 1080, layer: 1, visible: true };

interface FakeLook extends OpenLookHandlers {
  readonly url: string;
  readonly type: string | undefined;
  readonly sent: LookState[];
  /** Of every frame that only moved something. */
  readonly vars: LookState["vars"][];
  readonly places: Map<string, FakeAnimElement>;
  on: boolean;
}

/** `has`: the values its HTML has a place for. */
function setup({ has = true }: { has?: boolean } = {}) {
  const opened: FakeLook[] = [];
  const h = animationWidgetHarness([animationStage({ library: builtInLibrary, drawPage: fakePages().draw }), sounds, wheel, emoteWall], {
    looks: (timers) => {
      const frames: LookFrames = {
        open(_container, url, first, handlers, type) {
          const own: FakeLook = { ...handlers, url, type, sent: [first()], vars: [], places: new Map(), on: false };
          opened.push(own);
          return {
            send: (state) => void own.sent.push(state),
            vars: (vars) => void own.vars.push(vars),
            place(name, element) {
              if (!element) own.places.delete(name);
              else if (has) own.places.set(name, element as unknown as FakeAnimElement);
              return has;
            },
            show: (on) => (own.on = on),
            count: (_ms, done) => done(null),
            ...{
              measure: () => undefined,
              play: () => undefined,
              seek: () => undefined,
              leave: () => undefined,
              rest: () => undefined,
              tryAs: () => undefined,
            },
            close: () => (own.on = false),
          };
        },
        style: () => ({}),
        countPage: () => undefined,
        visible: () => true,
      };
      return createLooks({ timers, frames, changed: () => undefined, hidden: () => false, watch: false });
    },
  });
  const widget = (type: string, props: Record<string, unknown> = {}, own = true): PlacedWidget => ({
    ...{ id: type, type, props, placement: AT },
    ...(own ? { lookFrame: LOOK } : {}),
  });
  return { ...h, opened, widget, last: () => opened.at(-1)!, says: () => opened.at(-1)!.sent.at(-1)! };
}

describe("a wheel in the streamer's own HTML", () => {
  const spin: WheelOnStream = {
    ...{ id: "s1", wheel: "Forfeits", landed: 1, spot: 0.25, turns: 5, by: "tin_can_tom", startedAt: 0, test: false },
    choices: [
      { label: "Hardcore for an hour", shares: 2 },
      { label: "No armour", shares: 1 },
    ],
  };

  it("is told only how far it has turned on each frame, never what it will land on, and lands when the clock says", () => {
    const h = setup();
    h.host.apply([h.widget("wheel", { spin })]);
    h.last().ready();
    expect(h.says().lists.slice?.map((s) => s.texts.choice)).toEqual(["Hardcore for an hour", "No armour"]);
    h.timers.advance(WHEEL_TIMES.inMs);
    const told = h.last().sent.length;
    for (let frame = 1; frame <= 10; frame++) {
      h.timers.advance(WHEEL_TIMES.spinMs / 20);
      h.frameSource.frame(frame);
    }
    expect(h.last().sent.length).toBe(told);
    expect(h.last().vars).toHaveLength(10);
    const turns = h.last().vars.map((v) => Number(v["--turn"]));
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
    expect(h.last().sent.every((s) => s.texts.result === "" && !s.lists.slice?.some((x) => x.classes.includes("won")))).toBe(true);

    h.timers.advance(WHEEL_TIMES.spinMs / 2);
    expect(h.says()).toMatchObject({ texts: { result: "No armour" }, classes: ["coming", "landed", "few"] });
    expect(h.says().lists.slice?.map((s) => s.classes.includes("won"))).toEqual([false, true]);
  });
});

describe("an emote wall in the streamer's own HTML", () => {
  it("is given each emote once, and each going away, but nothing while they float", () => {
    const h = setup();
    h.host.apply([h.widget("emote-wall", { combo: false })]);
    const line = (id: string) => ({ id, userId: id, name: id, badges: [], action: false, fragments: [{ emote: "25", text: "Kappa" }] });
    h.emit("overlay.chat.message", line("1"));
    h.last().ready();
    const told = h.last().sent.length;
    h.timers.advance(2_000);
    expect(h.last().sent.length).toBe(told);
    h.emit("overlay.chat.message", line("2"));
    expect(h.says().lists.emote?.map((e) => e.vars["--passed"])).toEqual([2, 0]);
    h.timers.advance(6_000);
    expect(h.says().lists.emote ?? []).toEqual([]);
  });
});

describe("the live things in the streamer's own HTML", () => {
  const video = {
    ...{ id: "v1", asset: "a1b2c3d4e5f6a7b8", kind: "video", startMs: 0, durationMs: 4_000, volume: 0.7, name: "#bonk", by: "tom", test: false },
    alert: null,
  };
  const stage = (props: Record<string, unknown> = {}): PlacedWidget => ({
    id: "stage",
    type: "animation-stage",
    props: { lane: "alerts", plays: "sounds" },
    placement: AT,
    ...props,
  });

  it("puts a sound's one video where the HTML says, and back in the theme's when that HTML goes", () => {
    const h = setup();
    h.host.apply([stage(), h.widget("sounds")]);
    h.last().ready();
    h.emit(SOUNDS_FEED_EVENTS.play, video);
    const made = h.doc.created.filter((e) => e.tagName === "video");
    expect(made).toHaveLength(1);
    const themed = () => h.drawn.of(h.root("sounds"))!.places.get("video");
    expect([h.last().type, h.last().places.get("video"), themed()]).toEqual(["sounds", made[0], undefined]);
    expect(made[0]!.classList.contains("ss-video")).toBe(true);
    expect(h.says().texts).toMatchObject({ name: "#bonk", by: "tom" });
    // Its HTML is taken away while the video plays: it plays on in the theme's.
    h.host.apply([stage(), h.widget("sounds", {}, false)]);
    expect([themed(), (made[0] as FakeAnimElement).paused]).toEqual([made[0], false]);
    h.emit(SOUNDS_FEED_EVENTS.stop, { id: "v1" });
    expect(themed()).toBeUndefined();
  });

  it("keeps the video in the theme's where the streamer's HTML has no place for it, out of sight under that", () => {
    const h = setup({ has: false });
    h.host.apply([stage(), h.widget("sounds")]);
    h.last().ready();
    h.emit(SOUNDS_FEED_EVENTS.play, video);
    expect(h.drawn.of(h.root("sounds"))!.places.get("video")?.tagName).toBe("video");
    expect(h.last().on).toBe(true);
  });

  it("opens a name tag's before the first one, and uses it again for the next", () => {
    const h = setup();
    const effects = stage({ props: { lane: "effects", tagLook: LOOK } });
    h.host.apply([effects]);
    expect(h.opened.map((o) => o.type)).toEqual(["name-tag"]);
    h.last().ready();
    const tag = (id: string, name: string) =>
      h.emit(ANIMATION_FEED_EVENTS.play, { id, animation: "marquee-follow", lane: "effects", tag: { kind: "command", name, what: "!hype" } });
    tag("a", "tom");
    expect(h.says()).toMatchObject({ texts: { name: "tom", verb: "used", what: "!hype" }, classes: ["command"] });
    expect(h.last().on).toBe(true);
    h.timers.advance(builtInLibrary().get("marquee-follow")!.durationMs);
    expect(h.last().on).toBe(false);
    tag("b", "Rookwood");
    expect([h.opened.length, h.says().texts.name, h.last().on]).toEqual([1, "Rookwood", true]);
    h.host.apply([stage({ props: { lane: "effects", tagLook: LOOK, nameTag: false } })]);
    expect(h.last().on).toBe(false);
  });

  it("plays a replay in the streamer's HTML with the same moments, and leaves the alerts nothing of it", () => {
    const h = setup();
    h.host.apply([stage({ props: { lane: "effects", replayLook: LOOK } })]);
    expect(h.opened.map((o) => o.type)).toEqual(["replay"]);
    h.last().ready();
    h.emit(REPLAY_FEED_EVENTS.play, { id: "p1", asset: "replay-5b0e9c1e-8f8a-4a43-9d7e-0d6f2b7c1a11", durationMs: 20_000 });
    const clip = h.last().places.get("video");
    expect([clip?.tagName, clip?.muted, h.says().classes]).toEqual(["video", true, ["coming-in"]]);
    h.timers.advance(REPLAY_WIPE_MS);
    expect(h.says().classes).toEqual(["on-show"]);
    h.emit(REPLAY_FEED_EVENTS.stop, { id: "p1" });
    expect(h.says().classes).toEqual(["going-out"]);
    h.timers.advance(REPLAY_WIPE_MS);
    expect([h.last().on, h.last().places.size]).toEqual([false, 0]);
  });
});
