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
const mod = viewer("moddy", { roles: ["moderator"] });
const host = viewer("host", { roles: ["broadcaster"] });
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
  it("role: the sub tier, and a follower Twitch hasn't told us of", () => {
    const role = (anyOf: string[], more: Record<string, unknown> = {}) => ({ kind: "role", anyOf, ...more });
    check([
      { name: "everyone needs no viewer at all", condition: role(["everyone"]), event: timer, expect: true },
      { name: "tier 2+ subscriber: tier 2", condition: role(["subscriber"], { minTier: 2 }), event: chat(sub2), expect: true },
      { name: "tier 3+ subscriber: tier 2", condition: role(["subscriber"], { minTier: 3 }), event: chat(sub2), expect: "Only for tier 3+ subscribers." },
      { name: "followers: unknown is refused by default", condition: role(["follower"]), event: chat(plain), expect: "Only for followers." },
      { name: "followers: unknown allowed when asked", condition: role(["follower"], { ifFollowerUnknown: "allow" }), event: chat(plain), expect: true },
      { name: "moderators only: the streamer", condition: role(["moderator"]), event: chat(host), expect: true },
      { name: "a role check with no viewer", condition: role(["moderator"]), event: timer, expect: "Nobody to check: this event has no viewer." },
    ]);
  });

  it("amount: the maximum is inclusive, and an event without one doesn't pass", () => {
    const upTo999 = { kind: "amount", field: "bits", min: 100, max: 999 };
    const cheer = (bits: number) => ev("twitch.cheer", { user: plain, bits, message: "" });
    check([
      { name: "999 bits", condition: upTo999, event: cheer(999), expect: true },
      { name: "1000 bits", condition: upTo999, event: cheer(1000), expect: "1000 bits is above the maximum of 999." },
      {
        name: "12 months, minimum 12",
        condition: { kind: "amount", field: "months", min: 12 },
        event: ev("twitch.resub", { user: plain, tier: 1, months: 12, streakMonths: null, message: "" }),
        expect: true,
      },
      { name: "a follow has no bits", condition: upTo999, event: ev("twitch.follow", { user: plain }), expect: "This event has no bits to compare." },
    ]);
  });

  it("only while offline doesn't pass while live, and the streamer is never new in their own chat", () => {
    const own = "You are never a first-time chatter on your own channel.";
    check([
      { name: "offline, while live", condition: { kind: "live", when: "offline" }, event: chat(plain), expect: "Only while you are offline." },
      { name: "first message this stream", condition: { kind: "firstChat" }, event: chat(host), expect: own },
      {
        name: "first time in your chat",
        condition: { kind: "firstTimeChatter" },
        event: chat(host),
        state: { chatterRecord: { seen: () => false, neverFirstTime: () => null } },
        expect: own,
      },
    ]);
  });

  it("chat activity: at least N messages in the last M minutes", () => {
    const now = T0 + 20 * MIN;
    const ago = (...mins: number[]) => ({ chatTimes: mins.map((m) => now - m * MIN) });
    const condition = { kind: "chatActivity", minMessages: 3, withinMinutes: 5 };
    check([
      { name: "3 in the last 5 minutes", condition, event: timer, now, state: ago(6, 4, 2, 1), expect: true },
      {
        name: "only 2 in the last 5 minutes",
        condition,
        event: timer,
        now,
        state: ago(6, 4, 1),
        expect: "Chat is too quiet: 2 messages in the last 5 minutes, needs 3.",
      },
      { name: "zero needed", condition: { ...condition, minMessages: 0 }, event: timer, now, expect: true },
    ]);
  });

  it("text match: case when asked, a phrase as a word, ? in a pattern, and a command's words", () => {
    const text = (mode: string, value: string, more: Record<string, unknown> = {}) => ({ kind: "text", mode, value, ...more });
    const command = ev("chat.command", { messageId: "m", user: plain, command: "so", args: ["@friend"], argsText: "@friend" });
    check([
      {
        name: "exact, case-sensitive",
        condition: text("exact", "hello", { caseSensitive: true }),
        event: chat(plain, "Hello"),
        expect: 'The text is not exactly "hello".',
      },
      { name: "whole word: a phrase", condition: text("word", "good game"), event: chat(plain, "a good game, folks"), expect: true },
      { name: "pattern with ?", condition: text("pattern", "h?llo"), event: chat(plain, "hallo"), expect: true },
      { name: "a command's words", condition: text("startsWith", "@", { field: "args" }), event: command, expect: true },
      {
        name: "a follow has no text",
        condition: text("contains", "x"),
        event: ev("twitch.follow", { user: plain }),
        expect: "This event has no text to check.",
      },
    ]);
  });

  it("field equals", () => {
    const sub = (isGift: boolean) => ev("twitch.sub", { user: plain, tier: 1, isGift });
    check([
      { name: "isGift is false", condition: { kind: "field", field: "isGift", equals: false }, event: sub(false), expect: true },
      { name: "isGift is true", condition: { kind: "field", field: "isGift", equals: false }, event: sub(true), expect: "isGift is true, not false." },
      { name: "missing field", condition: { kind: "field", field: "nope", equals: null }, event: sub(true), expect: "nope is missing, not null." },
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
