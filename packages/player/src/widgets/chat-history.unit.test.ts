/** Decision record 47: a chat box that comes with a change of layout starts with the lines still on show, wherever the old one was. */
import { describe, expect, it } from "vitest";
import type { Draw } from "../looks/drawings.js";
import { createPlayer, defaultRegistry } from "../player.js";
import { fakeDomSurface } from "../testing/fake-dom.js";
import { fakeFrames, fakeTimers } from "../testing/fakes.js";
import { WIDGET_EVENTS } from "./feed-events.js";

describe("the chat a page has had lately", () => {
  it("is what a chat box that comes with the layout starts with, less what has been taken off or has had its time", () => {
    const timers = fakeTimers();
    let texts: (string | undefined)[] = [];
    const draw: Draw = () => ({
      theme: () => undefined,
      say: (_now, lists) => void (texts = (lists?.().message ?? []).map((l) => l.texts.message)),
      vars: () => undefined,
      place: () => undefined,
      play: () => undefined,
      remove: () => undefined,
    });
    const player = createPlayer({
      timers,
      frames: fakeFrames(),
      surface: fakeDomSurface(),
      stage: { show: () => undefined },
      registry: defaultRegistry(),
      draw,
    });
    const show = (id: string, ...widgets: object[]) =>
      expect(player.applyState({ layout: { id, canvas: { width: 1920, height: 1080 }, widgets } })).toMatchObject({ ok: true });
    let sent = 0;
    const send = (type: string, payload: object) => player.emit({ id: `e${++sent}`, type, timestamp: timers.now(), source: "overlay", payload });
    const line = (id: string, text: string, userId = "7") => ({ id, userId, name: "mossy_owl", badges: [], action: false, fragments: [{ text }] });

    show("main");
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
    show("game", { id: "chat", type: "chat", x: 0, y: 500, width: 600, height: 400, layer: 0, visible: true, props: { fadeAfterSeconds: 30 } });
    expect(texts).toEqual(["hello", "other words"]);
    // One sent while the box is still fading in is not lost.
    send(WIDGET_EVENTS.chatMessage, line("5", "just now"));
    timers.advance(16_000);
    expect(texts).toEqual(["just now"]); // the others went 30 s after they were sent, not after the box came
  });
});
