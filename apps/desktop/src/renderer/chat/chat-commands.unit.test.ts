import type { ChatPanelEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { parseDuration, parseSlash, startsWithMe } from "./chat-commands.js";
import { slowWaitOptions, talkers, watchers } from "./chat-people.js";

describe("slash commands (D-08)", () => {
  it.each([
    ["slowoff", { slowSeconds: null }],
    ["followersoff", { followersMinutes: null }],
    ["subscribersoff", { subscribersOnly: false }],
    ["emoteonlyoff", { emotesOnly: false }],
    ["uniquechatoff", { uniqueChat: false }],
  ])("/%s turns its mode off", (typed, modes) => {
    expect(parseSlash(`/${typed}`)).toMatchObject({ params: { modes } });
  });

  it("reads lengths of time in any unit, and a bare number in the command's own", () => {
    expect(parseSlash("/followers 1w")).toMatchObject({ params: { modes: { followersMinutes: 10_080 } } });
    expect(parseSlash("/followers 30")).toMatchObject({ params: { modes: { followersMinutes: 30 } } });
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

  it("counts neither the streamer nor a test line as talking, and the streamer not as watching", () => {
    const lines = [
      line("1", "mossy_owl", 1),
      line("9", "comedymonkey", 4, { user: { id: "9", login: "comedymonkey", displayName: "comedymonkey", roles: ["broadcaster"] } }),
      line("5", "testviewer", 5, { test: true }),
    ];
    const talking = talkers(lines);
    expect(talking.map((t) => t.login)).toEqual(["mossy_owl"]);
    const list = [
      { id: "1", login: "mossy_owl", displayName: "mossy_owl" },
      { id: "7", login: "teacup_dragon", displayName: "teacup_dragon" },
      { id: "9", login: "comedymonkey", displayName: "comedymonkey" },
    ];
    expect(watchers(list, talking, "9").map((c) => c.login)).toEqual(["teacup_dragon"]);
  });
});

describe("/me and slow mode's wait (gap fixes 2026-12-22)", () => {
  it("takes /ME for /me, and not a word that only starts with it", () => {
    expect([startsWithMe("/ME"), startsWithMe("/me"), startsWithMe("/mentions"), startsWithMe("tell me")]).toEqual([true, true, false, false]);
  });

  it("offers a wait Twitch reports that is not among its usual ones", () => {
    expect(slowWaitOptions(45).map((o) => o.seconds)).toEqual([3, 5, 10, 20, 30, 45, 60, 120]);
  });
});
