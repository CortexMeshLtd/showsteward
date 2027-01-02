/** A chat look (decision 72, S-O34): what it is told, from the real chat box in the real player; the frame is a stand-in. */
import type { LookItem, LookState, PlayerStateWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlayer, defaultRegistry } from "../player.js";
import { fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import type { Draw } from "./drawings.js";
import { WIDGET_EVENTS } from "../widgets/feed-events.js";
import type { LookFrames, OpenLookHandlers } from "./looks.js";

function page(props: Record<string, unknown> = {}) {
  const timers = fakeTimers(10_000);
  const surface = fakeDomSurface();
  const frames: (OpenLookHandlers & { sent: LookState[]; on: boolean; closed: boolean })[] = [];
  const looks: LookFrames = {
    open(_container, _url, first, handlers) {
      const own = { ...handlers, sent: [first()], on: false, closed: false };
      frames.push(own);
      return {
        send: (state) => void own.sent.push(state),
        show: (on) => (own.on = on),
        count: (_ms, done) => done(null),
        measure: () => undefined,
        ...{
          play: () => undefined,
          seek: () => undefined,
          leave: () => undefined,
          rest: () => undefined,
          tryAs: () => undefined,
          vars: () => undefined,
          place: () => false,
        },
        close: () => ((own.closed = true), (own.on = false)),
      };
    },
    style: (_theme, own) => ({ "--ss-size": String(own.size ?? 1), "--ss-align": own.align }),
    countPage: () => undefined,
    visible: () => true,
  };
  /** What the theme's own HTML is told. */
  let themes: readonly LookItem[] = [];
  const draw: Draw = () => ({
    theme: () => undefined,
    say: (_now, lists) => void (themes = lists?.().message ?? []),
    vars: () => undefined,
    place: () => undefined,
    play: () => undefined,
    remove: () => undefined,
  });
  const player = createPlayer({ timers, frames: fakeFrames(), surface, stage: { show: () => undefined }, registry: defaultRegistry(), looks, draw });
  let seq = 0;
  const emit = (type: string, payload: unknown) => player.emit({ id: `e${++seq}`, type, timestamp: timers.now(), source: "overlay", payload });
  const place = (
    more: Record<string, unknown> = props,
    lookFrame: PlayerStateWidget["lookFrame"] = { look: "bubbles", hash: "a".repeat(64), at: 1, turn: 0 },
  ) => {
    const widget = { id: "chat", type: "chat", x: 0, y: 0, width: 600, height: 800, layer: 0, visible: true, props: more, ...(lookFrame ? { lookFrame } : {}) };
    expect(player.applyState({ layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget] } }).ok).toBe(true);
  };
  const say = (id: string, more: Record<string, unknown> = {}) =>
    emit(WIDGET_EVENTS.chatMessage, { id, userId: `u-${id}`, name: `Viewer${id}`, badges: [], action: false, fragments: [{ text: `line ${id}` }], ...more });
  const items = (): readonly LookItem[] => frames.at(-1)!.sent.at(-1)!.lists.message!;
  return {
    timers,
    frames,
    place,
    emit,
    say,
    items,
    texts: () => items().map((i) => i.texts.message),
    theme: () => themes.map((i) => i.texts.message),
  };
}

describe("a chat look", () => {
  it("is told exactly the messages the theme's chat is, by the widget's own settings", () => {
    const p = page({ maxLines: 3, fadeAfterSeconds: 0, hiddenNames: ["StreamBot"], fontSize: 48, align: "right" });
    p.say("0");
    p.place();
    p.frames[0]!.ready();
    expect(p.texts()).toEqual(["line 0"]);
    p.say("1", { fragments: [{ text: "!hype" }] });
    p.say("2", { name: "streambot" });
    expect(p.frames[0]!.sent).toHaveLength(1);
    for (const id of ["3", "4", "5"]) p.say(id);
    expect(p.texts()).toEqual(["line 3", "line 4", "line 5"]);
    expect(p.frames[0]!.sent.at(-1)).toMatchObject({ newest: "bottom", style: { "--ss-size": "1.5", "--ss-align": "right" }, texts: {}, vars: {} });
    p.place({ maxLines: 2, fadeAfterSeconds: 0, newest: "top" });
    expect([p.texts(), p.frames[0]!.sent.at(-1)!.newest]).toEqual([["line 5", "line 4"], "top"]);
    expect(p.theme()).toEqual(p.texts());
    expect(p.frames).toHaveLength(1);
  });

  it("gives way to the theme's chat and takes over again with every message still there once", () => {
    const p = page({ fadeAfterSeconds: 0 });
    p.place();
    p.frames[0]!.ready();
    p.say("1");
    p.say("2");
    p.frames[0]!.failed("error");
    p.say("3");
    p.emit(WIDGET_EVENTS.chatDelete, { id: "1" });
    expect(p.theme()).toEqual(["line 2", "line 3"]);
    p.timers.advance(5_000);
    expect(p.frames).toHaveLength(2);
    expect(p.texts()).toEqual(["line 2", "line 3"]);
    p.say("4");
    expect(p.texts()).toEqual(["line 2", "line 3", "line 4"]);
    expect(new Set(p.items().map((i) => i.key)).size).toBe(3);
  });
});
