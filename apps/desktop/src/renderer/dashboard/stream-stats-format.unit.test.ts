import type { AdSchedule, StreamStats } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { timeOfDay } from "../clock.js";
import { compactAd, compactViewers } from "./compact-format.js";
import {
  adChip,
  adMenuRows,
  adWarning,
  countdown,
  runLabel,
  runLook,
  runQuestion,
  snoozeLook,
  SUB_POINTS_TIP,
  titleText,
  topStats,
} from "./stream-stats-format.js";

const NOW = Date.UTC(2026, 11, 19, 20, 0, 0);
const ads = (over: Partial<AdSchedule> = {}): AdSchedule => ({
  nextAdAt: NOW + 760_000,
  durationSeconds: 90,
  lastAdAt: null,
  prerollFreeUntil: NOW + 38 * 60_000,
  snoozeCount: 2,
  snoozeRefreshAt: NOW + 20 * 60_000,
  breakEndsAt: null,
  runAgainAt: null,
  ...over,
});
const stats = (over: Partial<StreamStats> = {}): StreamStats => ({
  signedIn: true,
  viewers: 128,
  followers: 4812,
  subs: { total: 96, points: 112 },
  subsWhy: null,
  category: "Minecraft",
  ads: ads(),
  adsWhy: null,
  ...over,
});

describe("the top bar's figures (D-01, D-03)", () => {
  it("shows viewers while live, then followers, subs and sub points with thousands separators, and leaves out what Twitch has not said", () => {
    expect(topStats(stats(), true).map((s) => `${s.value} ${s.label}`)).toEqual(["128 viewers", "4,812 followers", "96 subs", "112 sub points"]);
    expect(topStats(stats({ viewers: 1, followers: 1, subs: { total: 1, points: 1 } }), true).map((s) => s.label)).toEqual([
      "viewer",
      "follower",
      "sub",
      "sub point",
    ]);
    // D-01: sub points as V1 showed them, with what they are on hover; a Tier 3 sub counts 6.
    expect(topStats(stats({ subs: { total: 1200, points: 1500 } }), false).find((s) => s.key === "sub-points")).toEqual({
      key: "sub-points",
      value: "1,500",
      label: "sub points",
      title: SUB_POINTS_TIP,
    });
    expect(SUB_POINTS_TIP).toMatch(/Tier 1 sub counts 1, Tier 2 counts 2 and Tier 3 counts 6/);
    // Offline: no viewers. Not an Affiliate: no subs, and nothing said about it.
    expect(topStats(stats({ subs: null, subsWhy: "not-affiliate" }), false).map((s) => s.key)).toEqual(["followers"]);
    expect(topStats(stats({ followers: null, subs: null, subsWhy: "permission" }), true).map((s) => s.key)).toEqual(["viewers"]);
    expect(topStats(null, true)).toEqual([]);
    expect(topStats({ ...stats(), signedIn: false }, true)).toEqual([]);
    expect(compactViewers(stats(), true)).toMatchObject({ value: "128", label: "viewers" });
    expect(compactViewers(stats(), false)).toBeNull();
    expect(titleText("comedymonkey", "Minecraft")).toBe("comedymonkey · Minecraft");
    expect(titleText("comedymonkey", null)).toBe("comedymonkey");
  });

  it("counts down to the next ad, an ad break or nothing, and asks for the permission when it is missing", () => {
    expect(adChip(stats(), true, NOW)).toEqual({ kind: "next", words: "Next ad in", time: "12:40" });
    expect(adChip(stats({ ads: ads({ breakEndsAt: NOW + 70_000 }) }), true, NOW)).toMatchObject({ kind: "running", time: "1:10" });
    expect(adChip(stats({ ads: ads({ nextAdAt: null }) }), true, NOW)).toMatchObject({ kind: "none", words: "No ad scheduled" });
    expect(adChip(stats({ ads: null, adsWhy: "permission" }), true, NOW)).toMatchObject({ kind: "permission", words: "Ads" });
    // Offline, not an Affiliate, or not read: no chip at all.
    expect(adChip(stats(), false, NOW)).toBeNull();
    expect(adChip(stats({ ads: null, adsWhy: "not-affiliate" }), true, NOW)).toBeNull();
    expect(adChip(stats({ ads: null, adsWhy: "not-read" }), true, NOW)).toBeNull();
    expect(compactAd(stats(), true, NOW)).toEqual({ time: "12:40", label: "Next ad in 12:40" });
    expect(compactAd(stats({ ads: ads({ nextAdAt: null }) }), true, NOW)).toBeNull();
    expect([countdown(59_500), countdown(3_760_000)]).toEqual(["1:00", "1:02:40"]);
  });
});

describe("Advertisements (D-14) and the ad warning (D-18)", () => {
  it("lists D-14's rows, and says why Snooze or Run an ad now cannot be pressed", () => {
    expect(adMenuRows(stats(), NOW).map((r) => `${r.label}: ${r.value}`)).toEqual([
      "Next ad: in 12:40",
      "Length: 1 min 30",
      "Pre-roll free for: 38 min",
      "Snoozes left: 2",
    ]);
    const spent = stats({ ads: ads({ snoozeCount: 0, prerollFreeUntil: null }) });
    expect(
      adMenuRows(spent, NOW)
        .map((r) => r.value)
        .slice(2),
    ).toEqual(["0 min", `None until ${timeOfDay(NOW + 20 * 60_000)}`]);
    expect(snoozeLook(stats(), NOW)).toEqual({ enabled: true, why: null });
    expect(snoozeLook(spent, NOW)).toEqual({ enabled: false, why: `No snoozes left. Twitch gives you another at ${timeOfDay(NOW + 20 * 60_000)}.` });
    expect(snoozeLook(stats({ ads: ads({ nextAdAt: null }) }), NOW).why).toBe("Twitch has no ad scheduled to snooze.");
    expect(runLook(stats(), NOW)).toEqual({ enabled: true, why: null });
    expect(runLook(stats({ ads: ads({ runAgainAt: NOW + 8 * 60_000 }) }), NOW)).toEqual({
      enabled: false,
      why: `Twitch lets you run another ad at ${timeOfDay(NOW + 8 * 60_000)}.`,
    });
    expect([30, 60, 90, 120, 180].map(runLabel)).toEqual(["30 s", "1 min", "1 min 30", "2 min", "3 min"]);
    expect([runQuestion(90), runQuestion(120)]).toEqual(["Run a 90-second ad now?", "Run a 2-minute ad now?"]);
  });

  it("warns in the last minute before Twitch's ad, with Snooze while a snooze is left", () => {
    expect(adWarning(stats(), true, NOW)).toBeNull();
    const soon = stats({ ads: ads({ nextAdAt: NOW + 60_000 }) });
    expect(adWarning(soon, true, NOW)).toEqual({
      title: "An ad starts in 1 minute",
      text: "90 seconds, scheduled by Twitch.",
      canSnooze: true,
      key: NOW + 60_000,
    });
    expect(adWarning(soon, true, NOW + 50_000)?.title).toBe("An ad starts in 10 seconds");
    expect(adWarning(stats({ ads: ads({ nextAdAt: NOW + 30_000, snoozeCount: 0 }) }), true, NOW)?.canSnooze).toBe(false);
    expect(adWarning(soon, false, NOW)).toBeNull();
    expect(adWarning(stats({ ads: ads({ nextAdAt: NOW + 30_000, breakEndsAt: NOW + 60_000 }) }), true, NOW)).toBeNull();
  });
});
