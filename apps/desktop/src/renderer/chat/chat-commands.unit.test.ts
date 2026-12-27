import type { ChatPanelEntry, ChatUserDetails } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { ME_WORDS, parseDuration, parseSlash, SLASH_COMMANDS, slashSuggestions, startsWithMe } from "./chat-commands.js";
import { chatting, chattersSummary, messagesWords, modeChips, modesButton, peopleCount, slowWaitOptions, talkers, userTiles, watchers } from "./chat-people.js";

describe("slash commands (D-08)", () => {
  it("lists 23 commands, the mock-up's five first, and narrows them as a name is typed", () => {
    expect(SLASH_COMMANDS).toHaveLength(23);
    expect(slashSuggestions("/").map((c) => c.name)).toEqual(["timeout", "ban", "slow", "shoutout", "announce"]);
    expect(slashSuggestions("/un").map((c) => c.name)).toEqual(["untimeout", "unban", "uniquechat", "uniquechatoff", "unvip", "unmod"]);
    expect(slashSuggestions("/so").map((c) => c.name)).toEqual(["shoutout"]);
    expect(slashSuggestions("/ban mossy")).toEqual([]);
    expect(slashSuggestions("hello")).toEqual([]);
  });

  it("turns commands into moderation actions with Twitch's limits, and says plainly what is wrong", () => {
    expect(parseSlash("hello /ban")).toEqual({ kind: "message" });
    expect(parseSlash("/timeout @mossy_owl 1h no spoilers")).toEqual({
      kind: "action",
      confirm: false,
      params: { action: "timeout", user: { login: "mossy_owl" }, seconds: 3600, reason: "no spoilers" },
    });
    // Twitch's default timeout is 10 minutes; the words after the name are the reason.
    expect(parseSlash("/timeout mossy_owl spam")).toMatchObject({ params: { seconds: 600, reason: "spam" } });
    expect(parseSlash("/timeout mossy_owl 3w")).toEqual({ kind: "error", message: "A timeout lasts from 1 second to 2 weeks." });
    expect(JSON.stringify(parseSlash("/ban"))).toContain('"kind":"error","message":"Say who to ban. Type /ban user [reason].');
    expect(parseSlash("/warn mossy_owl")).toMatchObject({ kind: "error" });
    expect(parseSlash("/so Rookwood")).toMatchObject({ params: { action: "shoutout", user: { login: "Rookwood" } } });
    expect(parseSlash("/mod pixelwarden")).toMatchObject({ confirm: true, params: { action: "mod", on: true } });
    expect(parseSlash("/unvip rookwood")).toMatchObject({ params: { action: "vip", on: false } });
    expect(parseSlash("/clear")).toEqual({ kind: "action", confirm: true, params: { action: "clear" } });
    expect(parseSlash("/slow 10")).toMatchObject({ params: { action: "modes", modes: { slowSeconds: 10 } } });
    expect(parseSlash("/slow 2")).toMatchObject({ kind: "error" });
    expect(parseSlash("/followers 1w")).toMatchObject({ params: { modes: { followersMinutes: 10_080 } } });
    expect(parseSlash("/followers 30")).toMatchObject({ params: { modes: { followersMinutes: 30 } } });
    expect(parseSlash("/emoteonlyoff")).toMatchObject({ params: { modes: { emotesOnly: false } } });
    expect(parseSlash("/announce Raid in 5 minutes!")).toMatchObject({ params: { action: "announce", message: "Raid in 5 minutes!" } });
    expect(parseSlash("/help")).toEqual({ kind: "help" });
    expect(parseSlash("/dance")).toMatchObject({ kind: "error" });
    expect(JSON.stringify(parseSlash("/dance"))).toContain("/help");
    expect([parseDuration("90s"), parseDuration("10m"), parseDuration("2"), parseDuration("x")]).toEqual([90, 600, 2, null]);
  });
});

describe("chat modes, chatters and the user card", () => {
  const line = (id: string, login: string, at: number, extra: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
    key: `k${at}`,
    messageIds: [`m${at}`],
    user: { id, login, displayName: login, roles: [] },
    text: `hi ${at}`,
    at,
    fromShowSteward: false,
    typedInApp: false,
    status: "delivered",
    failure: null,
    deleted: false,
    test: false,
    display: null,
    ...extra,
  });

  it("UX-012 puts the modes that are on in the Chat modes button, and UX-106 writes counts with a thousands separator", () => {
    expect(modesButton(null)).toEqual({ full: "Chat modes", short: "Modes", title: "Chat modes: none on" });
    const on = modesButton({ slowSeconds: 10, followersMinutes: 10, subscribersOnly: false, emotesOnly: false, uniqueChat: false });
    expect(on).toEqual({ full: "Chat modes: Slow 10s, Followers", short: "Modes: 2 on", title: "Slow mode is on. Followers-only chat is on." });
    expect(peopleCount(1482)).toBe("1,482");
    expect(peopleCount(999)).toBe("999");
  });

  it("shows a chip per mode that is on, and splits chat into who talked and who only watches", () => {
    expect(modeChips({ slowSeconds: 10, followersMinutes: null, subscribersOnly: false, emotesOnly: true, uniqueChat: false }).map((c) => c.label)).toEqual([
      "Slow 10s",
      "Emotes only",
    ]);
    const lines = [
      line("1", "mossy_owl", 1),
      line("2", "alexplays", 2),
      line("1", "mossy_owl", 3),
      line("9", "comedymonkey", 4, { user: { id: "9", login: "comedymonkey", displayName: "comedymonkey", roles: ["broadcaster"] } }),
      line("5", "testviewer", 5, { test: true }),
    ];
    const talking = talkers(lines);
    expect(talking.map((t) => [t.login, t.messages, t.lastText])).toEqual([
      ["mossy_owl", 2, "hi 3"],
      ["alexplays", 1, "hi 2"],
    ]);
    const list = [
      { id: "1", login: "mossy_owl", displayName: "mossy_owl" },
      { id: "7", login: "teacup_dragon", displayName: "teacup_dragon" },
      { id: "9", login: "comedymonkey", displayName: "comedymonkey" },
      { id: "6", login: "quiet_harbour", displayName: "quiet_harbour" },
    ];
    expect(watchers(list, talking, "9").map((c) => c.login)).toEqual(["quiet_harbour", "teacup_dragon"]);
  });

  it("D-10: while live, who has talked this stream and their counts are Viewers'; otherwise the panel's lines, 'talked recently'", () => {
    const lines = [
      line("1", "mossy_owl", 1, { firstTime: true }),
      line("1", "mossy_owl", 2),
      // What happened in chat is not somebody talking.
      line("3", "rookwood", 3, { text: "", event: { kind: "follow", words: "followed" } }),
      line("2", "alexplays", 4, { user: { id: "2", login: "alexplays", displayName: "alexplays", roles: ["subscriber"] } }),
    ];
    const talking = talkers(lines);
    expect(talking.map((t) => [t.login, t.messages, t.firstTime])).toEqual([
      ["alexplays", 1, false],
      ["mossy_owl", 2, true],
    ]);

    // Live: Viewers' people, in its order and with its counts; the last line, roles and "new" only from lines still held.
    const talked = {
      live: true,
      total: 31,
      found: 3,
      people: [
        { id: "2", login: "alexplays", name: "alexplays", messages: 42 },
        { id: "8", login: "brightbyte", name: "brightbyte", messages: 12 },
        { id: "1", login: "mossy_owl", name: "mossy_owl", messages: 3 },
      ],
    };
    const live = chatting(talked, talking, "");
    expect(live).toMatchObject({ thisStream: true, total: 31, found: 3 });
    expect(live.rows.map((r) => [r.login, r.messages, r.lastText, r.roles, r.firstTime])).toEqual([
      ["alexplays", 42, "hi 4", ["subscriber"], false],
      ["brightbyte", 12, null, [], false],
      ["mossy_owl", 3, "hi 2", [], true],
    ]);
    expect(chattersSummary(143, false, live)).toBe(
      "143 people are in chat. 31 have talked this stream. Twitch's list includes lurkers and bots and runs a few minutes behind.",
    );
    // An answer for an older search is searched again.
    const narrowed = chatting(talked, talking, "@bright");
    expect([narrowed.found, narrowed.rows.map((r) => r.login)]).toEqual([1, ["brightbyte"]]);
    // Those Viewers has as talking are not watching.
    const list = [
      { id: "8", login: "brightbyte", displayName: "brightbyte" },
      { id: "6", login: "quiet_harbour", displayName: "quiet_harbour" },
    ];
    expect(watchers(list, live.rows, null).map((c) => c.login)).toEqual(["quiet_harbour"]);

    // Not live (or no answer yet): the panel's lines, with their own counts.
    for (const answer of [null, { live: false, total: 0, found: 0, people: [] }]) {
      const recent = chatting(answer, talking, "");
      expect(recent).toMatchObject({ thisStream: false, total: 2, found: 2 });
      expect(recent.rows.map((r) => [r.login, r.messages])).toEqual([
        ["alexplays", 1],
        ["mossy_owl", 2],
      ]);
      expect(chattersSummary(1, false, recent)).toBe(
        "1 person is in chat. 2 have talked recently. Twitch's list includes lurkers and bots and runs a few minutes behind.",
      );
    }
    expect(chattersSummary(null, true, { thisStream: true, total: 1 })).toBe(
      "Asking Twitch who is in chat… 1 has talked this stream. Twitch's list includes lurkers and bots and runs a few minutes behind.",
    );
    expect([messagesWords(1), messagesWords(1482)]).toEqual(["1 msg", "1,482 msgs"]);
  });

  it("words the card's tiles from what Twitch said, and 'Not known' for what it would not", () => {
    const now = Date.parse("2026-12-18T20:45:00Z");
    const user: ChatUserDetails = {
      id: "1",
      login: "mossy_owl",
      displayName: "mossy_owl",
      description: "",
      createdAt: Date.parse("2023-03-14T10:00:00Z"),
      broadcasterType: "",
      follow: { state: "following", since: now - 3 * 60_000 },
      subscription: { state: "not-subscribed" },
      role: "viewer",
      ban: { state: "not-banned" },
    };
    expect(userTiles(user, now)).toEqual([
      { label: "Account created", value: "3 years ago", note: "14 Mar 2023" },
      { label: "Following you", value: "3 minutes", note: "followed today" },
      { label: "Subscription", value: "Not subscribed", note: null },
      { label: "Role", value: "Viewer", note: "not banned" },
    ]);
    const unknown = userTiles(
      { ...user, follow: { state: "unknown" }, subscription: { state: "subscribed", tier: "1000", gift: true }, role: null, ban: { state: "unknown" } },
      now,
    );
    expect(unknown.map((t) => [t.value, t.note])).toEqual([
      ["3 years ago", "14 Mar 2023"],
      ["Not known", null],
      ["Tier 1", "a gift"],
      ["Not known", null],
    ]);
  });
});

describe("/me and slow mode's wait (gap fixes 2026-12-22)", () => {
  it("says plainly that /me can't be sent, and only for /me", () => {
    expect(parseSlash("/me waves")).toEqual({ kind: "error", message: ME_WORDS });
    expect(parseSlash("/ME")).toEqual({ kind: "error", message: ME_WORDS });
    expect([startsWithMe("/me waves"), startsWithMe("/me"), startsWithMe("/mentions"), startsWithMe("tell me")]).toEqual([true, true, false, false]);
  });

  it("offers Twitch's waits in plain words, with one Twitch reports that is not among them", () => {
    expect(slowWaitOptions(null).map((o) => o.label)).toEqual(["3 seconds", "5 seconds", "10 seconds", "20 seconds", "30 seconds", "1 minute", "2 minutes"]);
    expect(slowWaitOptions(45).map((o) => o.seconds)).toEqual([3, 5, 10, 20, 30, 45, 60, 120]);
  });
});
