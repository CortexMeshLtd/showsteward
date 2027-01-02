import { describe, expect, it } from "vitest";
import { createEventBus, type EventBus } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { CHAT_DELETION_EVENTS, createChatLog } from "./log.js";

const viewer = (id: string, login: string) => ({ id, login, displayName: login, roles: [] });
const say = (bus: EventBus, messageId: string, user: ReturnType<typeof viewer>, text: string, fromShowSteward = false) =>
  bus.publish({ type: "chat.message", source: "twitch", payload: { messageId, user, text, fromShowSteward } });

describe("chat log", () => {
  it("joins a held line to the message once it is allowed, though Twitch gives it another id and tidies its spaces", () => {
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
    // Clearing the viewer's lines leaves it: nobody else saw it.
    bus.publish({ type: CHAT_DELETION_EVENTS.userCleared, source: "twitch", payload: { userId: "12" } });
    expect(log.heldEntry("h1")).toMatchObject({ deleted: false });
    expect(log.updateHeld("h1", { state: "allowed", by: "PixelWarden" })).toBe(true);
    say(bus, "posted-1", viewer("12", "gecko"), "worst builder lol");
    expect(log.state().entries.map((e) => [e.key, e.messageIds])).toEqual([["m:h1", ["h1", "posted-1"]]]);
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

  it("keep their line, but not what it said, once they are a day old", () => {
    const log = createChatLog();
    log.addCaught({ user: viewer("10", "ann"), text: "see imgur.com/a", caught: caught("m1", 1_000) });
    log.forgetCaught(1_000);
    expect(log.state().entries[0]?.text).toBe("see imgur.com/a");
    log.forgetCaught(1_001);
    expect(log.state().entries[0]).toMatchObject({ key: "m:m1", text: "", caught: { name: "ann" } });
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

  it("knows what a person let through AutoMod, for that viewer only", () => {
    const log = createChatLog();
    const held = { state: "allowed", reason: { kind: "automod", category: "swearing", level: 1 }, answering: null, failure: null } as never;
    log.addHeld({ messageId: "h1", user: viewer("11", "bob"), text: "imgur.com/b", at: 2_000, held });
    expect(log.allowedByHand("h1", "11", "imgur.com/b")).toBe(true);
    expect(log.allowedByHand("new-id", "11", "imgur.com/b")).toBe(true);
    expect(log.allowedByHand("new-id", "10", "imgur.com/b")).toBe(false);
  });
});
