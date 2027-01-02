import type { ChatHeld, ChatPanelEntry, ObsWindowState, StreamStats } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { applyChatLog, emptyChatLines } from "../chat/chat-format.js";
import { chipsThatFit, compactViewers, counterForm, latestChatLines, liveChip, obsChip, rowsHeight } from "./compact-format.js";

const line = (n: number, over: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key: `m:${n}`,
  messageIds: [String(n)],
  user: { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: [] },
  text: `line ${n}`,
  at: n * 1000,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
  ...over,
});

const held = (state: ChatHeld["state"]): ChatHeld => ({
  state,
  reason: { kind: "automod", category: "Swearing" },
  by: null,
  byYou: state === "denied",
  answering: null,
  tried: null,
  failure: null,
});

describe("the compact strip (D-03)", () => {
  it("says neither LIVE nor Offline while it isn't known, and never the last LIVE once the background service is gone", () => {
    const started = Date.UTC(2026, 11, 18, 19, 3, 0);
    expect(liveChip({ live: null, startedAt: null }, started, true)).toBeNull();
    expect(liveChip(null, started, true)).toBeNull();
    expect(liveChip({ live: true, startedAt: started }, started, false)).toBeNull();
  });

  it("calls OBS healthy only while it is, and shows no viewers Twitch hasn't said", () => {
    const obs = { status: "connected", available: true, warnings: [], problem: null } as unknown as ObsWindowState;
    expect(obsChip(obs, true)).toEqual({ tone: "good", label: "OBS: Healthy" });
    expect(obsChip({ ...obs, status: "waiting" }, true)).toEqual({ tone: "neutral", label: "OBS: Not found" });
    expect(obsChip(obs, false)).toEqual({ tone: "neutral", label: "OBS: Not known" });
    expect(compactViewers({ signedIn: true, viewers: null } as StreamStats, true)).toBeNull();
  });

  it("keeps the newest chat lines, oldest first, without held messages or hidden channels", () => {
    const lines = emptyChatLines();
    applyChatLog(lines, {
      replace: true,
      entries: [
        line(1),
        line(2),
        line(3, { held: held("held") }),
        line(4, { held: held("denied") }),
        line(5, { source: { id: "9", login: "pal", name: "Pal" } }),
        line(6, { held: held("allowed") }),
        line(7, { user: null, messageIds: [], notice: "Shared chat started." }),
      ],
    });
    const keys = (shown: readonly ChatPanelEntry[]): string[] => shown.map((e) => e.key);
    // Waiting for Allow or Deny, and the grey line a denied one leaves, are left out; an allowed one is an ordinary line.
    expect(keys(latestChatLines(lines, false))).toEqual(["m:1", "m:2", "m:5", "m:6", "m:7"]);
    expect(keys(latestChatLines(lines, true))).toEqual(["m:1", "m:2", "m:6", "m:7"]);
    expect(keys(latestChatLines(lines, false, 2))).toEqual(["m:6", "m:7"]);
    expect(latestChatLines(emptyChatLines(), false)).toEqual([]);
  });
});

describe("the compact strip gives chat the room first (UX-011)", () => {
  it("draws full rows while chat keeps three lines, and chips otherwise, without flicking between the two", () => {
    // Seven counters and a warning, drawn as rows: 7 × 28 + 6, the music row 32 + 6, the warning's row 34 + 6.
    expect(rowsHeight(7, true)).toBe(280);
    expect(rowsHeight(0, false)).toBe(38);
    // Rows give way as soon as chat would have fewer than three lines (slack below 0)…
    expect(counterForm("rows", -1, 0)).toBe("chips");
    expect(counterForm("rows", 0, 0)).toBe("rows");
    // …and come back only when they fit with 8 px to spare: 560 × 250 has chat 12 px over its three lines, far from the 246 the rows need more.
    expect(counterForm("chips", 12, 246)).toBe("chips");
    expect(counterForm("chips", 253, 246)).toBe("chips");
    expect(counterForm("chips", 254, 246)).toBe("rows");
  });

  it("shows as many counter chips as fit beside the music, then N more", () => {
    // 540 wide, the music's controls and room for a chip's − and + keep 150; chips of 90, 140, 120 and 100, 6 apart; "5 more" is 70.
    expect(chipsThatFit([90, 140, 120, 100], 540, 150, 70, 6)).toBe(2);
    // All four fit without "N more": 450 + 24 = 474, with 150 is 624; a wider row takes them all.
    expect(chipsThatFit([90, 140, 120, 100], 630, 150, 70, 6)).toBe(4);
    // The narrowest strip: one chip and "6 more"; none fit, all of them behind it.
    expect(chipsThatFit([90, 140, 120], 330, 150, 70, 6)).toBe(1);
    expect(chipsThatFit([200], 300, 150, 70, 6)).toBe(0);
    expect(chipsThatFit([], 300, 0, 70, 6)).toBe(0);
  });
});
