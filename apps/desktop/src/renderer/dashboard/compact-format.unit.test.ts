import type { ChatHeld, ChatPanelEntry, CounterView, ObsWindowState, StreamStats } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { applyChatLog, emptyChatLines } from "../chat/chat-format.js";
import {
  chipsThatFit,
  compactAd,
  compactCounters,
  compactViewers,
  counterForm,
  latestChatLines,
  liveChip,
  moreCounters,
  obsChip,
  rowsHeight,
  WARNING_CHIP,
  warningSentence,
} from "./compact-format.js";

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

const obs = (over: Partial<ObsWindowState>): ObsWindowState => ({
  status: "connected",
  problem: null,
  versionWarning: null,
  version: { obs: "33.0.3", webSocket: "5.7.6", rpc: 1 },
  connection: { port: 4455, passwordSource: "none", settingsFound: true, install: "standard" },
  nextAttemptAt: null,
  scenes: [],
  currentScene: null,
  readings: null,
  mics: [],
  warnings: [],
  available: true,
  unavailableReason: null,
  ...over,
});

describe("the compact strip (D-03)", () => {
  it("shows LIVE with the time since Twitch says the stream started, Offline when not live, and nothing while unknown", () => {
    const started = Date.UTC(2026, 11, 18, 19, 3, 0);
    expect(liveChip({ live: true, startedAt: started }, started + (1 * 3600 + 42 * 60 + 7) * 1000, true)).toEqual({
      live: true,
      time: "1:42:07",
      label: "Live for 1:42:07",
    });
    expect(liveChip({ live: true, startedAt: null }, started, true)).toEqual({ live: true, time: null, label: "Live" });
    expect(liveChip({ live: false, startedAt: null }, started, true)).toEqual({ live: false, label: "Offline" });
    expect(liveChip({ live: null, startedAt: null }, started, true)).toBeNull();
    expect(liveChip(null, started, true)).toBeNull();
    // The background service is gone: the last "live" is not shown as now.
    expect(liveChip({ live: true, startedAt: started }, started, false)).toBeNull();
  });

  it("colours the OBS chip as the OBS panel's chip and says its words", () => {
    expect(obsChip(obs({}), true)).toEqual({ tone: "good", label: "OBS: Healthy" });
    expect(obsChip(obs({ status: "waiting" }), true)).toEqual({ tone: "neutral", label: "OBS: Not found" });
    expect(obsChip(obs({ available: false }), true)).toEqual({ tone: "neutral", label: "OBS: Off" });
    expect(obsChip(null, true)).toEqual({ tone: "neutral", label: "OBS: Checking…" });
    expect(obsChip(obs({}), false)).toEqual({ tone: "neutral", label: "OBS: Not known" });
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

  it("lists the counters with Show in compact mode on, in their order", () => {
    const counter = (id: string, inCompact: boolean): CounterView => ({
      id,
      name: id,
      label: id,
      value: 0,
      step: 1,
      min: 0,
      startAt: null,
      chat: { enabled: false, command: id, changeBy: "moderators", askBy: "everyone", reply: "{count}", waitSeconds: 5 },
      last: null,
      onStream: null,
      inCompact,
    });
    expect(compactCounters([counter("deaths", true), counter("wins", false), counter("boss", true)]).map((c) => c.id)).toEqual(["deaths", "boss"]);
    expect(compactCounters(null)).toEqual([]);
  });

  it("shows viewers and the time to the next ad only while live, and leaves out what Twitch has not said", () => {
    const now = 1_000_000_000_000;
    const stats: StreamStats = {
      signedIn: true,
      viewers: 1280,
      followers: 4812,
      subs: null,
      subsWhy: null,
      category: null,
      ads: {
        nextAdAt: now + 760_000,
        lastAdAt: null,
        prerollFreeUntil: null,
        snoozeRefreshAt: null,
        breakEndsAt: null,
        runAgainAt: null,
        durationSeconds: 90,
        snoozeCount: 2,
      },
      adsWhy: null,
    };
    expect(compactViewers(stats, true)).toMatchObject({ value: "1,280", label: "viewers" });
    expect(compactAd(stats, true, now)).toEqual({ time: "12:40", label: "Next ad in 12:40" });
    // Offline, unknown or not offered: nothing, never a 0.
    expect(compactViewers(stats, false)).toBeNull();
    expect(compactAd(stats, false, now)).toBeNull();
    expect(compactViewers({ ...stats, viewers: null }, true)).toBeNull();
    expect(compactAd({ ...stats, ads: null, adsWhy: "not-affiliate" }, true, now)).toBeNull();
    expect(compactViewers(null, true)).toBeNull();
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
    expect(moreCounters(5)).toEqual({ label: "5 more", spoken: "5 more counters" });
    expect(moreCounters(1)).toEqual({ label: "1 more", spoken: "1 more counter" });
  });

  it("folds the warning into a chip with a few words, and its whole sentence for the tooltip", () => {
    expect(WARNING_CHIP["mic-muted"]).toBe("Mic muted");
    const look = { title: "Your microphone is muted in OBS", text: '"Mic/Aux" is in the scene on air but muted. Viewers can\'t hear you.' };
    expect(warningSentence(look, 0)).toBe('Your microphone is muted in OBS. "Mic/Aux" is in the scene on air but muted. Viewers can\'t hear you.');
    expect(warningSentence({ title: "Low disk space while recording", text: "" }, 2)).toBe("Low disk space while recording. And 2 more in the full dashboard.");
  });
});
