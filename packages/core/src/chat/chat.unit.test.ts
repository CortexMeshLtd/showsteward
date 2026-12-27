import { eventCatalogue, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEventBus, startRun, type ActionNode } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createScheduler, type Scheduler } from "../scheduler/index.js";
import { createTwitchHarness, type FakeUser, type TwitchHarness } from "../twitch-fake/index.js";
import { createChatSendAction, type ChatTestMessage } from "./action.js";
import { BOT_FALLBACK_NOTICE, BOT_RETRY_MS, createChat } from "./chat.js";
import { installFakeChat } from "./fake-chat.js";
import { MAX_WAITING, SEND_LIMITS } from "./queue.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };
const botUser: FakeUser = { id: "2002", login: "bonesybot", displayName: "BonesyBot" };

async function signInBot(h: TwitchHarness, user: FakeUser): Promise<void> {
  const started = await h.auth.signIn("bot");
  h.twitch.approve(started.userCode, user);
  await h.time.advance(5_000);
  const outcome = await started.done;
  if (!outcome.ok) throw new Error(outcome.message);
}

async function setup(options: { bot?: boolean; coverAutomatic?: (text: string) => string } = {}) {
  const h = await createTwitchHarness();
  const room = installFakeChat(h.twitch, h.time.clock);
  await h.signIn(streamer);
  if (options.bot) await signInBot(h, botUser);
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const bus = createEventBus({ clock: h.time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const chat = createChat({
    auth: h.auth,
    helix,
    bus,
    clock: h.time.clock,
    schedule: h.time.schedule,
    logger: silentLogger,
    ...(options.coverAutomatic ? { coverAutomatic: options.coverAutomatic } : {}),
  });
  chat.start();
  const senders = (): string[] => room.posted.map((m) => m.senderId);
  return { ...h, room, bus, chat, senders };
}

describe("chat: another channel signs in", () => {
  it("keeps nothing of the last channel's chat, and keeps it through a renewed sign-in", async () => {
    const { chat, bus, signIn } = await setup();
    bus.publish({
      type: "chat.message",
      source: "twitch",
      payload: { messageId: "m1", user: { id: "9", login: "sam", displayName: "Sam", roles: [] }, text: "hi", fromShowSteward: false },
    });
    await signIn(streamer, [], undefined, true);
    expect(chat.log.state().entries).toHaveLength(1);
    await signIn({ id: "1002", login: "other", displayName: "Other" }, [], undefined, true);
    expect(chat.log.state().entries).toEqual([]);
  });
});

describe("chat: which account sends", () => {
  it("sends typed messages from the streamer, and automatic ones from the bot when one is connected", async () => {
    const solo = await setup();
    expect(solo.chat.state()).toMatchObject({ canSendTyped: true, automaticFrom: "broadcaster", notice: null });
    expect(await solo.chat.send({ text: "!commands list", kind: "automatic" })).toMatchObject({ ok: true, from: "broadcaster", fellBack: false });
    expect(solo.room.posted[0]).toMatchObject({ senderId: streamer.id, broadcasterId: streamer.id });

    const { chat, senders } = await setup({ bot: true });
    expect(chat.state()).toMatchObject({ automaticFrom: "bot", notice: null });
    expect(await chat.send({ text: "Thanks for the follow!", kind: "automatic" })).toMatchObject({ ok: true, from: "bot" });
    expect(await chat.send({ text: "hello chat", kind: "typed" })).toMatchObject({ ok: true, from: "broadcaster" });
    expect(senders()).toEqual([botUser.id, streamer.id]);
    expect(chat.health()).toEqual({ state: "ok", reason: "Automatic chat messages are sent from your bot account, BonesyBot." });
  });

  it("falls back to the streamer's account once when the bot cannot send, says so, and tries the bot again later", async () => {
    const { chat, room, senders, time } = await setup({ bot: true });
    room.drop(botUser.id, "user_timed_out");

    const result = await chat.send({ text: "Raid incoming!", kind: "automatic" });
    expect(result).toMatchObject({ ok: true, from: "broadcaster", fellBack: true });
    expect(room.attempts.map((a) => a.senderId)).toEqual([botUser.id, streamer.id]); // one bot try, one fallback
    expect(chat.state().notice).toBe(`${BOT_FALLBACK_NOTICE} Twitch did not post its message because the account is timed out in this channel.`);
    expect(chat.health()).toMatchObject({ state: "degraded" });

    // While set aside, automatic messages go straight from the streamer's account.
    await chat.send({ text: "second", kind: "automatic" });
    expect(room.attempts.filter((a) => a.senderId === botUser.id)).toHaveLength(1);

    // A while later the bot is tried again; when it works, the notice goes.
    room.allow(botUser.id);
    await time.advance(BOT_RETRY_MS);
    expect(chat.state().automaticFrom).toBe("bot");
    expect(await chat.send({ text: "third", kind: "automatic" })).toMatchObject({ ok: true, from: "bot", fellBack: false });
    expect(chat.state().notice).toBeNull();
    expect(senders()).toEqual([streamer.id, streamer.id, botUser.id]);

    // Typed messages never fall back or go from the bot: a drop is reported as it is.
    room.drop(streamer.id, "followers_only_mode");
    expect(await chat.send({ text: "typed", kind: "typed" })).toMatchObject({ ok: false, code: "dropped", from: "broadcaster" });
  });

  it("falls back when the bot's sign-in has ended, and says the bot needs connecting again", async () => {
    const { chat, twitch, senders, time } = await setup({ bot: true });
    twitch.revokeUser(botUser.id);
    expect(await chat.send({ text: "Welcome!", kind: "automatic" })).toMatchObject({ ok: true, from: "broadcaster", fellBack: true });
    await time.settle();
    expect(senders()).toEqual([streamer.id]);
    expect(chat.state()).toMatchObject({ automaticFrom: "broadcaster" });
    expect(chat.state().notice).toContain(BOT_FALLBACK_NOTICE);
    expect(chat.state().notice).toContain("Connect the bot account again");
    expect(chat.state().canRetryBot).toBe(false);
  });
});

describe("chat: the notice that the bot could not send ends when its reason does (owner, 2026-12-22)", () => {
  const FOLLOWERS = `${BOT_FALLBACK_NOTICE} Twitch did not post its message because the chat is in followers-only mode. Making the bot account a moderator or VIP in your channel usually avoids this.`;
  const modes = { slowSeconds: null, followersMinutes: null, subscribersOnly: false, emotesOnly: false, uniqueChat: false };

  async function setAside() {
    const t = await setup({ bot: true });
    const published: (string | null)[] = [];
    t.chat.subscribe((s) => published.push(s.notice));
    t.room.drop(botUser.id, "followers_only_mode");
    expect(await t.chat.send({ text: "Thanks for the follow!", kind: "automatic" })).toMatchObject({ ok: true, from: "broadcaster", fellBack: true });
    expect(t.chat.state()).toMatchObject({ notice: FOLLOWERS, canRetryBot: true, automaticFrom: "broadcaster" });
    return { ...t, published };
  }

  it("goes, and is published, when the time the bot is set aside ends, even with nothing sent", async () => {
    const { chat, time, published } = await setAside();
    await time.advance(BOT_RETRY_MS - 1_000);
    expect(chat.state().notice).toBe(FOLLOWERS);
    await time.advance(1_000);
    expect(chat.state()).toMatchObject({ notice: null, canRetryBot: false, automaticFrom: "bot" });
    expect(published.at(-1)).toBeNull();
    expect(chat.health()).toMatchObject({ state: "ok" });
  });

  it("goes at once with Try the bot again, and comes back with Twitch's new reason when the bot fails again", async () => {
    const { chat, room, senders, published, time } = await setAside();
    // Each account paces its messages: let the time pass while one is sent.
    const sent = async (text: string) => {
      const result = chat.send({ text, kind: "automatic" });
      await time.advance(5_000);
      return result;
    };
    room.drop(botUser.id, "emote_only_mode");
    expect(chat.retryBot()).toMatchObject({ notice: null, canRetryBot: false, automaticFrom: "bot" });
    expect(published.at(-1)).toBeNull();

    expect(await sent("next one")).toMatchObject({ ok: true, from: "broadcaster", fellBack: true });
    expect(room.attempts.map((a) => a.senderId)).toEqual([botUser.id, streamer.id, botUser.id, streamer.id]);
    expect(chat.state().notice).toBe(
      `${BOT_FALLBACK_NOTICE} Twitch did not post its message because the chat is in emote-only mode. Making the bot account a moderator or VIP in your channel usually avoids this.`,
    );

    room.allow(botUser.id);
    chat.retryBot();
    expect(await sent("works now")).toMatchObject({ ok: true, from: "bot", fellBack: false });
    expect(senders()).toEqual([streamer.id, streamer.id, botUser.id]);
    expect(chat.state().notice).toBeNull();
  });

  it("goes when Twitch says the bot became a moderator, or its own chat message shows it as one or a VIP", async () => {
    const first = await setAside();
    first.chat.moderatorAdded("9999");
    expect(first.chat.state().notice).toBe(FOLLOWERS);
    first.chat.moderatorAdded(botUser.id);
    expect(first.chat.state()).toMatchObject({ notice: null, automaticFrom: "bot" });

    for (const [roles, gone] of [
      [["subscriber"], false],
      [["vip"], true],
    ] as const) {
      const { chat, bus } = await setAside();
      bus.publish({
        type: "chat.message",
        source: "twitch",
        payload: {
          messageId: `b-${roles[0]}`,
          user: { id: botUser.id, login: botUser.login, displayName: botUser.displayName, roles: [...roles] },
          text: "hi",
          fromShowSteward: false,
        },
      });
      expect(chat.state().notice).toBe(gone ? null : FOLLOWERS);
    }
  });

  it("goes when the chat mode it names is switched off, and stays while that mode is on", async () => {
    const { chat } = await setAside();
    chat.modesChanged(null);
    chat.modesChanged({ ...modes, followersMinutes: 10 });
    chat.modesChanged({ ...modes, followersMinutes: 0, emotesOnly: true });
    expect(chat.state().notice).toBe(FOLLOWERS);
    chat.modesChanged({ ...modes, emotesOnly: true });
    expect(chat.state()).toMatchObject({ notice: null, automaticFrom: "bot" });

    // A reason that is not a chat mode is not ended by one.
    const timedOut = await setup({ bot: true });
    timedOut.room.drop(botUser.id, "user_timed_out");
    await timedOut.chat.send({ text: "hello", kind: "automatic" });
    timedOut.chat.modesChanged(modes);
    expect(timedOut.chat.state().notice).toContain("timed out");
  });

  it("waits for the end of the time again after chat is stopped and started, and stops waiting when it stops", async () => {
    const { chat, time, published } = await setAside();
    chat.stop();
    chat.start();
    expect(published.at(-1)).toBe(FOLLOWERS);
    await time.advance(BOT_RETRY_MS);
    expect(published.at(-1)).toBeNull();

    // Stopped while set aside: nothing is waited for, and nothing is published after it stopped.
    const other = await setAside();
    other.chat.stop();
    const count = other.published.length;
    await other.time.advance(BOT_RETRY_MS);
    expect(other.published).toHaveLength(count);
  });
});

describe("chat: what Twitch says back", () => {
  it("reports a dropped message in plain words, splits long messages on word boundaries and refuses ones too long to split", async () => {
    const { chat, room } = await setup();
    room.drop(streamer.id, "slow_mode", "Your message was not sent because the room is in slow mode.");
    expect(await chat.send({ text: "hi", kind: "typed" })).toEqual({
      ok: false,
      code: "dropped",
      reason: "Twitch did not post the message because the chat is in slow mode.",
      from: "broadcaster",
      dropCode: "slow_mode",
      messageIds: [],
    });
    room.allow(streamer.id);

    const words = Array.from({ length: 120 }, (_, i) => `word${i}`).join(" "); // about 800 characters
    const result = await chat.send({ text: words, kind: "automatic" });
    expect(result).toMatchObject({ ok: true });
    const parts = room.posted.map((m) => m.text);
    expect(parts).toHaveLength(2);
    expect(parts.every((p) => p.length <= 500 && !p.startsWith(" ") && !p.endsWith(" "))).toBe(true);
    expect(parts.join(" ")).toBe(words); // cut between words, nothing lost

    const tooLong = await chat.send({ text: "x ".repeat(800), kind: "automatic" });
    expect(tooLong).toMatchObject({ ok: false, code: "invalid", reason: expect.stringContaining("too long for Twitch chat") as unknown });
    expect(room.posted).toHaveLength(2);
  });

  it("replies to a message, and sends a reply to a message that has gone as a plain message", async () => {
    const { chat, room } = await setup();
    await chat.send({ text: "!dice", kind: "automatic", replyTo: "viewer-abc" });
    await chat.send({ text: "late answer", kind: "automatic", replyTo: "deleted-one" });
    expect(room.posted.map((m) => m.replyTo)).toEqual(["viewer-abc", null]);
  });
});

describe("chat: Cover swear words (S-34, O-23)", () => {
  const coverAutomatic = (text: string): string => text.replaceAll("darn", "****");

  it("covers a message ShowSteward sends by itself, from either account, and never one the streamer typed", async () => {
    for (const bot of [false, true]) {
      const { chat, room } = await setup({ bot, coverAutomatic });
      await chat.send({ text: "darn good, Sam", kind: "automatic" });
      await chat.send({ text: "darn good as you", kind: "automatic", as: "streamer" });
      await chat.send({ text: "darn good, I said", kind: "typed" });
      expect(room.posted.map((m) => m.text).sort()).toEqual(["**** good as you", "**** good, Sam", "darn good, I said"]);
      expect(room.posted.find((m) => m.text.startsWith("darn"))?.senderId).toBe(streamer.id);
    }
  });

  it("shows the same words for a test run as it would send, and knows its covered message when chat brings it back", async () => {
    const { chat, room } = await setup({ coverAutomatic });
    expect(chat.preview("darn good", "automatic")).toMatchObject({ ok: true, parts: ["**** good"] });
    expect(chat.preview("darn good", "typed")).toMatchObject({ ok: true, parts: ["darn good"] });
    const early: boolean[] = [];
    room.onPost = (m) => early.push(chat.isOwnMessage(m.messageId, { userId: m.senderId, text: m.text }));
    await chat.send({ text: "darn good", kind: "automatic" });
    expect(early).toEqual([true]);
    const notes: string[] = [];
    const tested: ChatTestMessage[] = [];
    const action = createChatSendAction(chat, { onTestMessage: (m) => tested.push(m) });
    const context = {
      test: true,
      render: (t: string) => t,
      note: (n: string) => notes.push(n),
      rule: { id: "r", name: "r" },
      runId: "1",
      event: { type: "x" },
    };
    await action.run({ text: "darn good", replyToTrigger: false }, { ...context, logger: silentLogger } as unknown as Parameters<typeof action.run>[1]);
    expect(tested[0]?.parts).toEqual(["**** good"]);
    expect(notes).toEqual(['Test run: shown in the chat log only: "**** good"']);
  });
});

describe("chat: outgoing queue", () => {
  it("paces a burst within the bot's chat limit and skips messages past the queue's limit", async () => {
    const { chat, room, time } = await setup({ bot: true });
    const start = time.clock.now().getTime();
    const sends = Array.from({ length: MAX_WAITING + 3 }, (_, i) => chat.send({ text: `reply ${i}`, kind: "automatic" }));
    expect(chat.state().waiting).toBe(MAX_WAITING);

    await time.advance(60_000);
    const results = await Promise.all(sends);
    expect(results.filter((r) => r.ok)).toHaveLength(MAX_WAITING);
    expect(results.slice(MAX_WAITING)).toEqual(Array(3).fill(expect.objectContaining({ ok: false, code: "busy" })));

    const times = room.posted.map((m) => m.at - start);
    expect(room.posted.map((m) => m.text)).toEqual(Array.from({ length: MAX_WAITING }, (_, i) => `reply ${i}`)); // in order
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(SEND_LIMITS.bot.gapMs);
    for (const t of times) expect(times.filter((u) => u >= t && u < t + 30_000).length).toBeLessThanOrEqual(SEND_LIMITS.bot.max);
    expect(chat.state().waiting).toBe(0);
  });
});

describe("chat: own messages", () => {
  it("recognises its own messages by id, also when chat delivers them before Twitch answers the send", async () => {
    const { chat, room } = await setup();
    const seenEarly: boolean[] = [];
    room.onPost = (m) => seenEarly.push(chat.isOwnMessage(m.messageId, { userId: m.senderId, text: m.text }));
    const result = await chat.send({ text: "Thanks   for the raid!", kind: "automatic" });
    expect(seenEarly).toEqual([true]);
    expect(result.ok && chat.isOwnMessage(result.messageIds[0]!)).toBe(true);
    expect(chat.isOwnMessage("someone-else")).toBe(false);
    expect(chat.isOwnMessage("another", { userId: streamer.id, text: "Thanks for the raid!" })).toBe(false); // no send in flight
  });

  it("keeps an automatic message from the streamer's own account its own: never a command, never from the bot", async () => {
    const { chat, room, senders } = await setup({ bot: true });
    const early: boolean[] = [];
    room.onPost = (m) => early.push(chat.isOwnMessage(m.messageId, { userId: m.senderId, text: m.text }));
    expect(await chat.send({ text: "!panic now", kind: "automatic", as: "streamer" })).toMatchObject({ ok: true, from: "broadcaster" });
    expect(senders()).toEqual([streamer.id]);
    expect(early).toEqual([true]);
    expect(await chat.send({ text: "/ban somebody", kind: "automatic", as: "streamer" })).toMatchObject({ ok: false, code: "invalid" });
  });

  it("says it does not know when Twitch gives no answer, and still knows the message should it turn up in chat", async () => {
    const { chat, room, time } = await setup();
    room.refuse(streamer.id, 503);
    expect(await chat.send({ text: "!hello", kind: "automatic", typed: "!hello" })).toMatchObject({
      ok: false,
      code: "unavailable",
      reason: expect.stringContaining("cannot tell whether the message was posted") as unknown,
    });
    expect(chat.isOwnMessage("late-1", { userId: streamer.id, text: "!hello" })).toBe(true);
    expect(chat.isOwnMessage("late-2", { userId: streamer.id, text: "!hello" })).toBe(false); // once only
    await chat.send({ text: "!again", kind: "automatic", typed: "!again" });
    await time.advance(61_000);
    expect(chat.isOwnMessage("late-3", { userId: streamer.id, text: "!again" })).toBe(false);
  });

  it("marks only automatic messages as its own, so a command the streamer types in ShowSteward still runs, and shows a typed line once", async () => {
    const { chat, room, bus } = await setup();
    const seenEarly: boolean[] = [];
    room.onPost = (m) => seenEarly.push(chat.isOwnMessage(m.messageId, { userId: m.senderId, text: m.text }));
    const typed = await chat.send({ text: "!discord", kind: "typed" });
    const automatic = await chat.send({ text: "!lurk", kind: "automatic" });
    expect(seenEarly).toEqual([false, true]);
    expect(typed.ok && chat.isOwnMessage(typed.messageIds[0]!)).toBe(false);
    expect(automatic.ok && chat.isOwnMessage(automatic.messageIds[0]!)).toBe(true);

    // The typed line comes back from chat (not marked as ShowSteward's own) and joins its entry.
    const echo = room.posted[0]!;
    bus.publish({
      type: "chat.message",
      source: "twitch",
      payload: {
        messageId: echo.messageId,
        user: { id: streamer.id, login: streamer.login, displayName: streamer.displayName, roles: ["broadcaster"] },
        text: echo.text,
        fromShowSteward: false,
      },
    });
    expect(chat.log.state().entries.filter((e) => e.text === "!discord")).toEqual([
      expect.objectContaining({ typedInApp: true, fromShowSteward: true, status: "delivered" }),
    ]);
  });
});

describe("chat: a viewer's words are never a command to another bot", () => {
  it('sends a "!" a viewer\'s words put first as a letter that looks the same, on every part, also behind what nobody sees', async () => {
    const { chat, room } = await setup();
    const blanks = ["", "\u200B", "\u3164", "\u115F", "\uFFA0", "\u2800", "\u034F", "\uFE0F", "\u{E0020}", "\u{1D159}"];
    for (const blank of blanks) await chat.send({ text: `${blank}!ban sam`, kind: "automatic", typed: "{message}" });
    await chat.send({ text: "\uFF01ban sam", kind: "automatic", typed: "{message}" });
    // No line of the streamer's to go by: nothing is taken for theirs.
    await chat.send({ text: "!ban sam", kind: "automatic" });
    const sent = room.posted.map((m) => m.text);
    expect(sent).toHaveLength(blanks.length + 2);
    for (const text of sent) {
      expect(text).toContain("\u01C3ban sam");
      expect(text.normalize("NFKC")).not.toContain("!");
    }
    room.posted.length = 0;
    await chat.send({ text: `${"word ".repeat(99)}hi !ban sam`, kind: "automatic", typed: "word {message}" });
    expect(room.posted.map((m) => m.text.slice(0, 4))).toEqual(["word", "\u01C3ban"]);
  });

  it("sends a command the streamer typed as it is, but not one a viewer finishes", async () => {
    const { chat, room } = await setup();
    await chat.send({ text: "!so sam", kind: "automatic", typed: "!so {user}" });
    await chat.send({ text: "!ban sam", kind: "automatic", typed: "!{message}" });
    await chat.send({ text: "!drop", kind: "typed" });
    expect(room.posted.map((m) => m.text)).toEqual(["!so sam", "\u01C3ban sam", "!drop"]);
    expect(chat.preview("!so sam", "automatic", "!so {user}")).toMatchObject({ parts: ["!so sam"] });
    expect(chat.preview("!so sam", "automatic", "{message}")).toMatchObject({ parts: ["\u01C3so sam"] });
  });

  it("knows / and . behind the letters that are drawn as nothing", async () => {
    const { chat, room } = await setup();
    for (const blank of ["\u3164", "\u115F", "\u1160", "\uFFA0", "\u2800"])
      expect(await chat.send({ text: `${blank}/ban sam`, kind: "automatic", typed: "/ban sam" })).toMatchObject({ ok: false, code: "invalid" });
    expect(room.posted).toEqual([]);
  });
});

describe("chat: never a Twitch chat command", () => {
  it("refuses an automatic message any part of which starts with / or ., from any route, but sends what the streamer types", async () => {
    const h = await setup();
    const { chat, room } = h;
    // A reply that fills to more than 500 characters: its second part would start with the viewer's "/timeout".
    const long = `${"word ".repeat(99)}hi /timeout victim 600`;
    for (const text of [long, "/ban somebody", "  .timeout somebody 600", "​/ban somebody"]) {
      expect(await chat.send({ text, kind: "automatic" }), text).toMatchObject({
        ok: false,
        code: "invalid",
        reason: expect.stringContaining("/ or .") as unknown,
      });
    }
    expect(chat.preview(long, "automatic")).toMatchObject({ ok: false });

    // The plain chat.send rule action, filled from a cheer's message.
    const registry = createActionRegistry();
    registry.register(createChatSendAction(chat));
    const report = await startRun(
      { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
      {
        runId: "run-1",
        tree: { type: "action", action: "chat.send", params: { text: "{message}" } },
        event: { id: "e1", type: "twitch.cheer", timestamp: 0, source: "twitch", payload: { message: "/ban somebody" } },
        rule: { id: "rule-1", name: "Cheer", kind: "alert" },
        test: false,
        variables: { message: "/ban somebody" },
      },
    ).done;
    expect(report.failures).toEqual([expect.objectContaining({ action: "chat.send", reason: expect.stringContaining("/ or .") as unknown })]);
    expect(room.attempts).toEqual([]);

    expect(await chat.send({ text: "/me waves", kind: "typed" })).toMatchObject({ ok: true });
    expect(room.posted.map((m) => m.text)).toEqual(["/me waves"]);
  });
});

describe("chat: the chat.send action", () => {
  const event = (payload: Record<string, unknown>): StreamEvent => ({ id: "e1", type: "chat.command", timestamp: 0, source: "twitch", payload });

  async function run(
    chat: Parameters<typeof createChatSendAction>[0],
    h: TwitchHarness,
    test: boolean,
    onTestMessage?: (m: ChatTestMessage) => void,
    scheduler?: Scheduler,
    replay = false,
  ) {
    const registry = createActionRegistry();
    registry.register(createChatSendAction(chat, { onTestMessage, ...(scheduler ? { requestPlay: scheduler.request } : {}) }));
    const tree: ActionNode = { type: "action", action: "chat.send", params: { text: "Rolled a {roll}, {user}!", replyToTrigger: true } };
    const handle = startRun(
      { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
      {
        runId: "run-1",
        tree,
        event: event({ messageId: "viewer-42", command: "dice" }),
        rule: { id: "rule-1", name: "Dice", kind: "command" },
        test,
        replay,
        variables: { user: "Sam", roll: "6" },
      },
    );
    return handle.done;
  }

  it("sends the rendered message as a reply from the bot in the Chat messages lane, and in a test run only puts it in the chat log", async () => {
    const h = await setup({ bot: true });
    const scheduler = createScheduler({ clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
    expect(await run(h.chat, h, false, undefined, scheduler)).toMatchObject({ status: "completed", failures: [] });
    expect(h.room.posted).toEqual([expect.objectContaining({ text: "Rolled a 6, Sam!", senderId: botUser.id, replyTo: "viewer-42" })]);
    expect(scheduler.state().lanes.find((l) => l.id === "chat")?.recent).toEqual([expect.objectContaining({ label: "Dice · chat", outcome: "played" })]);

    const previews: ChatTestMessage[] = [];
    const toLog = (m: ChatTestMessage) => {
      previews.push(m);
      h.chat.showTest(m.parts, m.from);
    };
    const tested = await run(h.chat, h, true, toLog, scheduler);
    expect(tested).toMatchObject({ status: "completed", test: true, steps: [{ note: 'Test run: shown in the chat log only: "Rolled a 6, Sam!"' }] });
    expect(h.room.posted).toHaveLength(1);
    expect(previews).toEqual([{ ruleId: "rule-1", runId: "run-1", parts: ["Rolled a 6, Sam!"], from: "bot", replyTo: "viewer-42" }]);
    expect(h.chat.log.state().entries.filter((e) => e.test)).toEqual([
      expect.objectContaining({ text: "Rolled a 6, Sam!", fromShowSteward: true, status: "delivered" }),
    ]);

    // A replay neither sends it again nor lists it.
    const replayed = await run(h.chat, h, true, toLog, scheduler, true);
    expect(replayed).toMatchObject({ status: "completed", steps: [{ note: "Replay: not sent to chat again." }] });
    expect(h.room.posted).toHaveLength(1);
    expect(previews).toHaveLength(1);

    // A failure is reported in plain words on the run.
    h.room.drop(botUser.id, "msg_duplicate");
    await h.time.advance(SEND_LIMITS.bot.gapMs); // the bot's queue keeps a gap between messages
    const failed = await run(h.chat, h, false);
    expect(failed.failures).toEqual([
      expect.objectContaining({ action: "chat.send", reason: "Twitch did not post the message because the same message was sent moments ago." }),
    ]);
  });

  it("checks its settings", () => {
    const action = createChatSendAction({ send: () => Promise.reject(new Error("unused")), preview: () => ({ ok: false, reason: "unused" }) });
    expect(action.parse({ text: "hi" })).toEqual({ text: "hi", replyToTrigger: false });
    expect(() => action.parse({ text: "  " })).toThrow(/write the chat message/);
    expect(() => action.parse({ text: "hi", replyToTrigger: "yes" })).toThrow(/true or false/);
  });
});
