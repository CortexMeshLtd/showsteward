/**
 * Twitch events end to end with fakes: raw EventSub notifications -> mapper -> gift matcher -> the
 * real event bus (checked against the catalogue). V1_CASES lists the alerts V1's twitch.js raised that no scenario
 * in tests/features/show has, next to the ShowSteward alert events expected for the same notifications.
 */
import { eventCatalogue, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import type { TwitchNotification } from "../eventsub/index.js";
import type { Logger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { notification, person, raw, type Raw } from "./fixtures.js";
import { GIFT_MATCH_WINDOW_MS, SINGLE_GIFT_WAIT_MS } from "./gifts.js";
import { createTwitchEvents, FAILURE_WINDOW_MS } from "./twitch-events.js";

const S = 1000;

function recordingLogger(lines: string[]): Logger {
  const write = (level: string) => (message: string, fields?: Record<string, unknown>) =>
    void lines.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
  const logger: Logger = { debug: write("debug"), info: write("info"), warn: write("warn"), error: write("error"), child: () => logger };
  return logger;
}

function setup(filterChat?: Parameters<typeof createTwitchEvents>[0]["filterChat"]) {
  const time = createFakeTime();
  const listeners = new Set<(n: TwitchNotification) => void>();
  const eventSub = {
    onNotification(listener: (n: TwitchNotification) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  const lines: string[] = [];
  const signedIn = { id: "100" };
  const logger = recordingLogger(lines);
  const bus = createEventBus({ clock: time.clock, logger, catalogue: eventCatalogue });
  const events: StreamEvent[] = [];
  bus.subscribe((event) => void events.push(event));
  const twitchEvents = createTwitchEvents({ eventSub, bus, clock: time.clock, logger, schedule: time.schedule, channelUserId: () => signedIn.id, filterChat });
  twitchEvents.start();
  const send = (r: Raw): void => {
    const n = notification(r, time.clock.now().getTime());
    for (const listener of [...listeners]) listener(n);
  };
  return { time, events, twitchEvents, send, lines, listeners, signedIn };
}

type P = Record<string, unknown> & { user?: { displayName: string } | null };
const who = (p: P) => (p.user ? p.user.displayName : "Anonymous");
const tier = (p: P) => `Tier ${String(p.tier)}`;

/** ShowSteward's alert events, one line each. A gifted recipient's twitch.sub (isGift) is not an alert. */
function alerts(events: StreamEvent[]): string[] {
  return events.flatMap((event) => {
    const p = event.payload as P;
    switch (event.type) {
      case "twitch.follow":
        return [`follow ${who(p)}`];
      case "twitch.sub":
        return p.isGift ? [] : [`sub ${who(p)} ${tier(p)}`];
      case "twitch.resub":
        return [`resub ${who(p)} ${String(p.months)} months, streak ${String(p.streakMonths)}, ${tier(p)}, "${String(p.message)}"`];
      case "twitch.gift.single":
        return [`gift ${who(p)} to ${(p.recipient as { displayName: string }).displayName}, ${tier(p)}`];
      case "twitch.gift.batch":
        return [`gifts ${who(p)} x${String(p.count)}, ${tier(p)}, total ${String(p.cumulativeTotal)}`];
      case "twitch.cheer":
        return [`cheer ${who(p)} ${String(p.bits)} bits "${String(p.message)}"`];
      case "twitch.raid":
        return [`raid ${who(p)} ${String(p.viewers)} viewers`];
      default:
        return [];
    }
  });
}

const ann = person("Ann");
const bob = person("Bob");
const gifter = person("Gifter");
const [r1, r2, r3] = [person("Lucky1"), person("Lucky2"), person("Lucky3")];

interface V1Case {
  name: string;
  /** Notifications in arrival order; a number waits that many milliseconds. */
  steps: (Raw | number)[];
  /** The alerts V1 raised for these notifications (src/twitch.js onEventSub). */
  v1: string[];
  /** ShowSteward's alert events. */
  v2: string[];
  /** Set where V2 deliberately differs from V1, and why. Otherwise the alert count must match. */
  differs?: string;
}

const V1_CASES: V1Case[] = [
  { name: "new sub, tier 3", steps: [raw.subscribe(ann, 3)], v1: ["SUBSCRIBED · Ann · Tier 3"], v2: ["sub Ann Tier 3"] },
  {
    name: "resub with a message",
    steps: [raw.resub(ann, { cumulative: 12, streak: 3 }, "Love this stream", 2)],
    v1: ["RESUBBED · Ann · 12 months · Tier 2 · Love this stream"],
    v2: ['resub Ann 12 months, streak 3, Tier 2, "Love this stream"'],
  },
  {
    name: "resub without a message, streak not shared",
    steps: [raw.resub(ann, { cumulative: 6, streak: null })],
    v1: ["RESUBBED · Ann · 6 months · Tier 1"],
    v2: ['resub Ann 6 months, streak null, Tier 1, ""'],
  },
  {
    name: "resub without cumulative months falls back to duration months",
    steps: [raw.resub(ann, { cumulative: 0, duration: 3 })],
    v1: ["RESUBBED · Ann · 3 months · Tier 1"],
    v2: ['resub Ann 3 months, streak null, Tier 1, ""'],
  },
  { name: "outgoing raid is not an alert", steps: [raw.raid(person("Streamer", "100"), 12, bob)], v1: [], v2: [] },
  {
    name: "gift of 3, mixed order",
    steps: [raw.subscribe(r1, 1, true), raw.gift(gifter, 3, 1, 3), raw.subscribe(r2, 1, true), raw.subscribe(r3, 1, true)],
    v1: ["GIFTED · Lucky1 · Tier 1 sub received", "GIFTED · Gifter · 3 Tier 1 subs"],
    v2: ["gifts Gifter x3, Tier 1, total 3"],
    differs: "As above: one alert in any order.",
  },
  {
    name: "gift bomb whose recipients trickle in over 30 seconds",
    steps: [raw.gift(gifter, 3, 1, 3), 10 * S, raw.subscribe(r1, 1, true), 10 * S, raw.subscribe(r2, 1, true), 10 * S, raw.subscribe(r3, 1, true)],
    v1: ["GIFTED · Gifter · 3 Tier 1 subs", "GIFTED · Lucky2 · Tier 1 sub received", "GIFTED · Lucky3 · Tier 1 sub received"],
    v2: ["gifts Gifter x3, Tier 1, total 3"],
    differs: "V1 hid recipients for 15 s after the gift; V2 keeps a gift open for 15 s after its latest recipient.",
  },
  {
    name: "anonymous single gift",
    steps: [raw.gift(null, 1, 3), raw.subscribe(r1, 3, true)],
    v1: ["GIFTED · Someone · 1 Tier 3 subs"],
    v2: ["gift Anonymous to Lucky1, Tier 3"],
  },
  {
    name: "gifted sub with no gift message",
    steps: [raw.subscribe(r1, 1, true)],
    v1: ["GIFTED · Lucky1 · Tier 1 sub received"],
    v2: ["gift Anonymous to Lucky1, Tier 1"],
  },
  {
    name: "single gift whose recipient arrives after the short wait",
    steps: [raw.gift(gifter, 1, 1, 7), SINGLE_GIFT_WAIT_MS + 3 * S, raw.subscribe(r1, 1, true)],
    v1: ["GIFTED · Gifter · 1 Tier 1 subs"],
    v2: ["gifts Gifter x1, Tier 1, total 7"],
  },
  {
    name: "two gifts of different tiers at once",
    steps: [raw.gift(gifter, 1, 2), raw.gift(ann, 2, 1), raw.subscribe(r1, 1, true), raw.subscribe(r2, 2, true), raw.subscribe(r3, 1, true)],
    v1: ["GIFTED · Gifter · 1 Tier 2 subs", "GIFTED · Ann · 2 Tier 1 subs"],
    v2: ["gifts Ann x2, Tier 1, total null", "gift Gifter to Lucky2, Tier 2"],
  },
];

describe("every V1 alert case produces the same result", () => {
  it.each(V1_CASES)("$name", async (c) => {
    const { time, events, send } = setup();
    for (const step of c.steps) {
      if (typeof step === "number") await time.advance(step);
      else send(step);
    }
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toEqual(c.v2);
    if (!c.differs) expect(c.v2).toHaveLength(c.v1.length);
  });

  it("plays a lone gift whose recipient is slow no later than the short wait, as V1 played it at once", async () => {
    const { time, events, send } = setup();
    send(raw.gift(gifter, 1, 1, 7));
    await time.advance(SINGLE_GIFT_WAIT_MS - 1);
    expect(alerts(events)).toEqual([]);
    await time.advance(1);
    expect(alerts(events)).toEqual(["gifts Gifter x1, Tier 1, total 7"]);
  });

  it("still publishes every gifted recipient as a twitch.sub with isGift, which alert rules skip", async () => {
    const { time, events, send } = setup();
    send(raw.subscribe(r1, 1, true));
    send(raw.gift(gifter, 2));
    send(raw.subscribe(r2, 1, true));
    await time.advance(GIFT_MATCH_WINDOW_MS);
    const subs = events.filter((e) => e.type === "twitch.sub").map((e) => e.payload);
    expect(subs).toEqual([
      { user: { id: r1.id, login: "lucky1", displayName: "Lucky1" }, tier: 1, isGift: true },
      { user: { id: r2.id, login: "lucky2", displayName: "Lucky2" }, tier: 1, isGift: true },
    ]);
    expect(events.every((e) => e.source === "twitch")).toBe(true);
  });

  it("leaves a fully claimed gift's window to another gifter's single gift, whose recipient came first", async () => {
    const { time, events, send } = setup();
    send(raw.gift(gifter, 2, 1, 2));
    send(raw.subscribe(r1, 1, true));
    send(raw.subscribe(r2, 1, true));
    await time.advance(1_000);
    send(raw.subscribe(r3, 1, true)); // Ann's gift to Lucky3, recipient first
    await time.advance(200);
    send(raw.gift(ann, 1, 1, 5));
    expect(alerts(events)).toEqual(["gifts Gifter x2, Tier 1, total 2", "gift Ann to Lucky3, Tier 1"]);
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toHaveLength(2);
  });

  it("names the right recipient when someone gifts one sub in the middle of a gift of several", async () => {
    const { time, events, send } = setup();
    send(raw.gift(gifter, 2, 1, 2));
    send(raw.gift(ann, 1, 1, 5)); // Ann's gift is for Bob
    send(raw.subscribe(r1, 1, true));
    send(raw.giftNotice(gifter, r1, true));
    send(raw.giftNotice(ann, bob, false));
    send(raw.subscribe(bob, 1, true));
    send(raw.subscribe(r2, 1, true));
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toEqual(["gifts Gifter x2, Tier 1, total 2", "gift Ann to Bob, Tier 1"]);
  });

  it("gives each of two gifters' single gifts its own recipient, whatever order they come in", async () => {
    const { time, events, send } = setup();
    send(raw.gift(gifter, 1));
    send(raw.gift(ann, 1));
    send(raw.subscribe(bob, 1, true)); // Ann's
    send(raw.subscribe(r1, 1, true)); // Gifter's
    send(raw.giftNotice(gifter, r1, false));
    send(raw.giftNotice(ann, bob, false));
    expect(alerts(events)).toEqual(["gift Gifter to Lucky1, Tier 1", "gift Ann to Bob, Tier 1"]);
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toHaveLength(2);
  });

  // Twitch calls it a community gift of one, and its notice says so (seen in its chat: "We added 1 Gift Subs to ...'s gift!").
  it.each<[string, (send: (one: Raw) => void) => void]>([
    ["gift, notice, recipient", (send) => [raw.gift(gifter, 1, 1, 7), raw.giftNotice(gifter, r1, true), raw.subscribe(r1, 1, true)].forEach(send)],
    ["notice, recipient, gift", (send) => [raw.giftNotice(gifter, r1, true), raw.subscribe(r1, 1, true), raw.gift(gifter, 1, 1, 7)].forEach(send)],
    ["recipient, notice, gift", (send) => [raw.subscribe(r1, 1, true), raw.giftNotice(gifter, r1, true), raw.gift(gifter, 1, 1, 7)].forEach(send)],
  ])("names at once who got the one sub given to whoever is lucky: %s", async (_order, sends) => {
    const { time, events, send } = setup();
    sends(send);
    expect(alerts(events)).toEqual(["gift Gifter to Lucky1, Tier 1"]);
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toHaveLength(1);
  });

  it("keeps the one sub somebody gives to whoever is lucky out of another's gift of several", async () => {
    const { time, events, send } = setup();
    send(raw.gift(gifter, 2, 1, 2));
    send(raw.gift(ann, 1, 1, 5));
    send(raw.giftNotice(ann, bob, true));
    send(raw.subscribe(bob, 1, true));
    send(raw.giftNotice(gifter, r1, true));
    send(raw.subscribe(r1, 1, true));
    send(raw.giftNotice(gifter, r2, true));
    send(raw.subscribe(r2, 1, true));
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toEqual(["gifts Gifter x2, Tier 1, total 2", "gift Ann to Bob, Tier 1"]);
  });

  it("without the chat notice, never names one of a larger gift's recipients as someone else's", async () => {
    const { time, events, send } = setup();
    send(raw.gift(gifter, 2, 1, 2));
    send(raw.gift(ann, 1, 1, 5));
    send(raw.subscribe(r1, 1, true));
    send(raw.subscribe(r2, 1, true));
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toEqual(["gifts Gifter x2, Tier 1, total 2", "gifts Ann x1, Tier 1, total 5"]);
  });

  it("forgets the last channel's waiting gifts when another channel signs in", async () => {
    const { time, events, send, signedIn } = setup();
    send(raw.gift(gifter, 1));
    signedIn.id = "200";
    send(raw.follow(ann));
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(alerts(events)).toEqual(["follow Ann"]);
  });
});

describe("hype trains", () => {
  const train = (stage: "begin" | "progress" | "end", level: number, id = "train-1") => raw.hypeTrain(stage, level, { id });
  const hype = (events: StreamEvent[]) =>
    events
      .filter((e) => e.type.startsWith("twitch.hype_train."))
      .map((e) => `${e.type.slice("twitch.hype_train.".length)} ${String((e.payload as { level: number }).level)}`);

  it.each<[string, Raw[], string[]]>([
    [
      "a level-up is raised once, from the first progress at the new level",
      [train("begin", 1), train("progress", 1), train("progress", 2), train("progress", 2), train("progress", 4), train("end", 4)],
      ["begin 1", "progress 1", "progress 2", "level_up 2", "progress 2", "progress 4", "level_up 4", "end 4"],
    ],
    // Twitch: progress "may arrive before the corresponding begin notification".
    [
      "progress before its begin is not a level-up",
      [train("progress", 1), train("begin", 1), train("progress", 2)],
      ["progress 1", "begin 1", "progress 2", "level_up 2"],
    ],
    [
      "two trains are kept apart",
      [train("begin", 3, "a"), train("begin", 1, "b"), train("progress", 2, "b"), train("progress", 3, "a")],
      ["begin 3", "begin 1", "progress 2", "level_up 2", "progress 3"],
    ],
  ])("%s", (_name, steps, expected) => {
    const { events, send } = setup();
    for (const step of steps) send(step);
    expect(hype(events)).toEqual(expected);
    const up = events.find((e) => e.type === "twitch.hype_train.level_up");
    if (up) expect(up.payload).toMatchObject({ previousLevel: expect.any(Number) as unknown, trainType: "regular", shared: false });
  });
});

describe("the pipeline", () => {
  it("skips what it cannot read, counts why, logs no contents, and keeps going", async () => {
    const { time, events, send, twitchEvents, lines } = setup();
    const secret = "my very private words";
    // Malformed: a chat message with no message id.
    send({ type: "channel.chat.message", version: "1", event: { ...raw.chat(ann, secret).event, message_id: null } });
    // Fails the catalogue: Twitch never sends a cheer of 0 bits.
    send(raw.cheer(ann, 0, [secret]));
    // A type nothing here reads, and a version this module does not know.
    send({ type: "channel.vip.add", version: "1", event: { user_id: "1" } });
    send({ type: "channel.follow", version: "1", event: raw.follow(ann).event });
    // The pipeline still works afterwards.
    send(raw.follow(bob));

    expect(alerts(events)).toEqual(["follow Bob"]);
    const stats = twitchEvents.stats();
    expect(stats).toMatchObject({ received: 5, published: 1, ignored: 0, dropped: { unsupported: 2, malformed: 1, invalid: 1 } });
    expect(stats.lastFailure).toMatchObject({ type: "channel.bits.use" });
    expect(lines.join("\n")).not.toContain(secret);
    expect(lines.join("\n")).not.toContain("id-ann");

    const health = twitchEvents.health();
    expect(health.state).toBe("degraded");
    expect(health.reason).toContain("2 Twitch events could not be read");
    await time.advance(FAILURE_WINDOW_MS + S);
    expect(twitchEvents.health()).toEqual({ state: "ok" });
  });

  it("counts chat notices that are on purpose not events", () => {
    const { events, send, twitchEvents } = setup();
    send({ type: "channel.chat.notification", version: "1", event: { ...raw.chat(ann, "").event, notice_type: "resub", chatter_is_anonymous: false } });
    expect(events).toHaveLength(0);
    expect(twitchEvents.stats().ignored).toBe(1);
  });

  it("stops reading and forgets waiting gifts on stop", async () => {
    const { time, events, send, twitchEvents, listeners } = setup();
    send(raw.gift(gifter, 1));
    twitchEvents.stop();
    expect(listeners.size).toBe(0);
    await time.advance(4 * GIFT_MATCH_WINDOW_MS);
    expect(events).toHaveLength(0);
    expect(twitchEvents.health().state).toBe("degraded");
  });
});

it("a message a chat filter caught is no event; another channel's in shared chat is never asked about (decision record 54)", () => {
  const asked: string[] = [];
  const h = setup((message) => {
    asked.push(message.text);
    return message.text.includes("imgur");
  });
  h.send(raw.chat(ann, "see imgur.com/a"));
  h.send(raw.chat(ann, "hello"));
  h.send(
    raw.chat(bob, "see imgur.com/b", { source_broadcaster_user_id: "999", source_broadcaster_user_login: "other", source_broadcaster_user_name: "Other" }),
  );
  expect(h.events.map((e) => [e.type, (e.payload as { text: string }).text])).toEqual([["chat.message", "hello"]]);
  expect(asked).toEqual(["see imgur.com/a", "hello"]);
  expect(h.twitchEvents.stats()).toMatchObject({ published: 1, ignored: 2 });
});
