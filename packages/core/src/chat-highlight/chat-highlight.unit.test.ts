/**
 * Chat highlight (O-11, S-O13, D-30): "Show on stream" puts one chat message in the overlay's
 * chat highlight spot. The overlay here is a small stand-in that keeps a layout in memory.
 */
import { drawnProps, eventCatalogue, type ChatHighlightState, type ChatPanelEntry, type PlayerWidget, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_DELETION_EVENTS } from "../chat/index.js";
import { createEventBus, type ActionContext } from "../engine/index.js";
import { chatHighlightSpot } from "../overlay/index.js";
import { memoryOverlay, pageState } from "../overlay-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createChatHighlight } from "./index.js";

const widget = (over: Partial<PlayerWidget> & Pick<PlayerWidget, "id" | "type">): PlayerWidget => ({
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  layer: 0,
  visible: true,
  props: {},
  ...over,
});
const line = (id: string, over: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key: `m:${id}`,
  messageIds: [id],
  user: { id: "2002", login: "mossy_owl", displayName: "mossy_owl", roles: ["subscriber"] },
  text: `the bridge is finally done ${id}`,
  at: 1_000,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
  ...over,
});

function setup(widgets: PlayerWidget[] = [widget({ id: "chat", type: "chat", x: 1480, y: 600, width: 400, height: 440 })]) {
  const time = createFakeTime();
  const overlay = memoryOverlay(widgets);
  const panel = new Map<string, ChatPanelEntry>(["m1", "m2"].map((id) => [id, line(id)]));
  panel.set("gone", line("gone", { deleted: true }));
  panel.set(
    "held",
    line("held", {
      held: { state: "held", reason: { kind: "automod", category: "Swearing" }, by: null, byYou: false, answering: null, tried: null, failure: null },
    }),
  );
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const highlight = createChatHighlight({
    overlay,
    chatPanel: { find: (id) => panel.get(id) ?? null },
    bus,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  const states: ChatHighlightState[] = [];
  highlight.subscribe((s) => states.push(s));
  highlight.start();
  const setSpot = (props: Record<string, unknown>) => overlay.set(overlay.widgets().map((w) => (w.type === "chat-highlight" ? { ...w, props } : w)));
  const removeSpot = () => overlay.set(overlay.widgets().filter((w) => w.type !== "chat-highlight"));
  return { time, highlight, bus, states, overlay, setSpot, removeSpot };
}

const spotProps = (h: ReturnType<typeof setup>) => {
  const spot = h.highlight.withHighlight(h.overlay.state()).layout.widgets.find((w) => w.type === "chat-highlight");
  return spot && drawnProps(spot);
};

describe("chat highlight", () => {
  it("places a spot above the chat box the first time, shows one message at a time, and hides it", async () => {
    const h = setup();
    expect(h.highlight.state()).toEqual({ current: null, hasSpot: false });
    expect(await h.highlight.show("m1")).toEqual({ ok: true, done: "Showing mossy_owl's message on stream", placed: true, where: "above your chat" });
    const spot = h.overlay.state().layout.widgets.find((w) => w.type === "chat-highlight")!;
    // Lined up with the chat box's left edge, just above it.
    expect([spot.x, spot.y + spot.height]).toEqual([1280, 584]);
    expect(spotProps(h)).toEqual({
      message: expect.objectContaining({ id: "m1", name: "mossy_owl", fragments: [{ text: "the bridge is finally done m1" }] }) as unknown,
    });

    // The next one replaces it, and the spot is not added again.
    expect(await h.highlight.show("m2")).toMatchObject({ ok: true, placed: false, where: null });
    expect(h.highlight.state()).toMatchObject({ current: { entry: { key: "m:m2" }, hideAt: null }, hasSpot: true });

    expect(h.highlight.hide()).toBe(true);
    expect(h.highlight.hide()).toBe(false);
    expect(spotProps(h)).toEqual({});

    for (const id of ["gone", "held", "nowhere"]) expect((await h.highlight.show(id)).ok).toBe(false);
    expect(await h.highlight.show("held")).toMatchObject({ reason: "AutoMod is holding that message, so it is not in chat." });
  });

  it("goes bottom left with no chat box, hides by itself when the spot says so, and hides when the message goes", async () => {
    const h = setup([]);
    expect(await h.highlight.show("m1")).toMatchObject({ placed: true, where: "bottom left" });
    expect(chatHighlightSpot(pageState([]).layout).box).toEqual({
      x: 48,
      y: 786,
      width: 640,
      height: 240,
    });

    // Turning "Hide by itself" on counts from now.
    await h.time.advance(30_000);
    h.setSpot({ autoHide: true, autoHideSeconds: 20 });
    expect(h.highlight.state().current?.hideAt).toBe(h.time.clock.now().getTime() + 20_000);
    await h.time.advance(19_000);
    expect(h.highlight.state().current).not.toBeNull();
    await h.time.advance(1_000);
    expect(h.highlight.state().current).toBeNull();

    await h.highlight.show("m2");
    expect(h.highlight.state().current?.hideAt).toBe(h.time.clock.now().getTime() + 20_000);
    // A time-out of somebody else leaves it.
    const clear = (id: string, login: string) =>
      h.bus.publish({ type: CHAT_DELETION_EVENTS.userCleared, source: "twitch", payload: { user: { id, login, displayName: login } } });
    expect(clear("3003", "tin_can_tom").ok).toBe(true);
    expect(h.highlight.state().current).not.toBeNull();
    clear("2002", "mossy_owl");
    expect(h.highlight.state().current).toBeNull();

    await h.highlight.show("m1");
    const user = { id: "2002", login: "mossy_owl", displayName: "mossy_owl" };
    h.bus.publish({ type: CHAT_DELETION_EVENTS.messageDeleted, source: "twitch", payload: { messageId: "m1", user } });
    expect(h.highlight.state().current).toBeNull();

    await h.highlight.show("m1");
    h.removeSpot();
    expect(h.highlight.state()).toEqual({ current: null, hasSpot: false });
  });

  it("refuses with the reason while the spot or the overlay is hidden, and what was showing doesn't come back later", async () => {
    const h = setup();
    const eye = (visible: boolean) => h.overlay.set(h.overlay.widgets().map((w) => (w.type === "chat-highlight" ? { ...w, visible } : w)));
    // No spot is added for a message nobody would see.
    h.overlay.hide();
    expect((await h.highlight.show("m1")).ok).toBe(false);
    expect(h.highlight.state()).toEqual({ current: null, hasSpot: false });
    h.overlay.hide(false);

    await h.highlight.show("m1");
    eye(false);
    expect(h.highlight.state().current).toBeNull();
    expect(await h.highlight.show("m2")).toEqual({ ok: false, reason: "Viewers can't see chat-highlight now." });
    const ctx = { event: { id: "e", type: "twitch.follow", payload: {} }, test: true, note: () => undefined } as unknown as ActionContext;
    await expect(h.highlight.showAction.run({}, ctx)).rejects.toThrow("Viewers can't see chat-highlight now.");
    eye(true);
    expect(spotProps(h)).toEqual({});

    expect(await h.highlight.show("m2")).toMatchObject({ ok: true, placed: false });
    h.overlay.hide();
    expect(h.highlight.state().current).toBeNull();
  });

  it("shows the trigger in a rule, and a test run shows a marked line on the overlay", async () => {
    const h = setup();
    const notes: string[] = [];
    const ctx = (event: StreamEvent, test: boolean) => ({ event, test, note: (t: string) => void notes.push(t) }) as unknown as ActionContext;
    const follow = { id: "e0", type: "twitch.follow", source: "twitch", timestamp: 1, payload: {} } as StreamEvent;

    await h.highlight.showAction.run({}, ctx(follow, true));
    expect(spotProps(h)).toEqual({
      message: expect.objectContaining({ test: true, name: "mossy_owl", fragments: [{ text: "This is how a chat message looks on stream" }] }) as unknown,
    });
    expect(notes).toEqual(["Test run: shown on the overlay, marked as a test"]);

    const chat = { id: "e1", type: "chat.message", source: "twitch", timestamp: 1, payload: { messageId: "m2" } } as StreamEvent;
    await h.highlight.showAction.run({}, ctx(chat, false));
    expect(h.highlight.state().current).toMatchObject({ entry: { key: "m:m2" }, test: false });
    await expect(h.highlight.showAction.run({}, ctx(follow, false))).rejects.toThrow(/Only a chat message or command/);

    await h.highlight.hideAction.run({}, ctx(chat, false));
    expect(h.highlight.state().current).toBeNull();
    expect(notes.at(-1)).toBe("Hid the chat highlight");
  });
});
