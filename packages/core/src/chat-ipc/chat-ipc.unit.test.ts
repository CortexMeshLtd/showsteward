import { eventCatalogue, type ChatMessageDisplay, type ChatPanelLogChange, type ChatStateMessage } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_DELETION_EVENTS, createChatLog, type Chat, type ChatState } from "../chat/index.js";
import { createEventBus } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createChatHandlers, createChatPanelFeed, newestThatFit } from "./chat-ipc.js";

const viewer = { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: ["subscriber" as const] };
const display = (color: string): ChatMessageDisplay => ({
  color,
  isAction: false,
  fragments: [
    { type: "text", text: "hi " },
    { type: "emote", text: "Kappa", id: "25", animated: false },
  ],
  reply: null,
});

/** A fake chat module: the real log model and bus. */
function setup(options: { maxBytes?: number; firstTime?: (messageId: string) => boolean } = {}) {
  const clock = { now: () => new Date(1_700_000_000_000) };
  const bus = createEventBus({ clock, logger: silentLogger, catalogue: eventCatalogue });
  const log = createChatLog({ limit: 50 });
  const state: ChatState = { canSendTyped: true, automaticFrom: "broadcaster", reason: null, notice: null, canRetryBot: false, waiting: 0 };
  const chat: Pick<Chat, "state" | "subscribe" | "log" | "send" | "retryBot"> = {
    state: () => state,
    retryBot: () => state,
    subscribe: () => () => undefined,
    log: { state: () => log.state(), subscribe: (listener) => log.subscribe(listener) },
    send: () => Promise.resolve({ ok: true, from: "broadcaster", messageIds: ["m-sent"], fellBack: false }),
  };
  const feed = createChatPanelFeed({ chat, bus, ...options });
  const published = { state: [] as ChatStateMessage[], log: [] as ChatPanelLogChange[] };
  bus.subscribe((e, m) => log.receive(e, m.test), { types: ["chat.message", ...Object.values(CHAT_DELETION_EVENTS)] });
  feed.start({ state: (s) => published.state.push(s), log: (c) => published.log.push(c) });
  const say = (messageId: string, text: string, d?: ChatMessageDisplay) =>
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId, user: viewer, text, fromShowSteward: false, ...(d ? { display: d } : {}) } });
  return { bus, log, feed, chat, published, say };
}

const settle = () => Promise.resolve();

describe("chat panel feed", () => {
  it("tells windows to start again when another channel's chat replaces this one's", async () => {
    const t = setup();
    t.say("m1", "from the old channel");
    t.log.clear();
    t.say("m2", "from the new one");
    await settle();
    expect(t.published.log).toEqual([{ replace: true, entries: [expect.objectContaining({ key: "m:m2" })] }]);
  });

  it("marks a viewer's first message in the channel, asking once per line, and keeps the mark when the line comes again", async () => {
    const asked: string[] = [];
    const t = setup({ firstTime: (id) => (asked.push(id), id === "m1") });
    t.say("m1", "hi, just found the stream");
    t.say("m2", "and again");
    await settle();
    expect(t.published.log[0]!.entries.map((e) => [e.key, e.firstTime ?? false])).toEqual([
      ["m:m1", true],
      ["m:m2", false],
    ]);
    t.bus.publish({ type: CHAT_DELETION_EVENTS.messageDeleted, source: "twitch", payload: { messageId: "m1", user: viewer } });
    await settle();
    expect(t.published.log[1]!.entries[0]).toMatchObject({ key: "m:m1", deleted: true, firstTime: true });
    expect(asked).toEqual(["m1", "m2"]);
  });

  it("shows all of a long message sent in parts, not only what Twitch said its first part was", async () => {
    const t = setup();
    t.log.addTyped("local:1", "a long message", ["a long", "message"], null, 1);
    t.log.typedSent("local:1", ["p1", "p2"]);
    t.say("p1", "a long", display("#FF0000"));
    await settle();
    expect(t.published.log.at(-1)!.entries.at(-1)).toMatchObject({ text: "a long message", display: { color: "#FF0000", fragments: [] } });
  });

  it("answers with the newest lines that fit in one message", async () => {
    const t = setup({ maxBytes: 900 });
    for (let i = 1; i <= 8; i++) t.say(`m${i}`, `message number ${i}`, display("#00FF00"));
    const log = await createChatHandlers(t.chat, t.feed)["chat.getLog"]({});
    expect(log.entries.length).toBeGreaterThan(0);
    expect(log.entries.length).toBeLessThan(8);
    expect(log.entries.at(-1)!.key).toBe("m:m8");
    expect(newestThatFit(["a", "b", "c"], 8)).toEqual(["b", "c"]);
  });
});
