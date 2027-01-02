import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEventBus, startRun } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createScheduler } from "../scheduler/index.js";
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
  return { ...h, room, bus, chat };
}

describe("chat: the notice that the bot could not send ends when its reason does (owner, 2026-12-22)", () => {
  const FOLLOWERS = `${BOT_FALLBACK_NOTICE} Twitch did not post its message because the chat is in followers-only mode. Making the bot account a moderator or VIP in your channel usually avoids this.`;

  async function setAside() {
    const t = await setup({ bot: true });
    const published: (string | null)[] = [];
    t.chat.subscribe((s) => published.push(s.notice));
    t.room.drop(botUser.id, "followers_only_mode");
    expect(await t.chat.send({ text: "Thanks for the follow!", kind: "automatic" })).toMatchObject({ ok: true, from: "broadcaster", fellBack: true });
    expect(t.chat.state()).toMatchObject({ notice: FOLLOWERS, canRetryBot: true, automaticFrom: "broadcaster" });
    expect(t.chat.health()).toMatchObject({ state: "degraded" });
    return { ...t, published };
  }

  it("goes, and is published, when the time the bot is set aside ends, even with nothing sent", async () => {
    const { chat, time, published } = await setAside();
    await time.advance(BOT_RETRY_MS - 1_000);
    expect(chat.state().notice).toBe(FOLLOWERS);
    await time.advance(1_000);
    expect(chat.state()).toMatchObject({ notice: null, canRetryBot: false, automaticFrom: "bot" });
    expect(published.at(-1)).toBeNull();
    expect(chat.health()).toEqual({ state: "ok", reason: "Automatic chat messages are sent from your bot account, BonesyBot." });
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

  it("goes when the bot's own chat message shows it as a VIP", async () => {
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
});

describe("chat: Cover swear words (S-34, O-23)", () => {
  const coverAutomatic = (text: string): string => text.replaceAll("darn", "****");

  it("knows its covered message when chat brings it back", async () => {
    const { chat, room } = await setup({ coverAutomatic });
    const early: boolean[] = [];
    room.onPost = (m) => early.push(chat.isOwnMessage(m.messageId, { userId: m.senderId, text: m.text }));
    await chat.send({ text: "darn good", kind: "automatic" });
    expect(early).toEqual([true]);
  });
});

describe("chat: own messages", () => {
  it("skips the messages past the 20 that may wait to be sent", async () => {
    const { chat, room, time } = await setup({ bot: true });
    const sends = Array.from({ length: MAX_WAITING + 3 }, (_, i) => chat.send({ text: `reply ${i}`, kind: "automatic" }));
    expect(chat.state().waiting).toBe(MAX_WAITING);
    await time.advance(60_000);
    expect((await Promise.all(sends)).slice(MAX_WAITING)).toEqual(Array(3).fill(expect.objectContaining({ ok: false, code: "busy" })));
    expect(room.posted).toHaveLength(MAX_WAITING);
    expect(chat.state().waiting).toBe(0);
  });

  it("leaves a second between the bot's messages, as Twitch drops those that come faster", async () => {
    const { chat, room, time } = await setup({ bot: true });
    const sends = ["one", "two", "three"].map((text) => chat.send({ text, kind: "automatic" }));
    await time.advance(5_000);
    await Promise.all(sends);
    expect(room.posted.map((m) => m.text)).toEqual(["one", "two", "three"]);
    const [first, second, third] = room.posted.map((m) => m.at);
    expect(Math.min(second! - first!, third! - second!)).toBeGreaterThan(1_000);
  });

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
      expect(await chat.send({ text, kind: "automatic", as: "streamer" }), text).toMatchObject({ ok: false, code: "invalid" });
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
  async function setupAction() {
    const h = await setup({ bot: true });
    const previews: ChatTestMessage[] = [];
    const scheduler = createScheduler({ clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
    const registry = createActionRegistry();
    registry.register(createChatSendAction(h.chat, { onTestMessage: (m) => previews.push(m), requestPlay: scheduler.request }));
    const run = (how: { test: boolean; replay?: boolean }) =>
      startRun(
        { registry, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, random: () => 0 },
        {
          runId: "run-1",
          tree: { type: "action", action: "chat.send", params: { text: "Rolled a {roll}, {user}!", replyToTrigger: true } },
          event: { id: "e1", type: "chat.command", timestamp: 0, source: "twitch", payload: { messageId: "viewer-42", command: "dice" } },
          rule: { id: "rule-1", name: "Dice", kind: "command" },
          variables: { user: "Sam", roll: "6" },
          ...how,
        },
      ).done;
    return { ...h, previews, scheduler, run };
  }

  it("answers the viewer's own message, in the Chat messages line and not behind the sounds, and says why when Twitch drops it", async () => {
    const h = await setupAction();
    expect(await h.run({ test: false })).toMatchObject({ status: "completed", failures: [] });
    expect(h.room.posted).toEqual([expect.objectContaining({ text: "Rolled a 6, Sam!", senderId: botUser.id, replyTo: "viewer-42" })]);
    expect(h.scheduler.state().lanes.find((l) => l.id === "chat")?.recent).toEqual([expect.objectContaining({ label: "Dice · chat", outcome: "played" })]);

    h.room.drop(botUser.id, "msg_duplicate");
    await h.time.advance(SEND_LIMITS.bot.gapMs); // the bot's queue keeps a gap between messages
    expect((await h.run({ test: false })).failures).toEqual([
      expect.objectContaining({ action: "chat.send", reason: "Twitch did not post the message because the same message was sent moments ago." }),
    ]);
  });

  it("is only shown to the streamer by a test, and neither sent nor shown again by a replay", async () => {
    const h = await setupAction();
    await h.run({ test: true });
    const shown = [{ ruleId: "rule-1", runId: "run-1", parts: ["Rolled a 6, Sam!"], from: "bot", replyTo: "viewer-42" }];
    expect([h.room.posted, h.previews]).toEqual([[], shown]);
    expect(await h.run({ test: true, replay: true })).toMatchObject({ status: "completed", steps: [{ note: "Replay: not sent to chat again." }] });
    expect([h.room.posted, h.previews]).toEqual([[], shown]);
  });
});
