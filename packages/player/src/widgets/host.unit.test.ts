import { describe, expect, it } from "vitest";
import { createEventBus } from "../events/event-bus.js";
import { createFrameLoop } from "../frames/frame-loop.js";
import type { PlacedWidget } from "../layout/layout.js";
import { fakeDraw } from "../testing/drawn.js";
import { fakeFrames, fakeSurface, fakeTimers } from "../testing/fakes.js";
import { createWidgetHost, RETRY_WAITS_MS } from "./host.js";
import { createWidgetRegistry } from "./registry.js";
import { textLabel } from "./text-label.js";
import type { RawProps, WidgetDefinition } from "./types.js";

const placed = (id: string, type: string, props: RawProps = {}, x = 0): PlacedWidget => ({
  id,
  type,
  props,
  placement: { x, y: 0, width: 100, height: 50, layer: 0, visible: true },
});

const follow = { id: "e1", type: "twitch.follow", timestamp: 1, source: "twitch", payload: {} };

function setup() {
  const timers = fakeTimers();
  const frameSource = fakeFrames();
  const frames = createFrameLoop(frameSource);
  const events = createEventBus();
  const surface = fakeSurface();
  const drawn = fakeDraw();
  const reports: string[] = [];
  const log: string[] = [];
  let back = 0;
  const registry = createWidgetRegistry();
  registry.register(textLabel);

  /** Logs its lifecycle, and on request asks for frames, events and a timer. */
  const probe: WidgetDefinition = {
    type: "probe",
    mount(ctx, props) {
      log.push(`mount ${ctx.id} ${String(props.n)}`);
      if (props.busy) {
        ctx.frames(() => {});
        ctx.on("*", () => log.push(`event ${ctx.id}`));
        ctx.later(() => log.push(`timer ${ctx.id}`), 1000);
      }
      return { update: (p) => log.push(`update ${ctx.id} ${String(p.n)}`), unmount: () => log.push(`unmount ${ctx.id}`) };
    },
  };
  const faulty = (when: "mount" | "update" | "frame" | "event"): WidgetDefinition => ({
    type: `bad-${when}`,
    mount(ctx) {
      if (when === "mount") throw new Error("cannot mount");
      if (when === "frame")
        ctx.frames(() => {
          throw new Error("bad frame");
        });
      if (when === "event")
        ctx.on("*", () => {
          throw new Error("bad event");
        });
      return {
        update: () => {
          throw new Error("cannot update");
        },
      };
    },
  });
  registry.register(probe);
  for (const when of ["mount", "update", "frame", "event"] as const) registry.register(faulty(when));

  const host = createWidgetHost({
    registry,
    surface,
    services: { timers, frames, events, audio: null },
    report: (m) => reports.push(m),
    onRecovered: () => void back++,
    draw: drawn.draw,
  });
  const words = (id: string) => drawn.words(surface.element(id));
  return { words, host, registry, recovered: () => back, surface, reports, log, timers, frameSource, frames, events };
}

describe("widget host", () => {
  it("mounts, moves, updates and removes widgets to match the layout", () => {
    const { host, surface, log, words } = setup();
    host.apply([placed("a", "probe", { n: 1 }), placed("label", "text-label", { text: "Hello" })]);
    expect(host.mounted()).toEqual(["a", "label"]);
    expect(words("label")).toBe("Hello");

    host.apply([placed("a", "probe", { n: 1 }, 50), placed("label", "text-label", { text: "Bye" })]);
    expect(surface.element("a")?.placement?.x).toBe(50);
    expect(words("label")).toBe("Bye");
    expect(log).toEqual(["mount a 1"]); // a move is not an update

    host.apply([placed("a", "probe", { n: 2 })]);
    expect(log).toEqual(["mount a 1", "update a 2"]);
    expect(surface.element("label")).toBeUndefined();

    host.apply([placed("a", "text-label", { text: "now text" })]); // same id, new type: re-created
    expect(log).toEqual(["mount a 1", "update a 2", "unmount a"]);
    expect(words("a")).toBe("now text");
  });

  it("ends a removed widget's frames, event listeners and timers", () => {
    const { host, log, timers, frames, events } = setup();
    host.apply([placed("busy", "probe", { busy: true })]);
    expect(frames.running()).toBe(true);
    host.apply([]);
    expect(frames.running()).toBe(false);
    events.emit(follow);
    timers.advance(5000);
    expect(log).toEqual(["mount busy undefined", "unmount busy"]);
    expect(timers.pending()).toBe(0);
  });

  it("removes a widget that throws, keeps the rest, and does not try it again for the same layout", () => {
    const { host, reports, frameSource, frames, events, log } = setup();
    const page = () => [
      placed("ok", "probe", { n: 1 }),
      placed("m", "bad-mount"),
      placed("u", "bad-update", { v: 1 }),
      placed("f", "bad-frame"),
      placed("e", "bad-event"),
      placed("x", "no-such-type"),
    ];
    host.apply(page());
    expect(host.mounted()).toEqual(["ok", "u", "f", "e"]);

    frameSource.frame(0);
    events.emit(follow);
    host.apply(page().map((w) => (w.id === "u" ? placed("u", "bad-update", { v: 2 }) : w)));
    expect(host.mounted()).toEqual(["ok"]);
    expect(frames.running()).toBe(false);
    expect(reports).toHaveLength(5);
    expect(reports.join("\n")).toMatch(/"m" \(bad-mount\) stopped after an error: cannot mount/);
    expect(reports.join("\n")).toMatch(/"x" has a type this page does not know/);

    // The same layout again: nothing is retried or reported twice.
    host.apply(page().map((w) => (w.id === "u" ? placed("u", "bad-update", { v: 2 }) : w)));
    expect(reports).toHaveLength(5);
    // New settings: tried again.
    host.apply([placed("ok", "probe", { n: 1 }), placed("m", "bad-mount", { fixed: true })]);
    expect(reports).toHaveLength(6);
    expect(log).toEqual(["mount ok 1"]);
  });

  it("tries a widget that stopped again after a wait, less often each time, and says why it is missing until it is back (REL-11)", () => {
    const { host, reports, timers, registry, surface, recovered } = setup();
    let broken = true;
    let mounts = 0;
    registry.register({
      type: "breaks",
      mount: () => {
        mounts++;
        if (broken) throw new Error("odd event");
        return {};
      },
    });
    host.apply([placed("b", "breaks"), placed("x", "no-such-type")]);
    const why = 'Widget "b" (breaks) stopped after an error: odd event';
    expect(host.problems()).toEqual([why, expect.stringContaining("does not know")]);
    timers.advance(RETRY_WAITS_MS[0]);
    expect(mounts).toBe(2);
    timers.advance(RETRY_WAITS_MS[1] - 1);
    expect(mounts).toBe(2);
    timers.advance(1 + 2 * RETRY_WAITS_MS[2]);
    expect(mounts).toBe(5);
    expect(host.problems()).toContain(why);

    broken = false;
    // Moved while it was away: it comes back where it belongs now.
    host.apply([placed("b", "breaks", {}, 70), placed("x", "no-such-type")]);
    timers.advance(RETRY_WAITS_MS[2]);
    expect(host.mounted()).toEqual(["b"]);
    expect(surface.element("b")?.placement?.x).toBe(70);
    // The type the page doesn't know is never tried again by itself.
    expect(host.problems()).toHaveLength(1);
    expect(reports.filter((r) => r.includes("does not know"))).toHaveLength(1);
    expect(recovered()).toBe(1);
  });

  it("does not bring back a widget that left the layout while it was missing", () => {
    const { host, timers } = setup();
    host.apply([placed("m", "bad-mount")]);
    host.apply([]);
    expect(host.problems()).toEqual([]);
    expect(timers.pending()).toBe(0);
  });
});
