/**
 * The specification of every condition (task 5.2), as tables. Each row: a condition (in the short
 * form a rule file may use), an event, any state it needs, and the result: `true` for pass, or
 * the plain reason a streamer sees in the activity view.
 */
import type { StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { evaluateCondition, evaluateConditions, textMatches, wildcardMatch, type ConditionState } from "./conditions.js";
import { seededRandom } from "./fake-time.js";
import { parseCondition } from "./rules.js";

const T0 = Date.UTC(2026, 11, 17, 19);
const S = 1000;
const MIN = 60 * S;

const viewer = (name: string, extra: Record<string, unknown> = {}) => ({ id: `id-${name}`, login: name, displayName: name, ...extra });
const ev = (type: string, payload: Record<string, unknown>): StreamEvent => ({ id: "ev", type, timestamp: T0, source: "twitch", payload });
const chat = (user: Record<string, unknown>, text = "hello") => ev("chat.message", { messageId: "m", user, text, fromShowSteward: false });

const plain = viewer("plain", { roles: [] });
const sub2 = viewer("subby", { roles: ["subscriber"], subTier: 2 });
const vip = viewer("vippy", { roles: ["vip"] });
const mod = viewer("moddy", { roles: ["moderator"] });
const host = viewer("host", { roles: ["broadcaster"] });
const fan = viewer("fan", { roles: [], isFollower: true });
const notFan = viewer("notfan", { roles: [], isFollower: false });
const timer = ev("timer.fired", { timerId: "rule-1", atStreamStart: false });

interface Row {
  name: string;
  condition: Record<string, unknown>;
  event: StreamEvent;
  state?: Partial<ConditionState>;
  now?: number;
  /** true, or the reason. */
  expect: true | string;
}

function check(rows: Row[]): void {
  for (const row of rows) {
    const state: ConditionState = { live: true, chatTimes: [], cooldowns: new Map(), lastRunAt: null, startedAt: T0, ...row.state };
    const result = evaluateCondition(parseCondition(row.condition), { event: row.event, ruleId: "rule-1", now: row.now ?? T0 + 10 * S, state });
    expect(result.pass ? true : result.reason, row.name).toBe(row.expect);
  }
}

describe("conditions: specification tables", () => {
  it("role: everyone, badges, sub tier, following; the broadcaster always passes", () => {
    const role = (anyOf: string[], more: Record<string, unknown> = {}) => ({ kind: "role", anyOf, ...more });
    check([
      { name: "everyone lets a plain viewer in", condition: role(["everyone"]), event: chat(plain), expect: true },
      { name: "everyone needs no viewer at all", condition: role(["everyone"]), event: timer, expect: true },
      { name: "moderators only: plain viewer", condition: role(["moderator"]), event: chat(plain), expect: "Only for moderators." },
      { name: "moderators only: moderator", condition: role(["moderator"]), event: chat(mod), expect: true },
      { name: "moderators only: broadcaster", condition: role(["moderator"]), event: chat(host), expect: true },
      { name: "V1 'subs' (subs, VIPs, mods): VIP", condition: role(["subscriber", "vip", "moderator"]), event: chat(vip), expect: true },
      {
        name: "V1 'subs': plain viewer",
        condition: role(["subscriber", "vip", "moderator"]),
        event: chat(plain),
        expect: "Only for subscribers, VIPs or moderators.",
      },
      { name: "tier 2+ subscriber: tier 2", condition: role(["subscriber"], { minTier: 2 }), event: chat(sub2), expect: true },
      { name: "tier 3+ subscriber: tier 2", condition: role(["subscriber"], { minTier: 3 }), event: chat(sub2), expect: "Only for tier 3+ subscribers." },
      { name: "followers: known follower", condition: role(["follower"]), event: chat(fan), expect: true },
      { name: "followers: known non-follower", condition: role(["follower"]), event: chat(notFan), expect: "Only for followers." },
      { name: "followers: unknown is refused by default", condition: role(["follower"]), event: chat(plain), expect: "Only for followers." },
      { name: "followers: unknown allowed when asked", condition: role(["follower"], { ifFollowerUnknown: "allow" }), event: chat(plain), expect: true },
      { name: "a role check with no viewer", condition: role(["moderator"]), event: timer, expect: "Nobody to check: this event has no viewer." },
    ]);
  });

  it("cooldown: per rule, per viewer, shared keys, bypassing roles; the end of the wait counts as over", () => {
    const at = (key: string, ago: number) => ({ cooldowns: new Map([[key, T0 + 10 * S - ago]]) });
    check([
      { name: "never started", condition: { kind: "cooldown", per: "rule", seconds: 15 }, event: chat(plain), expect: true },
      {
        name: "started 10 s ago, 15 s rule cooldown",
        condition: { kind: "cooldown", per: "rule", seconds: 15 },
        event: chat(plain),
        state: at("rule:rule-1", 10 * S),
        expect: "On cooldown for 5 more seconds.",
      },
      {
        name: "exactly 15 s later",
        condition: { kind: "cooldown", per: "rule", seconds: 15 },
        event: chat(plain),
        state: at("rule:rule-1", 15 * S),
        expect: true,
      },
      {
        name: "same viewer within 60 s",
        condition: { kind: "cooldown", per: "user", seconds: 60 },
        event: chat(plain),
        state: at("user:rule-1:id-plain", 10 * S),
        expect: "This viewer is on cooldown for 50 more seconds.",
      },
      {
        name: "another viewer's cooldown does not apply",
        condition: { kind: "cooldown", per: "user", seconds: 60 },
        event: chat(vip),
        state: at("user:rule-1:id-plain", 10 * S),
        expect: true,
      },
      {
        name: "moderators skip it",
        condition: { kind: "cooldown", per: "rule", seconds: 15, bypass: ["moderator"] },
        event: chat(mod),
        state: at("rule:rule-1", 1 * S),
        expect: true,
      },
      {
        name: "a shared key started by another rule",
        condition: { kind: "cooldown", per: "rule", seconds: 15, key: "commands" },
        event: chat(plain),
        state: at("rule:commands", 1 * S),
        expect: "On cooldown for 14 more seconds.",
      },
      { name: "per viewer with no viewer", condition: { kind: "cooldown", per: "user", seconds: 60 }, event: timer, expect: true },
    ]);
  });

  it("amount: minimum and maximum are inclusive; money can be limited to one currency", () => {
    const cheer = (bits: number) => ev("twitch.cheer", { user: plain, bits, message: "" });
    const money = (value: number, currency: string) => ev("donation.received", { provider: "kofi", donorName: "A", amount: { value, currency }, message: "" });
    check([
      { name: "100 bits, minimum 100", condition: { kind: "amount", field: "bits", min: 100 }, event: cheer(100), expect: true },
      {
        name: "99 bits, minimum 100",
        condition: { kind: "amount", field: "bits", min: 100 },
        event: cheer(99),
        expect: "99 bits is below the minimum of 100.",
      },
      {
        name: "1000 bits, range 100 to 999",
        condition: { kind: "amount", field: "bits", min: 100, max: 999 },
        event: cheer(1000),
        expect: "1000 bits is above the maximum of 999.",
      },
      {
        name: "12 months, minimum 12",
        condition: { kind: "amount", field: "months", min: 12 },
        event: ev("twitch.resub", { user: plain, tier: 1, months: 12, streakMonths: null, message: "" }),
        expect: true,
      },
      {
        name: "10 gifted, minimum 5",
        condition: { kind: "amount", field: "count", min: 5 },
        event: ev("twitch.gift.batch", { user: null, tier: 1, count: 10, cumulativeTotal: null }),
        expect: true,
      },
      {
        name: "25 raiders, maximum 10",
        condition: { kind: "amount", field: "viewers", max: 10 },
        event: ev("twitch.raid", { user: plain, viewers: 25 }),
        expect: "25 viewers is above the maximum of 10.",
      },
      { name: "£5, at least 5 GBP", condition: { kind: "amount", field: "amount", min: 5, currency: "GBP" }, event: money(5, "GBP"), expect: true },
      {
        name: "$10, at least 5 GBP",
        condition: { kind: "amount", field: "amount", min: 5, currency: "GBP" },
        event: money(10, "USD"),
        expect: "Paid in USD, not GBP.",
      },
      {
        name: "€4.99, at least 5 in any currency",
        condition: { kind: "amount", field: "amount", min: 5 },
        event: money(4.99, "EUR"),
        expect: "4.99 EUR is below the minimum of 5.",
      },
      {
        name: "a follow has no bits",
        condition: { kind: "amount", field: "bits", min: 1 },
        event: ev("twitch.follow", { user: plain }),
        expect: "This event has no bits to compare.",
      },
    ]);
  });

  it("live state: only when live, only when offline, and not before it is known", () => {
    const follow = ev("twitch.follow", { user: plain });
    check([
      { name: "live, while live", condition: { kind: "live", when: "live" }, event: follow, state: { live: true }, expect: true },
      { name: "live, while offline", condition: { kind: "live", when: "live" }, event: follow, state: { live: false }, expect: "Only while you are live." },
      { name: "offline, while offline", condition: { kind: "live", when: "offline" }, event: follow, state: { live: false }, expect: true },
      {
        name: "offline, while live",
        condition: { kind: "live", when: "offline" },
        event: follow,
        state: { live: true },
        expect: "Only while you are offline.",
      },
      {
        name: "not known yet",
        condition: { kind: "live", when: "live" },
        event: follow,
        state: { live: null },
        expect: "ShowSteward does not know yet whether you are live.",
      },
    ]);
  });

  it("chat activity: at least N messages in the last M minutes, or since the rule last ran", () => {
    const now = T0 + 20 * MIN;
    const ago = (...mins: number[]) => mins.map((m) => now - m * MIN);
    check([
      {
        name: "3 in the last 5 minutes",
        condition: { kind: "chatActivity", minMessages: 3, withinMinutes: 5 },
        event: timer,
        now,
        state: { chatTimes: ago(6, 4, 2, 1) },
        expect: true,
      },
      {
        name: "only 2 in the last 5 minutes",
        condition: { kind: "chatActivity", minMessages: 3, withinMinutes: 5 },
        event: timer,
        now,
        state: { chatTimes: ago(6, 4, 1) },
        expect: "Chat is too quiet: 2 messages in the last 5 minutes, needs 3.",
      },
      {
        name: "since it last ran 3 minutes ago",
        condition: { kind: "chatActivity", minMessages: 2 },
        event: timer,
        now,
        state: { chatTimes: ago(4, 2), lastRunAt: now - 3 * MIN },
        expect: "Chat is too quiet: 1 message since it last ran, needs 2.",
      },
      {
        name: "never ran: counts from engine start",
        condition: { kind: "chatActivity", minMessages: 2 },
        event: timer,
        now,
        state: { chatTimes: ago(19, 18) },
        expect: true,
      },
      { name: "zero needed", condition: { kind: "chatActivity", minMessages: 0, withinMinutes: 1 }, event: timer, now, expect: true },
    ]);
  });

  it("text match: exact, starts with, contains, whole word, safe pattern; case is ignored unless asked", () => {
    const text = (mode: string, value: string, more: Record<string, unknown> = {}) => ({ kind: "text", mode, value, ...more });
    const command = ev("chat.command", { messageId: "m", user: plain, command: "so", args: ["@friend"], argsText: "@friend" });
    check([
      { name: "exact, ignoring case and outer spaces", condition: text("exact", "hello"), event: chat(plain, "  Hello "), expect: true },
      {
        name: "exact, case-sensitive",
        condition: text("exact", "hello", { caseSensitive: true }),
        event: chat(plain, "Hello"),
        expect: 'The text is not exactly "hello".',
      },
      { name: "starts with", condition: text("startsWith", "!so"), event: chat(plain, "!so @friend"), expect: true },
      { name: "contains", condition: text("contains", "gg"), event: chat(plain, "that was GG"), expect: true },
      {
        name: "whole word: inside another word",
        condition: text("word", "gg"),
        event: chat(plain, "eggs please"),
        expect: 'The text does not contain the word "gg".',
      },
      { name: "whole word: next to punctuation", condition: text("word", "gg"), event: chat(plain, "gg!"), expect: true },
      { name: "whole word: a phrase", condition: text("word", "good game"), event: chat(plain, "a good game, folks"), expect: true },
      { name: "pattern with *", condition: text("pattern", "*free*followers*"), event: chat(plain, "FREE followers at example.com"), expect: true },
      { name: "pattern with ?", condition: text("pattern", "h?llo"), event: chat(plain, "hallo"), expect: true },
      {
        name: "pattern must match the whole text",
        condition: text("pattern", "h?llo"),
        event: chat(plain, "hello there"),
        expect: 'The text does not match "h?llo".',
      },
      { name: "a command's words", condition: text("startsWith", "@", { field: "args" }), event: command, expect: true },
      {
        name: "a follow has no text",
        condition: text("contains", "x"),
        event: ev("twitch.follow", { user: plain }),
        expect: "This event has no text to check.",
      },
    ]);
  });

  it("field equals, and the all / any / not combinators", () => {
    const sub = (isGift: boolean) => ev("twitch.sub", { user: plain, tier: 1, isGift });
    const cheer = ev("twitch.cheer", { user: plain, bits: 600, message: "" });
    const modOnly = { kind: "role", anyOf: ["moderator"] };
    check([
      { name: "isGift is false", condition: { kind: "field", field: "isGift", equals: false }, event: sub(false), expect: true },
      { name: "isGift is true", condition: { kind: "field", field: "isGift", equals: false }, event: sub(true), expect: "isGift is true, not false." },
      { name: "missing field", condition: { kind: "field", field: "nope", equals: null }, event: sub(true), expect: "nope is missing, not null." },
      { name: "any: one holds", condition: { kind: "any", conditions: [modOnly, { kind: "amount", field: "bits", min: 500 }] }, event: cheer, expect: true },
      {
        name: "any: none hold",
        condition: { kind: "any", conditions: [modOnly, { kind: "amount", field: "bits", min: 1000 }] },
        event: cheer,
        expect: "None of the choices held (first: Only for moderators.)",
      },
      {
        name: "all: second fails",
        condition: { kind: "all", conditions: [{ kind: "amount", field: "bits", min: 1 }, modOnly] },
        event: cheer,
        expect: "Only for moderators.",
      },
      { name: "all: empty holds", condition: { kind: "all", conditions: [] }, event: cheer, expect: true },
      {
        name: "not: inner holds",
        condition: { kind: "not", condition: { kind: "live", when: "live" } },
        event: cheer,
        expect: "A condition that must not hold did hold.",
      },
      { name: "not: inner fails", condition: { kind: "not", condition: modOnly }, event: cheer, expect: true },
    ]);
  });

  it("time of day (start included, end not, across midnight), the OBS scene, a viewer's first message this stream, and their first time in your chat", () => {
    const at = (h: number, m: number) => ({ minuteOfDay: h * 60 + m });
    const evening = { kind: "timeOfDay", from: "18:00", to: "22:30" };
    const late = { kind: "timeOfDay", from: "22:00", to: "02:00" };
    const onScene = (is: boolean) => ({ kind: "obsScene", scenes: ["Gaming", "Just Chatting"], is });
    const seen = (ids: string[], first: string[] = []) => ({ chatters: new Set(ids), firstMessages: new Set(first) });
    const everSeen = (ids: string[], first: string[] = []) => ({
      firstTimeMessages: new Set(first),
      chatterRecord: { seen: (id: string) => ids.includes(id), neverFirstTime: () => null },
    });
    check([
      { name: "evening: at the start", condition: evening, event: timer, state: at(18, 0), expect: true },
      { name: "evening: at the end", condition: evening, event: timer, state: at(22, 30), expect: "Only between 18:00 and 22:30." },
      { name: "late: past midnight", condition: late, event: timer, state: at(1, 15), expect: true },
      { name: "late: afternoon", condition: late, event: timer, state: at(15, 0), expect: "Only between 22:00 and 02:00." },
      { name: "scene is one of them", condition: onScene(true), event: timer, state: { obsScene: "Gaming" }, expect: true },
      {
        name: "scene is another",
        condition: onScene(true),
        event: timer,
        state: { obsScene: "BRB" },
        expect: 'The OBS scene is "BRB", not "Gaming" or "Just Chatting".',
      },
      { name: "scene is not: on one", condition: onScene(false), event: timer, state: { obsScene: "Gaming" }, expect: 'The OBS scene is "Gaming".' },
      { name: "scene is not: on another", condition: onScene(false), event: timer, state: { obsScene: "BRB" }, expect: true },
      {
        name: "no OBS",
        condition: onScene(false),
        event: timer,
        state: { obsScene: null },
        expect: "OBS is not connected, so ShowSteward cannot tell the scene.",
      },
      {
        name: "first: the message the engine counted as first",
        condition: { kind: "firstChat" },
        event: chat(plain),
        state: seen([plain.id], ["m"]),
        expect: true,
      },
      {
        name: "first: a later message",
        condition: { kind: "firstChat" },
        event: chat(plain),
        state: seen([plain.id]),
        expect: "This viewer has already chatted this stream.",
      },
      { name: "first: a test message from someone new", condition: { kind: "firstChat" }, event: chat(vip), state: seen([plain.id]), expect: true },
      {
        name: "first: never the streamer",
        condition: { kind: "firstChat" },
        event: chat(host),
        expect: "You are never a first-time chatter on your own channel.",
      },
      { name: "first: not a chat message", condition: { kind: "firstChat" }, event: timer, expect: "This event is not a chat message." },
      {
        name: "first time in your chat: the message ShowSteward first saw them in",
        condition: { kind: "firstTimeChatter" },
        event: chat(plain),
        state: everSeen([plain.id], ["m"]),
        expect: true,
      },
      {
        name: "first time in your chat: seen before, on any stream",
        condition: { kind: "firstTimeChatter" },
        event: chat(plain),
        state: everSeen([plain.id]),
        expect: "ShowSteward has seen this viewer in your chat before.",
      },
      {
        name: "first time in your chat: a test message from someone never seen",
        condition: { kind: "firstTimeChatter" },
        event: chat(vip),
        state: everSeen([plain.id]),
        expect: true,
      },
      {
        name: "first time in your chat: never the streamer",
        condition: { kind: "firstTimeChatter" },
        event: chat(host),
        state: everSeen([]),
        expect: "You are never a first-time chatter on your own channel.",
      },
    ]);
  });
});

describe("conditions: cooldowns to start", () => {
  it("returns the keys of every passed cooldown, including bypassed ones, and none from under 'not'", () => {
    const conditions = [
      { kind: "cooldown", per: "rule", seconds: 15, key: "commands", bypass: ["moderator"] },
      { kind: "cooldown", per: "user", seconds: 60, key: "commands" },
      // "only while 'busy' is cooling down": holds here, and must not restart "busy".
      { kind: "not", condition: { kind: "cooldown", per: "rule", seconds: 60, key: "busy" } },
    ].map((c) => parseCondition(c));
    const cooldowns = new Map([
      ["rule:commands", T0], // running, but moderators skip it
      ["rule:busy", T0],
    ]);
    const state: ConditionState = { live: true, chatTimes: [], cooldowns, lastRunAt: null, startedAt: T0 };
    expect(evaluateConditions(conditions, { event: chat(mod), ruleId: "rule-1", now: T0 + S, state })).toEqual({
      pass: true,
      cooldownKeys: ["rule:commands", "user:commands:id-moddy"],
    });
  });
});

describe("conditions: the safe pattern", () => {
  /** Reference: the same pattern as an escaped regular expression, fine for short test strings. */
  const reference = (text: string, pattern: string): boolean =>
    new RegExp(
      `^${pattern
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, "[\\s\\S]*")
        .replace(/\?/g, "[\\s\\S]")}$`,
    ).test(text);

  it("agrees with a reference matcher on random texts and patterns", () => {
    const random = seededRandom(7);
    const pick = (chars: string, max: number): string =>
      Array.from({ length: Math.floor(random() * (max + 1)) }, () => chars[Math.floor(random() * chars.length)]).join("");
    for (let i = 0; i < 3000; i++) {
      const text = pick("ab.", 8);
      const pattern = pick("ab.*?", 6);
      expect(wildcardMatch(text, pattern), `${JSON.stringify(text)} ~ ${JSON.stringify(pattern)}`).toBe(reference(text, pattern));
    }
  });

  it("finishes quickly on input built to make backtracking matchers hang", () => {
    // One that goes back over the text for each star would still be at it when this test's own limit ends it.
    const text = "a".repeat(500_000);
    const pattern = `${"*a".repeat(100)}b`;
    expect(textMatches(text, "pattern", pattern, false)).toBe(false);
  });
});
