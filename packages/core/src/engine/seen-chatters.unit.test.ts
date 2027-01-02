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
  return { bus, chat, user, seen, settings, welcomed, greeted, stop };
}

describe("first time in your chat", () => {
  it("notes a viewer's id and nothing else, and nobody from a test message", async () => {
    const run = await start(createMemoryFileSystem());
    run.chat(run.user("ann"), "hi");
    run.chat(run.user("cat"), "test", true);
    expect(await run.welcomed()).toEqual(["Welcome, ann!"]);
    await run.stop();
    expect(run.settings.get(seenChattersArea)).toEqual({ channels: [{ channel: CHANNEL, ids: ["id-ann"] }], stream: null });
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

  it("is counted for each channel on its own, and is everybody's again in a stream that began while ShowSteward was closed", async () => {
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
    await run.stop();

    const nextDay = await start(fs, { last: { ...tonight, since: 3_000 } });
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
