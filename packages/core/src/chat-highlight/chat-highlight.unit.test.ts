/**
 * Chat highlight (O-11, S-O13, D-30): "Show on stream" puts one chat message in the overlay's
 * chat highlight spot. The overlay here is a small stand-in that keeps a layout in memory.
 */
import { eventCatalogue, type ChatPanelEntry, type PlayerWidget, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_DELETION_EVENTS } from "../chat/index.js";
import { createEventBus, type ActionContext } from "../engine/index.js";
import { memoryOverlay } from "../overlay-fake/index.js";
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
  highlight.start();
  return { highlight, bus, overlay };
}

describe("chat highlight", () => {
  it("stays when somebody else is timed out", async () => {
    const h = setup();
    await h.highlight.show("m1");
    const clear = (id: string, login: string) =>
      h.bus.publish({ type: CHAT_DELETION_EVENTS.userCleared, source: "twitch", payload: { user: { id, login, displayName: login } } });
    expect(clear("3003", "tin_can_tom").ok).toBe(true);
    expect(h.highlight.state().current).not.toBeNull();
    clear("2002", "mossy_owl");
    expect(h.highlight.state().current).toBeNull();
  });

  it("doesn't show a message AutoMod is holding", async () => {
    const h = setup();
    expect(await h.highlight.show("held")).toEqual({ ok: false, reason: "AutoMod is holding that message, so it is not in chat." });
    expect(h.highlight.state().current).toBeNull();
  });

  it("goes when the spot or the overlay is hidden, or the spot is taken out, and doesn't come back with it", async () => {
    const h = setup();
    const eye = (visible: boolean) => h.overlay.set(h.overlay.widgets().map((w) => (w.type === "chat-highlight" ? { ...w, visible } : w)));
    const takeOut = () => h.overlay.set(h.overlay.widgets().filter((w) => w.type !== "chat-highlight"));
    for (const [gone, back] of [
      [() => eye(false), () => eye(true)],
      [() => h.overlay.hide(), () => h.overlay.hide(false)],
      [takeOut, () => undefined],
    ] as const) {
      expect(await h.highlight.show("m1")).toMatchObject({ ok: true });
      gone();
      back();
      expect(h.highlight.state().current).toBeNull();
    }
  });

  it("a rule can hide it, and can't show anything for a trigger with no message", async () => {
    const h = setup();
    const notes: string[] = [];
    const ctx = (event: StreamEvent) => ({ event, test: false, note: (t: string) => void notes.push(t) }) as unknown as ActionContext;
    const follow = { id: "e0", type: "twitch.follow", source: "twitch", timestamp: 1, payload: {} } as StreamEvent;
    await expect(h.highlight.showAction.run({}, ctx(follow))).rejects.toThrow(/Only a chat message or command/);

    await h.highlight.show("m1");
    await h.highlight.hideAction.run({}, ctx(follow));
    expect(h.highlight.state().current).toBeNull();
    expect(notes).toEqual(["Hid the chat highlight"]);
  });
});
