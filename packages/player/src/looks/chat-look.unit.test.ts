/** A chat look (decision 72, S-O34): what it is told, from the real chat box in the real player; the frame is a stand-in. */
import type { LookItem, LookState, PlayerStateWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlayer, defaultRegistry } from "../player.js";
import { fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import type { Draw } from "./drawings.js";
import { CHAT_FADE_OUT_MS } from "../widgets/chat.js";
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

  it("loses a message at once when it is deleted, its writer is timed out or banned, or the chat is cleared, and has one changed where it stands", () => {
    const p = page({ fadeAfterSeconds: 0 });
    p.place();
    p.frames[0]!.ready();
    for (const id of ["1", "2", "3", "4"]) p.say(id, id === "3" ? { userId: "troll" } : {});
    const before = p.items();
    p.emit(WIDGET_EVENTS.chatDelete, { id: "1" });
    expect(p.texts()).toEqual(["line 2", "line 3", "line 4"]);
    p.emit(WIDGET_EVENTS.chatClearUser, { userId: "troll" });
    expect(p.texts()).toEqual(["line 2", "line 4"]);
    p.emit(WIDGET_EVENTS.chatChange, { id: "2", userId: "u-2", name: "A viewer", badges: [], action: false, fragments: [{ text: "what the ****" }] });
    const [changed, same] = p.items();
    expect([changed!.key, changed!.texts]).toEqual([before[1]!.key, { name: "A viewer", message: "what the ****", source: "" }]);
    expect(changed!.turn).not.toBe(before[1]!.turn);
    expect(same).toEqual(before[3]);
    p.emit(WIDGET_EVENTS.chatClear, {});
    expect(p.items()).toEqual([]);
    expect(JSON.stringify(p.frames[0]!.sent)).not.toMatch(/troll|u-2/);
  });

  it("is told when a message's time is up, and has it until it has faded", () => {
    const p = page({ fadeAfterSeconds: 3 });
    p.place();
    p.frames[0]!.ready();
    p.say("1");
    p.timers.advance(3_000);
    expect(p.items()).toMatchObject([{ leaving: true }]);
    p.timers.advance(CHAT_FADE_OUT_MS);
    expect(p.items()).toEqual([]);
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

  it("has its classes, colour and pictures, and only those", () => {
    const line = {
      name: "<b>Pixel</b>",
      userId: "77",
      color: "#ff7ab8",
      badges: ["broadcaster", "moderator", "vip", "subscriber"],
      badgePictures: [{ badge: "moderator", setId: "moderator", version: "1" }],
      pictureChannel: "2101",
      fragments: [{ text: "hi " }, { emote: "25", text: "Kappa" }, { text: "Cheer100", cheer: { prefix: "cheer", tier: 100, bits: 100 } }, { text: " {name}" }],
    };
    const p = page({ fadeAfterSeconds: 0, nameColours: "viewer" });
    p.place();
    p.frames[0]!.ready();
    p.say("1", line);
    expect(p.items()).toEqual([
      {
        key: expect.any(String) as string,
        turn: expect.any(Number) as number,
        texts: { name: "<b>Pixel</b>", message: "hi KappaCheer100 {name}", source: "" },
        pieces: {
          name: [
            { text: "Host", badge: true, role: "host" },
            { text: "Mod", badge: true, role: "mod", picture: "/chat-pictures/b.2101.moderator.1" },
            { text: "VIP", badge: true, role: "vip" },
            { text: "Sub", badge: true, role: "sub" },
            "<b>Pixel</b>",
          ],
          message: [
            "hi ",
            { text: "Kappa", picture: "/chat-pictures/e.25" },
            { text: "Cheer100", picture: "/chat-pictures/c.2101.cheer.100.a.dark", after: "100" },
            " {name}",
          ],
        },
        vars: {},
        colours: { "--name-colour": "#ff7ab8" },
        classes: ["host", "mod", "vip", "sub"],
        pulse: [],
      },
    ]);
    // Badges and emotes off, and the theme's name colours: words alone.
    p.place({ fadeAfterSeconds: 0, showBadges: false, showEmotes: false });
    p.say("2", line);
    expect(p.items()[1]).toMatchObject({ texts: { message: "hi KappaCheer100 {name}" }, classes: ["host", "mod", "vip", "sub"] });
    expect([p.items()[1]!.pieces, p.items()[1]!.colours]).toEqual([undefined, undefined]);
  });
});
