import type { AdSchedule, StreamStats } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { adsPanelLook, ASKING_FOR_ADS, streamFacts, titleShown } from "./stream-panels-format.js";

const NOW = Date.UTC(2026, 11, 22, 20, 0, 0);
const ads: AdSchedule = {
  nextAdAt: NOW + 760_000,
  durationSeconds: 90,
  lastAdAt: null,
  prerollFreeUntil: NOW + 38 * 60_000,
  snoozeCount: 2,
  snoozeRefreshAt: null,
  breakEndsAt: null,
  runAgainAt: null,
};
const stats = (over: Partial<StreamStats> = {}): StreamStats => ({
  signedIn: true,
  viewers: 1482,
  followers: 4812,
  subs: null,
  subsWhy: null,
  category: "Minecraft",
  ads,
  adsWhy: null,
  ...over,
});

describe("the Ads panel (D-24-panels)", () => {
  it("shows D-14's schedule only while live with Twitch's answer, and otherwise says why in one line or offers what fixes it", () => {
    expect(adsPanelLook(true, true, stats(), true)).toEqual({ kind: "schedule", stats: stats() });
    // Lesson 10: without the background service, nothing it said before.
    expect(adsPanelLook(false, true, stats(), true)).toEqual({ kind: "note", text: "Ads show here again once ShowSteward's background service is back." });
    expect(adsPanelLook(true, false, null, null)).toEqual({ kind: "signed-out" });
    expect(adsPanelLook(true, null, stats(), true)).toEqual({ kind: "note", text: ASKING_FOR_ADS });
    expect(adsPanelLook(true, true, null, true)).toEqual({ kind: "note", text: ASKING_FOR_ADS });
    // The permission is asked for even offline: it is what the streamer can fix now.
    expect(adsPanelLook(true, true, stats({ ads: null, adsWhy: "permission" }), false)).toEqual({ kind: "permission" });
    expect(adsPanelLook(true, true, stats({ ads: null, adsWhy: "not-affiliate" }), true)).toEqual({
      kind: "note",
      text: "Twitch runs ads only for Affiliates and Partners, so this channel has no ad schedule.",
    });
    for (const [live, why] of [
      [false, "offline"],
      [null, null],
      [true, "offline"],
    ] as const)
      expect(adsPanelLook(true, true, stats({ ads: null, adsWhy: why }), live)).toEqual({
        kind: "note",
        text: "Twitch's ad schedule shows here while you're live.",
      });
    expect(adsPanelLook(true, true, stats({ ads: null, adsWhy: "not-read" }), true)).toEqual({ kind: "note", text: ASKING_FOR_ADS });
  });
});

describe("the Stream info panel (D-24-panels)", () => {
  it("shows the category, then while live the viewers and how long it has run, and 'Offline' when it isn't", () => {
    const words = (facts: ReturnType<typeof streamFacts>): string[] => facts.map((f) => `${f.label}: ${f.value}`);
    expect(words(streamFacts("Minecraft", true, NOW - (60 + 42) * 60_000 - 7_000, 1482, NOW))).toEqual([
      "Category: Minecraft",
      "Viewers: 1,482",
      "Live for: 1:42:07",
    ]);
    // What Twitch has not said is left out, never 0.
    expect(words(streamFacts(null, true, null, null, NOW))).toEqual(["Category: None set"]);
    expect(words(streamFacts("Just Chatting", false, null, 12, NOW))).toEqual(["Category: Just Chatting", "Stream: Offline"]);
    expect(words(streamFacts("Just Chatting", null, null, 12, NOW))).toEqual(["Category: Just Chatting"]);
    expect([titleShown("Cosy survival | !commands"), titleShown("  "), titleShown(null)]).toEqual(["Cosy survival | !commands", null, null]);
  });
});
