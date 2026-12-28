import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus, type EventBus } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createTwitchHarness } from "../twitch-fake/index.js";
import { createChat } from "./chat.js";
import { installFakeChat } from "./fake-chat.js";
import { CHAT_DELETION_EVENTS, createChatLog, type ChatLogChange } from "./log.js";

const viewer = (id: string, login: string) => ({ id, login, displayName: login, roles: [] });
const say = (bus: EventBus, messageId: string, user: ReturnType<typeof viewer>, text: string, fromShowSteward = false) =>
  bus.publish({ type: "chat.message", source: "twitch", payload: { messageId, user, text, fromShowSteward } });

describe("chat log", () => {
  it("keeps a bounded list of chat messages, marks ShowSteward's own, and applies deletions when they exist", () => {
    // A bus without a catalogue, so the deletion events the chat reader may add can be published here.
    const bus = createEventBus({ clock: { now: () => new Date(1_000) }, logger: silentLogger });
    const log = createChatLog({ limit: 3, isOwnMessage: (id) => id === "m-own" });
    bus.subscribe((event, meta) => log.receive(event, meta.test));
    const changes: ChatLogChange[] = [];
    log.subscribe((c) => changes.push(c));

    say(bus, "m1", viewer("10", "ann"), "hello");
    say(bus, "m2", viewer("11", "bob"), "hi");
    say(bus, "m-own", viewer("1001", "bonesy"), "Thanks for the follow!"); // the mapper missed it; the chat module knows
    say(bus, "m3", viewer("10", "ann"), "again");
    expect(log.state().entries.map((e) => [e.key, e.fromShowSteward, e.status])).toEqual([
      ["m:m2", false, "delivered"],
      ["m:m-own", true, "delivered"],
      ["m:m3", false, "delivered"],
    ]);
    expect(log.state().limit).toBe(3);

    bus.publish({ type: CHAT_DELETION_EVENTS.messageDeleted, source: "twitch", payload: { messageId: "m2" } });
    bus.publish({ type: CHAT_DELETION_EVENTS.userCleared, source: "twitch", payload: { userId: "10" } });
    expect(log.state().entries.map((e) => e.deleted)).toEqual([true, false, true]);
    bus.publish({ type: CHAT_DELETION_EVENTS.cleared, source: "twitch", payload: {} });
    expect(log.state().entries.every((e) => e.deleted)).toBe(true);
    expect(changes.at(-1)?.entries.map((e) => e.key)).toEqual(["m:m-own"]);
    // Entries handed out are copies, in a change and in the state. m-own is still in the list.
    changes.at(-1)!.entries[0]!.text = "changed";
    log.state().entries[0]!.text = "changed";
    expect(log.state().entries.some((e) => e.text === "changed")).toBe(false);
  });

  it("shows a typed message as pending, then sent, then in chat once, and a failed one with its reason", async () => {
    const h = await createTwitchHarness();
    const room = installFakeChat(h.twitch, h.time.clock);
    await h.signIn({ id: "1001", login: "bonesy", displayName: "Bonesy" });
    const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
    // The real catalogue has no deletion events yet: the log works without them.
    const bus = createEventBus({ clock: h.time.clock, logger: silentLogger, catalogue: eventCatalogue });
    const chat = createChat({ auth: h.auth, helix, bus, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger });
    chat.start();
    const statuses: string[] = [];
    chat.log.subscribe((c) => statuses.push(...c.entries.map((e) => e.status)));

    const sending = chat.send({ text: "hello  from the app", kind: "typed" });
    expect(chat.log.state().entries).toEqual([
      expect.objectContaining({
        text: "hello from the app",
        status: "pending",
        typedInApp: true,
        fromShowSteward: true,
        user: expect.objectContaining({ id: "1001" }) as unknown,
      }),
    ]);
    const result = await sending;
    expect(result.ok).toBe(true);
    // It comes back from chat, marked by the reader with isOwnMessage (false: typed words are the streamer's), and joins the same entry.
    const posted = room.posted[0]!;
    say(bus, posted.messageId, viewer("1001", "bonesy"), posted.text, chat.isOwnMessage(posted.messageId));
    expect(chat.log.state().entries).toHaveLength(1);
    expect(statuses).toEqual(["pending", "sent", "delivered"]);

    room.drop("1001", "user_warned");
    await chat.send({ text: "will not go", kind: "typed" });
    expect(chat.log.state().entries.at(-1)).toMatchObject({ status: "failed", failure: expect.stringContaining("warning") as unknown });
  });
  it("keeps a line AutoMod held until someone answers, and joins it to the message once it is allowed", () => {
    const bus = createEventBus({ clock: { now: () => new Date(1_000) }, logger: silentLogger });
    const log = createChatLog({ limit: 2 });
    bus.subscribe((event, meta) => log.receive(event, meta.test));
    const held = {
      state: "held",
      reason: { kind: "automod", category: "Bullying" },
      by: null,
      byYou: false,
      answering: null,
      tried: null,
      failure: null,
    } as const;
    log.addHeld({ messageId: "h1", user: viewer("12", "gecko"), text: "worst  builder lol", at: 900, held });
    log.addHeld({ messageId: "h1", user: viewer("12", "gecko"), text: "repeat", at: 900, held });
    say(bus, "m1", viewer("10", "ann"), "one");
    say(bus, "m2", viewer("11", "bob"), "two");
    say(bus, "m3", viewer("11", "bob"), "three");
    // Past the limit, ordinary lines go; the waiting held line stays.
    expect(log.state().entries.map((e) => e.key)).toEqual(["m:h1", "m:m3"]);
    // Clearing the viewer's lines leaves it: nobody else saw it.
    bus.publish({ type: CHAT_DELETION_EVENTS.userCleared, source: "twitch", payload: { userId: "12" } });
    expect(log.heldEntry("h1")).toMatchObject({ deleted: false, text: "worst  builder lol" });

    expect(log.updateHeld("m3", { state: "allowed" })).toBe(false);
    expect(log.updateHeld("h1", { state: "allowed", by: "PixelWarden" })).toBe(true);
    // Twitch posts it under an id of its own, with its spaces tidied: the same line, not a second one.
    say(bus, "posted-1", viewer("12", "gecko"), "worst builder lol");
    expect(log.state().entries.filter((e) => e.user?.id === "12")).toEqual([
      expect.objectContaining({
        key: "m:h1",
        messageIds: ["h1", "posted-1"],
        held: expect.objectContaining({ state: "allowed", by: "PixelWarden" }) as unknown,
      }),
    ]);
    // The same words again later are a new message.
    say(bus, "posted-2", viewer("12", "gecko"), "worst builder lol");
    expect(log.state().entries.at(-1)?.key).toBe("m:posted-2");
  });
});

describe("messages a chat filter caught (D-40)", () => {
  const caught = (messageId: string, at: number) =>
    ({
      messageId,
      at,
      userId: "10",
      name: "ann",
      filter: "links",
      site: "imgur.com",
      status: "deleting",
      reason: null,
      feature: null,
      timeoutSeconds: 0,
      timeoutUndone: false,
      letThrough: false,
    }) as const;

  it("keeps the line in its place, follows it, and forgets what it said after a day", () => {
    const log = createChatLog();
    const message = { user: viewer("10", "ann"), text: "see imgur.com/a" };
    log.addCaught({ ...message, caught: caught("m1", 1_000) });
    log.addCaught({ ...message, text: "again", caught: caught("m1", 1_000) });
    expect(log.state().entries).toHaveLength(1);
    log.updateCaught({ ...caught("m1", 1_000), status: "deleted" });
    expect(log.state().entries[0]).toMatchObject({ key: "m:m1", text: "see imgur.com/a", caught: { status: "deleted" } });
    log.forgetCaught(1_000);
    expect(log.state().entries[0]?.text).toBe("see imgur.com/a");
    log.forgetCaught(1_001);
    expect(log.state().entries[0]).toMatchObject({ text: "", caught: { name: "ann" } });
  });

  it("never push chat itself out, and go with the chat around them", () => {
    const bus = createEventBus({ clock: { now: () => new Date(1_000) }, logger: silentLogger });
    const log = createChatLog({ limit: 3 });
    bus.subscribe((event, meta) => log.receive(event, meta.test));
    say(bus, "a", viewer("10", "ann"), "one");
    for (let i = 0; i < 250; i++) log.addCaught({ user: viewer("11", "bob"), text: "x", caught: caught(`c${i}`, 1_000) });
    say(bus, "b", viewer("10", "ann"), "two");
    say(bus, "c", viewer("10", "ann"), "three");
    const keys = () => log.state().entries.map((e) => e.key);
    expect(keys()).toHaveLength(203);
    expect([keys()[0], keys()[1], keys().at(-1)]).toEqual(["m:a", "m:c50", "m:c"]);
    say(bus, "d", viewer("10", "ann"), "four");
    expect(keys()).toEqual(["m:b", "m:c", "m:d"]);
  });

  it("says who allowed a link, on that message only, and knows what a person let through AutoMod", () => {
    const bus = createEventBus({ clock: { now: () => new Date(1_000) }, logger: silentLogger });
    const log = createChatLog();
    bus.subscribe((event, meta) => log.receive(event, meta.test));
    log.linkAllowed("m1", "PixelWarden");
    say(bus, "m1", viewer("10", "ann"), "imgur.com/a");
    say(bus, "m2", viewer("10", "ann"), "thanks");
    expect(log.state().entries.map((e) => e.linkAllowedBy)).toEqual(["PixelWarden", undefined]);

    const held = { state: "allowed", reason: { kind: "automod", category: "swearing", level: 1 }, answering: null, failure: null } as never;
    log.addHeld({ messageId: "h1", user: viewer("11", "bob"), text: "imgur.com/b", at: 2_000, held });
    expect(log.allowedByHand("h1", "11", "imgur.com/b")).toBe(true);
    expect(log.allowedByHand("new-id", "11", "imgur.com/b")).toBe(true);
    expect(log.allowedByHand("new-id", "10", "imgur.com/b")).toBe(false);
  });
});

describe("chat log: event lines and pretend lines (gap fixes 2026-12-22)", () => {
  const setUp = () => {
    const bus = createEventBus({ clock: { now: () => new Date(2_000) }, logger: silentLogger });
    const log = createChatLog({ limit: 50 });
    bus.subscribe((event, meta) => log.receive(event, meta.test, meta.rehearsal === true));
    return { bus, log };
  };

  it("puts follows, subs, resubs with their message, gifts and raids in chat as event lines, out of the viewer's lines", () => {
    const { bus, log } = setUp();
    const ann = { id: "10", login: "ann", displayName: "Ann" };
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: ann } });
    bus.publish({ type: "twitch.sub", source: "twitch", payload: { user: ann, tier: 2, isGift: false } });
    bus.publish({ type: "twitch.sub", source: "twitch", payload: { user: ann, tier: 1, isGift: true } }); // the gift's own line says it
    bus.publish({ type: "twitch.resub", source: "twitch", payload: { user: ann, tier: 1, months: 14, streakMonths: 6, message: "still here" } });
    bus.publish({ type: "twitch.gift.batch", source: "twitch", payload: { user: ann, tier: 1, count: 5 } });
    bus.publish({ type: "twitch.gift.single", source: "twitch", payload: { tier: 1, recipient: { id: "11", login: "bob" } } });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: ann, viewers: 42 } });
    const lines = log.state().entries;
    expect(lines.map((e) => [e.event?.kind, e.user?.login ?? null, e.event?.words, e.text])).toEqual([
      ["follow", "ann", "followed", ""],
      ["sub", "ann", "subscribed at Tier 2", ""],
      ["resub", "ann", "subscribed for 14 months, 6 in a row", "still here"],
      ["gift", "ann", "gifted 5 subs to the community", ""],
      ["gift", null, "An anonymous gifter gifted a sub to bob", ""],
      ["raid", "ann", "raided with 42 viewers", ""],
    ]);
    expect(lines.every((e) => e.messageIds.length === 0)).toBe(true);
  });

  it("acts out moderation on test and rehearsal lines only, and never on real ones", () => {
    const { bus, log } = setUp();
    const pretend = { id: "test-viewer-1", login: "test_viewer", displayName: "test_viewer", roles: [] };
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId: "test-line-1", user: pretend, text: "one" } }, { test: true });
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId: "test-line-2", user: pretend, text: "two" } }, { test: true });
    say(bus, "m-real", viewer("10", "ann"), "real");
    expect(log.pretendEntry("test-line-1")?.text).toBe("one");
    expect(log.pretendEntry("m-real")).toBeNull();
    expect(log.removePretend({ messageId: "m-real" })).toBe(0);
    expect(log.removePretend({ messageId: "test-line-1" })).toBe(1);
    expect(log.removePretend({ userId: "test-viewer-1" })).toBe(1);
    expect(log.removePretend({ userId: "10" })).toBe(0);
    expect(log.state().entries.map((e) => [e.messageIds[0], e.deleted])).toEqual([
      ["test-line-1", true],
      ["test-line-2", true],
      ["m-real", false],
    ]);
  });
});
