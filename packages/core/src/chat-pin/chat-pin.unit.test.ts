/**
 * Pinning a chat message (D-30) with the real Helix client and sign-in against the fake Twitch.
 * Nothing reaches the network.
 */
import type { ChatPanelEntry, ChatPinState, StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_DELETION_EVENTS } from "../chat/index.js";
import { createEventBus, type ActionContext } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpResponse } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createChatPins } from "./index.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const answer = (status: number, body?: unknown): HttpResponse => ({
  status,
  headers: { "ratelimit-remaining": "799" },
  body: body === undefined ? "" : JSON.stringify(body),
});
const line = (id: string, over: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key: `m:${id}`,
  messageIds: [id],
  user: { id: "2002", login: "mossy_owl", displayName: "mossy_owl", roles: [] },
  text: `message ${id}`,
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

async function setup(features: Parameters<Awaited<ReturnType<typeof createTwitchHarness>>["signIn"]>[1] = ["moderation"]) {
  const h = await createTwitchHarness();
  await h.signIn(streamer, features);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const panel = new Map<string, ChatPanelEntry>(["m1", "m2", "m3"].map((id) => [id, line(id)]));
  panel.set("gone", line("gone", { deleted: true }));
  panel.set(
    "held",
    line("held", {
      held: { state: "held", reason: { kind: "automod", category: "Swearing" }, by: null, byYou: false, answering: null, tried: null, failure: null },
    }),
  );
  const bus = createEventBus({ clock: h.time.clock, logger: silentLogger });
  const calls: string[] = [];
  let putStatus = 204;
  h.twitch.route("PUT /helix/chat/pins", (_req, url) => (calls.push(`PUT ${url.searchParams.toString()}`), answer(putStatus)));
  h.twitch.route("DELETE /helix/chat/pins", (_req, url) => (calls.push(`DELETE ${url.searchParams.get("message_id")}`), answer(204)));
  const sentTexts: string[] = [];
  const sentAs: unknown[] = [];
  const chat = {
    preview: (text: string) => ({ ok: true, parts: [text], from: "broadcaster" }),
    send: (p: { text: string; kind: string; as?: string }) => (
      sentTexts.push(p.text),
      sentAs.push([p.kind, p.as]),
      Promise.resolve({ ok: true as const, messageIds: ["posted-1"], parts: 1 })
    ),
  };
  const pins = createChatPins({
    helix,
    auth: h.auth,
    chatPanel: { find: (id) => panel.get(id) ?? null },
    chat: chat as never,
    bus,
    clock: h.time.clock,
    logger: silentLogger,
  });
  const states: ChatPinState[] = [];
  pins.subscribe((s) => states.push(s));
  pins.start();
  return { ...h, pins, bus, calls, states, sentTexts, sentAs, panel, setPut: (s: number) => (putStatus = s) };
}

function context(event: StreamEvent, test = false): ActionContext & { notes: string[] } {
  const notes: string[] = [];
  return {
    runId: "r1",
    event,
    rule: { id: "rule-1", name: "Pin first-timers" },
    test,
    signal: new AbortController().signal,
    runSignal: new AbortController().signal,
    variables: {},
    render: (t: string) => t.replace("{user}", "mossy_owl"),
    sleep: () => Promise.resolve(true),
    sleepWith: () => Promise.resolve(true),
    now: () => 1_000,
    logger: silentLogger,
    chain: [],
    note: (t: string) => void notes.push(t),
    notes,
  } as unknown as ActionContext & { notes: string[] };
}

describe("pinning a chat message", () => {
  it("pins until unpinned or the stream ends, one at a time, replacing its own pin", async () => {
    const { pins, calls, states } = await setup();
    expect(await pins.pin("m1")).toEqual({ ok: true, done: "Pinned in chat for everyone" });
    // No duration_seconds: the pin lasts until it is unpinned or the stream ends.
    expect(calls).toEqual(["PUT broadcaster_id=1001&moderator_id=1001&message_id=m1"]);
    expect(pins.state().pinned).toMatchObject({ entry: { key: "m:m1" }, by: "you", rule: null });

    // Pinning another takes ShowSteward's own pin down first.
    expect((await Promise.all([pins.pin("m2"), pins.pin("m2")])).map((r) => r.ok)).toEqual([true, true]);
    expect(calls.slice(1)).toEqual(["DELETE m1", "PUT broadcaster_id=1001&moderator_id=1001&message_id=m2"]);
    expect(pins.state().pinned?.entry.key).toBe("m:m2");

    expect(await pins.unpin()).toEqual({ ok: true, done: "Unpinned" });
    expect(calls.at(-1)).toBe("DELETE m2");
    expect(pins.state().pinned).toBeNull();

    await pins.pin("m3");
    pins.streamEnded();
    expect(states.map((s) => s.pinned?.entry.key ?? null)).toEqual(["m:m1", null, "m:m2", null, "m:m3", null]);
  });

  it("refuses what is not in chat, says why Twitch refused, and drops the bar when the message is deleted", async () => {
    const { pins, bus, calls, setPut } = await setup();
    expect(await pins.pin("nowhere")).toMatchObject({ ok: false, reason: "That message is no longer in the chat panel." });
    expect(await pins.pin("gone")).toMatchObject({ ok: false, reason: "The message was deleted before Twitch could pin it." });
    expect(await pins.pin("held")).toMatchObject({ ok: false, reason: "AutoMod is holding that message, so it is not in chat." });
    expect(calls).toEqual([]);

    setPut(409);
    expect(await pins.pin("m1")).toEqual({
      ok: false,
      reason: "A message is already pinned in your chat. Unpin it on Twitch first, then try again.",
      feature: null,
    });
    expect(pins.state().pinned).toBeNull();

    setPut(204);
    await pins.pin("m1");
    bus.publish({ type: CHAT_DELETION_EVENTS.messageDeleted, source: "twitch", payload: { messageId: "m2" } });
    expect(pins.state().pinned).not.toBeNull();
    bus.publish({ type: CHAT_DELETION_EVENTS.messageDeleted, source: "twitch", payload: { messageId: "m1" } });
    expect(pins.state().pinned).toBeNull();
  });

  it("drops the bar when another channel signs in, whose chat the message is not pinned in", async () => {
    const { pins, signIn } = await setup();
    await pins.pin("m1");
    await signIn({ id: "1002", login: "other", displayName: "Other" }, ["moderation"], undefined, true);
    expect(pins.state().pinned).toBeNull();
  });

  it("asks for the moderation permission when it is missing", async () => {
    const { pins } = await setup(["chat-read"]);
    expect(await pins.pin("m1")).toMatchObject({ ok: false, feature: "moderation" });
  });

  it("pins the message that started a rule, or sends a new one and pins it, and only says so in a test run", async () => {
    const { pins, calls, sentTexts, sentAs } = await setup();
    const { action } = pins;
    expect(() => action.parse({ message: "new", text: "  " })).toThrow("Write the message to send and pin");
    expect(() => action.parse({ message: "other" })).toThrow();
    const chatEvent: StreamEvent = {
      id: "e1",
      type: "chat.message",
      source: "twitch",
      timestamp: 1_000,
      payload: { messageId: "first-time", user: { id: "3003", login: "new_viewer", displayName: "new_viewer", roles: [] }, text: "hi all, first time here" },
    };

    const tested = context(chatEvent, true);
    await action.run(action.parse({ message: "trigger" }), tested);
    expect(tested.notes).toEqual(["Test run: would pin the message that started the rule"]);
    expect(calls).toEqual([]);

    // The trigger is not in the chat panel yet: the event says who wrote it.
    await action.run(action.parse({ message: "trigger" }), context(chatEvent));
    expect(pins.state().pinned).toMatchObject({
      by: "rule",
      rule: "Pin first-timers",
      entry: { text: "hi all, first time here", user: { login: "new_viewer" } },
    });

    await action.run(action.parse({ message: "new", text: "Welcome {user}! Rules: be kind." }), context(chatEvent));
    expect(sentTexts).toEqual(["Welcome mossy_owl! Rules: be kind."]);
    // Never as if the streamer had typed it: a viewer's words in it must not run their commands.
    expect(sentAs).toEqual([["automatic", "streamer"]]);
    expect(calls.slice(-2)).toEqual(["DELETE first-time", "PUT broadcaster_id=1001&moderator_id=1001&message_id=posted-1"]);

    const follow = { ...chatEvent, type: "twitch.follow" } as StreamEvent;
    await expect(action.run(action.parse({ message: "trigger" }), context(follow))).rejects.toThrow(/Only a chat message or command/);
  });
});
