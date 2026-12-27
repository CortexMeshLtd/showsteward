import { eventCatalogue, type ChatMessageDisplay, type ChatPanelLogChange, type ChatStateMessage } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_DELETION_EVENTS, createChatLog, type Chat, type ChatSendRequest, type ChatSendResult, type ChatState } from "../chat/index.js";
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

/** A fake chat module: the real log model and bus, a state that tests set, and a send that records. */
function setup(options: { maxBytes?: number; feedFirst?: boolean; firstTime?: (messageId: string) => boolean } = {}) {
  const clock = { now: () => new Date(1_700_000_000_000) };
  const bus = createEventBus({ clock, logger: silentLogger, catalogue: eventCatalogue });
  const log = createChatLog({ limit: 50 });
  let state: ChatState = { canSendTyped: true, automaticFrom: "broadcaster", reason: null, notice: null, canRetryBot: false, waiting: 0 };
  const stateListeners = new Set<(s: ChatState) => void>();
  const sent: ChatSendRequest[] = [];
  let retried = 0;
  const chat: Pick<Chat, "state" | "subscribe" | "log" | "send" | "retryBot"> = {
    state: () => state,
    retryBot: () => (retried++, state),
    subscribe: (listener) => {
      stateListeners.add(listener);
      return () => void stateListeners.delete(listener);
    },
    log: { state: () => log.state(), subscribe: (listener) => log.subscribe(listener) },
    send: (request): Promise<ChatSendResult> => {
      sent.push(request);
      return Promise.resolve({ ok: true, from: "broadcaster", messageIds: ["m-sent"], fellBack: false });
    },
  };
  const feed = createChatPanelFeed({ chat, bus, maxBytes: options.maxBytes, ...(options.firstTime ? { firstTime: options.firstTime } : {}) });
  const published = { state: [] as ChatStateMessage[], log: [] as ChatPanelLogChange[] };
  const startFeed = () => feed.start({ state: (s) => published.state.push(s), log: (c) => published.log.push(c) });
  // The chat module's own bus subscription, before or after the feed's: the result must not depend on it.
  let stop: () => void;
  if (options.feedFirst) {
    stop = startFeed();
    bus.subscribe((e, m) => log.receive(e, m.test), { types: ["chat.message", ...Object.values(CHAT_DELETION_EVENTS)] });
  } else {
    bus.subscribe((e, m) => log.receive(e, m.test), { types: ["chat.message", ...Object.values(CHAT_DELETION_EVENTS)] });
    stop = startFeed();
  }
  const say = (messageId: string, text: string, d?: ChatMessageDisplay) =>
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId, user: viewer, text, fromShowSteward: false, ...(d ? { display: d } : {}) } });
  const setState = (next: Partial<ChatState>) => {
    state = { ...state, ...next };
    for (const l of stateListeners) l(state);
  };
  return { bus, log, feed, chat, sent, published, say, setState, retried: () => retried, stop: () => stop() };
}

const settle = () => Promise.resolve();

describe("chat panel feed", () => {
  it("adds Twitch's drawing details to lines whichever hears the message first, and sends changes made together as one message", async () => {
    for (const feedFirst of [false, true]) {
      const t = setup({ feedFirst });
      t.say("m1", "hi Kappa", display("#1E90FF"));
      t.say("m2", "no details");
      expect(t.published.log, "nothing goes out until the moment passes").toEqual([]);
      await settle();
      expect(t.published.log).toHaveLength(1);
      const [first, second] = t.published.log[0]!.entries;
      expect(t.published.log[0]!.replace).toBe(false);
      expect(first).toMatchObject({ key: "m:m1", text: "hi Kappa", user: { displayName: "mossy_owl", roles: ["subscriber"] }, display: { color: "#1E90FF" } });
      expect(first!.display!.fragments[1]).toEqual({ type: "emote", text: "Kappa", id: "25", animated: false });
      expect(second).toMatchObject({ key: "m:m2", display: null });

      // A moderator removes it: the line comes again, marked removed, still with its colour.
      t.bus.publish({ type: CHAT_DELETION_EVENTS.messageDeleted, source: "twitch", payload: { messageId: "m1", user: viewer } });
      await settle();
      expect(t.published.log[1]!.entries).toHaveLength(1);
      expect(t.published.log[1]!.entries[0]).toMatchObject({ key: "m:m1", deleted: true, display: { color: "#1E90FF" } });
      t.stop();
    }
  });

  it("tells windows to start again when another channel's chat replaces this one's", async () => {
    const t = setup();
    t.say("m1", "from the old channel");
    t.log.clear();
    t.say("m2", "from the new one");
    await settle();
    expect(t.published.log).toEqual([{ replace: true, entries: [expect.objectContaining({ key: "m:m2" })] }]);
  });

  it("keeps the colour but not the emotes of a long typed message sent in parts, and stops cleanly", async () => {
    const t = setup();
    t.log.addTyped("local:1", "a long message", ["a long", "message"], null, 1);
    t.log.typedSent("local:1", ["p1", "p2"]);
    t.say("p1", "a long", display("#FF0000"));
    await settle();
    const typed = t.published.log.at(-1)!.entries.find((e) => e.key === "local:1")!;
    expect(typed).toMatchObject({ typedInApp: true, display: { color: "#FF0000", fragments: [], reply: null } });

    t.setState({ canSendTyped: false, reason: "Connect your Twitch account to send chat messages." });
    expect(t.published.state.at(-1)).toMatchObject({ canSendTyped: false, reason: "Connect your Twitch account to send chat messages." });

    t.stop();
    const before = t.published.log.length;
    t.say("m9", "after stop");
    t.setState({ canSendTyped: true });
    await settle();
    expect(t.published.log).toHaveLength(before);
    expect(t.published.state.at(-1)).toMatchObject({ canSendTyped: false });
  });

  it("answers the methods: whole log in the newest lines that fit, the state as it is, and typed messages only", async () => {
    const t = setup({ maxBytes: 900 });
    for (let i = 1; i <= 8; i++) t.say(`m${i}`, `message number ${i}`, display("#00FF00"));
    const handlers = createChatHandlers(t.chat, t.feed);

    const log = await handlers["chat.getLog"]({});
    expect(log.limit).toBe(50);
    expect(log.entries.length).toBeGreaterThan(0);
    expect(log.entries.length).toBeLessThan(8);
    expect(log.entries.at(-1)!.key).toBe("m:m8");
    expect(t.feed.logSnapshot()).toEqual({ replace: true, entries: log.entries });
    expect(newestThatFit(["a", "b", "c"], 8)).toEqual(["b", "c"]);

    expect(await handlers["chat.getState"]({})).toEqual(t.chat.state());
    expect(await handlers["chat.retryBot"]({})).toEqual(t.chat.state());
    expect(t.retried()).toBe(1);
    expect(await handlers["chat.send"]({ text: "hello chat" })).toMatchObject({ ok: true });
    await handlers["chat.send"]({ text: "a reply", replyTo: "m3" });
    expect(t.sent).toEqual([
      { text: "hello chat", kind: "typed", replyTo: null },
      { text: "a reply", kind: "typed", replyTo: "m3" },
    ]);
  });
});

describe("chat panel feed: first messages (gap fixes 2026-12-22)", () => {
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
    t.stop();
  });
});
