/**
 * "First time in your chat" end to end: chat on the bus -> the engine notes who chatted in the
 * seen-chatters list -> the check, across streams and a restart of ShowSteward.
 */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import { createActionRegistry } from "./actions.js";
import { createEventBus } from "./bus.js";
import { createEngine } from "./engine.js";
import { createFakeTime } from "./fake-time.js";
import { createRuleStore, rulesArea } from "./rule-store.js";
import type { RuleInput } from "./rules.js";
import { createSeenChatters, MAX_CHATTERS_PER_CHANNEL, seenChattersArea, type StreamKey } from "./seen-chatters.js";

const CHANNEL = "1000";
const BOT = "2000";

/** One run of ShowSteward over the same files. `stream`: what stream-status knows. */
async function start(fs: SettingsFileSystem, stream: { last: StreamKey | null; channel?: string } = { last: null }) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [rulesArea, seenChattersArea], fs });
  await settings.open();
  let n = 0;
  const rules = createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => `r${++n}` });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const said: { text: string; test: boolean }[] = [];
  const actions = createActionRegistry();
  actions.register<{ template: string }>({
    name: "chat.say",
    label: "Send a chat message",
    outsideEffects: true,
    parse: (p) => ({ template: String(p.template) }),
    run: (p, ctx) => void said.push({ text: ctx.render(p.template), test: ctx.test }),
  });
  // Saves wait for flush() here, as they would for the timer.
  const seen = createSeenChatters({
    settings,
    logger: silentLogger,
    channel: () => stream.channel ?? CHANNEL,
    lastStream: () => stream.last,
    botAccount: () => BOT,
    setTimer: () => () => undefined,
  });
  const engine = createEngine({ bus, rules, actions, clock: time.clock, schedule: time.schedule, logger: silentLogger, chatterRecord: seen });
  engine.start();
  if (rules.list().length === 0) {
    await rules.add({
      name: "Welcome",
      triggers: [{ event: "chat.message" }],
      conditions: [{ kind: "firstTimeChatter" }],
      actions: { type: "action", action: "chat.say", params: { template: "Welcome, {user}!" } },
    } as unknown as RuleInput);
    await rules.add({
      name: "Hello",
      triggers: [{ event: "chat.message" }],
      conditions: [{ kind: "firstChat" }],
      actions: { type: "action", action: "chat.say", params: { template: "Hello, {user}!" } },
    } as unknown as RuleInput);
  }
  const user = (name: string, id = `id-${name}`, roles: string[] = []) => ({ id, login: name, displayName: name, roles });
  const chat = (who: ReturnType<typeof user>, text: string, test = false) =>
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId: `m${++n}`, user: who, text, fromShowSteward: false } }, { test });
  const saying = async (word: string): Promise<string[]> => {
    await time.advance(0);
    return said.filter((s) => !s.test && s.text.startsWith(word)).map((s) => s.text);
  };
  const welcomed = (): Promise<string[]> => saying("Welcome");
  const greeted = (): Promise<string[]> => saying("Hello");
  const stop = async (): Promise<void> => {
    engine.stop();
    await seen.stop();
    await settings.flush();
  };
  return { bus, chat, user, said, seen, settings, welcomed, greeted, stop };
}

describe("first time in your chat", () => {
  it("welcomes a viewer the first time ShowSteward sees them and never again, not on the next stream nor after a restart; you and bots never count", async () => {
    const fs = createMemoryFileSystem();
    const first = await start(fs);
    const { chat, user } = first;
    chat(user("ann"), "hi"); // first sighting
    chat(user("ann"), "hi again"); // second sighting
    chat(user("me", CHANNEL, ["broadcaster"]), "hello chat"); // the streamer
    chat(user("mybot", BOT), "!socials"); // the streamer's bot account
    chat(user("Nightbot", "3000"), "Follow the channel!"); // a well-known chat bot
    first.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 0 } });
    chat(user("ann"), "new stream"); // still not new
    chat(user("bob"), "yo");
    expect(await first.welcomed()).toEqual(["Welcome, ann!", "Welcome, bob!"]);
    expect(first.seen.count()).toBe(2);
    // A test message from someone never seen passes, and is not noted.
    chat(user("cat"), "test", true);
    await first.welcomed();
    expect(first.said.filter((s) => s.test).map((s) => s.text)).toEqual(["Welcome, cat!", "Hello, cat!"]);
    await first.stop();
    // Ids only, nothing else.
    expect(first.settings.get(seenChattersArea)).toEqual({ channels: [{ channel: CHANNEL, ids: ["id-ann", "id-bob"] }], stream: null });

    // ShowSteward starts again over the same files.
    const second = await start(fs);
    second.chat(second.user("ann"), "back again");
    second.chat(second.user("cat"), "first real one");
    expect(await second.welcomed()).toEqual(["Welcome, cat!"]);
    await second.stop();
  });

  it("keeps at most its limit per channel, dropping who was seen longest ago, and forgets everyone on request", async () => {
    const fs = createMemoryFileSystem();
    const run = await start(fs);
    const ids = Array.from({ length: MAX_CHATTERS_PER_CHANNEL + 2 }, (_, i) => `v${i}`);
    // A saved list over the limit (and with a bad id) keeps the newest.
    await run.settings.set(seenChattersArea, { channels: [{ channel: CHANNEL, ids: [...ids, "not an id!"] }], stream: null });
    expect(run.seen.count()).toBe(MAX_CHATTERS_PER_CHANNEL);
    expect(run.seen.seen("v0")).toBe(false);
    expect(run.seen.seen("v2")).toBe(true);
    // Seeing v2 again makes it the newest, so a new viewer pushes out v3 instead.
    run.chat(run.user("v2", "v2"), "still here");
    run.chat(run.user("newcomer"), "hello");
    await run.welcomed();
    expect([run.seen.seen("v2"), run.seen.seen("v3"), run.seen.seen("id-newcomer")]).toEqual([true, false, true]);

    expect(await run.seen.forget()).toBe(MAX_CHATTERS_PER_CHANNEL);
    expect(run.settings.get(seenChattersArea)).toEqual({ channels: [], stream: null });
    // Nothing on the disk still names them, the backup included.
    expect([...fs.files].filter(([, text]) => text.includes('"v2"')).map(([file]) => file)).toEqual([]);
    run.chat(run.user("v2", "v2"), "hi");
    expect(await run.welcomed()).toEqual(["Welcome, newcomer!", "Welcome, v2!"]);

    // The disk refuses: not called forgotten, and everyone is new again all the same.
    await run.seen.flush();
    const remove = fs.remove.bind(fs);
    fs.remove = () => Promise.reject(new Error("locked"));
    await expect(run.seen.forget()).rejects.toMatchObject({ code: "write-failed" });
    expect(run.seen.count()).toBe(0);
    fs.remove = remove;
    await run.stop();
  });
});

describe("first message this stream", () => {
  const tonight: StreamKey = { channel: CHANNEL, since: 1_000 };
  const streamStarted = (run: Awaited<ReturnType<typeof start>>, newStream: boolean) =>
    run.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 0, newStream, late: false } });

  it("is still each viewer's first only, after ShowSteward restarts in the same stream (CORE2-5)", async () => {
    const fs = createMemoryFileSystem();
    const first = await start(fs, { last: tonight });
    first.chat(first.user("ann"), "hi");
    first.chat(first.user("ann"), "hi again");
    expect(await first.greeted()).toEqual(["Hello, ann!"]);
    await first.stop();
    expect(first.settings.get(seenChattersArea).stream).toEqual({ ...tonight, ids: ["id-ann"] });

    const second = await start(fs, { last: tonight });
    second.chat(second.user("ann"), "still here"); // before Twitch has said whether it is live
    streamStarted(second, false); // the stream dropped and came back
    second.chat(second.user("ann"), "and here");
    second.chat(second.user("bob"), "yo");
    expect(await second.greeted()).toEqual(["Hello, bob!"]);
    await second.stop();
  });

  it("is everybody's again in the next stream, on another channel, and once the list is forgotten", async () => {
    const fs = createMemoryFileSystem();
    const known = { last: tonight, channel: CHANNEL };
    const run = await start(fs, known);
    const hi = async (): Promise<number> => {
      run.chat(run.user("ann"), "hi");
      return (await run.greeted()).length;
    };
    expect([await hi(), await hi()]).toEqual([1, 1]);
    known.channel = "9000"; // another account signed in, which has had no stream yet
    expect([await hi(), await hi()]).toEqual([2, 2]);
    known.channel = CHANNEL;
    expect(await hi()).toBe(2);
    known.last = { ...tonight, since: 2_000 };
    streamStarted(run, true);
    expect([await hi(), await hi()]).toEqual([3, 3]);
    await run.seen.forget();
    expect(await hi()).toBe(4);
    await run.stop();

    const nextDay = await start(fs, { last: { ...tonight, since: 3_000 } }); // it began while ShowSteward was closed
    nextDay.chat(nextDay.user("ann"), "hi");
    expect(await nextDay.greeted()).toEqual(["Hello, ann!"]);
    await nextDay.stop();
  });

  it("loads a list from before streams were kept in it", () => {
    expect(seenChattersArea.parse({ channels: [{ channel: CHANNEL, ids: ["a", "b"] }] })).toEqual({
      channels: [{ channel: CHANNEL, ids: ["a", "b"] }],
      stream: null,
    });
    expect(seenChattersArea.parse({ channels: [], stream: { channel: CHANNEL, since: "x", ids: [] } }).stream).toBeNull();
  });
});
