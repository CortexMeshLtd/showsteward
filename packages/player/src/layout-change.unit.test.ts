/**
 * O-21 and decision 77: a page whose layout changes, with the scene on air (the old single address) or as another game is
 * picked (a layout's own address, which fades).
 */
import { PROTOCOL_VERSION } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createPlayer, LAYOUT_FADE_MS } from "./player.js";
import { fakeDomSurface } from "./testing/fake-dom.js";
import { fakeFrames, fakeSockets, fakeTimers } from "./testing/fakes.js";
import { WIDGET_EVENTS } from "./widgets/feed-events.js";

interface W {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  props: Record<string, unknown>;
  visible?: boolean;
}
const label = (id: string, text: string, x = 0): W => ({ id, type: "text-label", x, y: 0, width: 400, height: 80, props: { text } });
const chat = (props: Record<string, unknown> = {}): W => ({ id: "chat", type: "chat", x: 0, y: 500, width: 600, height: 400, props });

function setup(overlay = "layout-1") {
  const timers = fakeTimers();
  const sockets = fakeSockets();
  const surface = fakeDomSurface();
  const fades: string[] = [];
  const player = createPlayer({
    timers,
    frames: fakeFrames(),
    surface: { ...surface, fade: (element, to) => void fades.push(`${element.dataset.widget} ${to}`) },
    stage: { show: () => undefined },
    feed: { url: "ws://127.0.0.1:7420/feed", overlay, openSocket: sockets.open },
  });
  sockets.last().receive({ kind: "hello", protocolVersion: PROTOCOL_VERSION });
  return {
    timers,
    player,
    surface,
    text: (id: string) => surface.element(id)?.textContent,
    /** What has been asked of the surface since the last look. */
    faded: () => fades.splice(0),
    show: (id: string, ...widgets: W[]) =>
      sockets.last().receive({ kind: "state", state: { layout: { id, canvas: { width: 1920, height: 1080 }, widgets: widgets.map((w) => ({ ...w })) } } }),
    send: (type: string, payload: unknown) => player.emit({ id: `e${Math.random()}`, type, timestamp: timers.now(), source: "overlay", payload }),
  };
}

const line = (id: string, text: string, userId = "7") => ({
  id,
  userId,
  name: "mossy_owl",
  badges: [],
  action: false,
  fragments: [{ text }],
});

describe("a change of layout", () => {
  it("is drawn at once on the old single address: OBS's own transition runs as the scene changes (decision 61)", () => {
    const { show, faded, text, player } = setup("overlay");
    show("main", label("stays", "Here"), label("goes", "Bye"));
    show("breaks", label("stays", "There", 900), label("comes", "Hello"));
    expect([text("stays"), text("comes"), player.widgets().includes("goes")]).toEqual(["There", "Hello", false]);
    expect(faded().filter((f) => !f.endsWith("done"))).toEqual([]);
  });

  it("fades out what leaves or moves, then fades in what comes or moved, and leaves the rest alone", () => {
    const { show, faded, timers, player, surface, text } = setup();
    show("main", label("stays", "Here"), label("moves", "Left"), label("goes", "Bye"));
    expect(faded()).toEqual([]); // the first layout is just there
    const stays = surface.element("stays");
    const moves = surface.element("moves");

    show("breaks", label("stays", "Here"), label("moves", "Right", 900), label("comes", "Hello"));
    expect(faded()).toEqual(["moves out", "goes out", "comes hide"]);
    expect(text("moves")).toBe("Left"); // not until it is out of sight

    timers.advance(LAYOUT_FADE_MS);
    expect(faded().sort()).toEqual(["comes in", "moves in"]);
    expect(text("moves")).toBe("Right");
    expect(player.widgets()).not.toContain("goes");
    expect(surface.element("stays")).toBe(stays);
    expect(surface.element("moves")).toBe(moves); // the same one, so what it was playing carries on

    timers.advance(LAYOUT_FADE_MS);
    expect(faded().sort()).toEqual(["comes done", "moves done"]);
  });

  it("fades everything out for a game with nothing here, and in again (decision 77)", () => {
    const { show, faded, timers, player } = setup();
    show("main", label("a", "A"));
    show("none");
    timers.advance(LAYOUT_FADE_MS * 2);
    expect(faded()).toEqual(["a out"]);
    expect(player.widgets()).not.toContain("a");
    show("l-game", label("b", "B"));
    timers.advance(LAYOUT_FADE_MS * 2);
    expect(faded()).toEqual(["b hide", "b in", "b done"]);
  });

  it("draws a change within a layout at once, also while another is fading in", () => {
    const { show, faded, timers, text } = setup();
    show("main", label("a", "1"));
    show("main", label("a", "2", 300));
    expect([text("a"), faded()]).toEqual(["2", []]);

    show("breaks", label("b", "1"));
    show("breaks", label("b", "2")); // while the old one fades out: what it ends with
    expect(text("a")).toBe("2");
    timers.advance(LAYOUT_FADE_MS);
    expect([text("a"), text("b")]).toEqual([undefined, "2"]);
    show("breaks", label("b", "3"));
    expect(text("b")).toBe("3");
  });

  it("ends on the last layout when scenes change quickly, and brings back what had begun to leave", () => {
    const { show, faded, timers, player, surface } = setup();
    show("main", label("a", "A"));
    const a = surface.element("a");
    const idle = timers.pending();
    show("breaks", label("b", "B"));
    timers.advance(LAYOUT_FADE_MS / 2);
    show("main", label("a", "A"));
    timers.advance(LAYOUT_FADE_MS * 2);
    expect(player.widgets().filter((id) => !id.endsWith("-sounds"))).toEqual(["a"]);
    expect(surface.element("a")).toBe(a);
    expect(faded().slice(-2)).toEqual(["a in", "a done"]);
    expect(timers.pending()).toBe(idle);
  });

  it("starts a chat box that comes with the layout with the lines still on show", () => {
    const { show, send, timers, text, surface } = setup();
    show("main", label("a", "A"));
    send(WIDGET_EVENTS.chatMessage, line("1", "too old"));
    timers.advance(20_000);
    send(WIDGET_EVENTS.chatMessage, line("2", "hello"));
    send(WIDGET_EVENTS.chatMessage, line("3", "rude", "8"));
    send(WIDGET_EVENTS.chatMessage, line("4", "taken off"));
    send(WIDGET_EVENTS.chatClearUser, { userId: "8" });
    send(WIDGET_EVENTS.chatDelete, { id: "4" });
    send(WIDGET_EVENTS.chatMessage, line("6", "first words"));
    send(WIDGET_EVENTS.chatChange, line("6", "other words"));
    timers.advance(15_000);
    show("game", chat({ fadeAfterSeconds: 30 }));
    expect(text("chat")).toContain("hello");
    expect(text("chat")).toContain("other words");
    expect(text("chat")).not.toContain("first words");
    expect(text("chat")).not.toMatch(/too old|rude|taken off/);
    expect(surface.element("chat")?.one("ss-chat__line")?.classList.contains("is-still")).toBe(true);
    // A line sent while the box is still fading in is not lost.
    send(WIDGET_EVENTS.chatMessage, line("5", "just now"));
    timers.advance(16_000);
    expect(text("chat")).not.toContain("hello"); // gone 30 s after it was sent, not after the box came
    expect(text("chat")).toContain("just now");
  });
});
