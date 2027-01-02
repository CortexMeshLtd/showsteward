import type { AdSchedule, StreamStats } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { timeOfDay } from "../clock.js";
import { adMenuRows, adWarning, countdown } from "./stream-stats-format.js";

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

describe("Advertisements (D-14) and the ad warning (D-18)", () => {
  it("counts hours as well, and lists what Twitch says of ads", () => {
    expect([countdown(760_000), countdown(3_760_000)]).toEqual(["12:40", "1:02:40"]);
    const values = (over: Partial<AdSchedule>): string[] => adMenuRows(stats({ ads: ads(over) }), NOW).map((r) => `${r.label}: ${r.value}`);
    expect(values({})).toEqual(["Next ad: in 12:40", "Length: 1 min 30", "Pre-roll free for: 38 min", "Snoozes left: 2"]);
    expect(values({ snoozeCount: 0 }).at(-1)).toBe(`Snoozes left: None until ${timeOfDay(NOW + 20 * 60_000)}`);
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
