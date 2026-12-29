import type { AlertsList, TwitchAuthState, TwitchSlotState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { hypeAlertSummary, liveWidgetNeeds } from "./live-widgets-format.js";

const slot = (over: Partial<TwitchSlotState>): TwitchSlotState => ({
  slot: "broadcaster",
  status: "signed-in",
  account: null,
  signIn: null,
  reason: null,
  granted: [],
  missing: [],
  validatedAt: null,
  ...over,
});
const auth = (over: Partial<TwitchSlotState>): TwitchAuthState => ({
  available: true,
  unavailableReason: null,
  broadcaster: slot(over),
  bot: slot({ slot: "bot", status: "signed-out" }),
});
describe("the poll, prediction and hype train widget pages (S-O17, S-O18)", () => {
  it("asks for the right permission and shows the Affiliates banner only when Twitch says so", () => {
    // Nobody signed in: the settings show, with nothing asked yet.
    expect(liveWidgetNeeds("poll", null)).toEqual({ permission: true, affiliate: true });
    expect(liveWidgetNeeds("hype-train", auth({ status: "signed-out", granted: [] })).permission).toBe(true);
    expect(liveWidgetNeeds("poll", auth({ granted: ["polls"], broadcasterType: "affiliate" }))).toEqual({ permission: true, affiliate: true });
    expect(liveWidgetNeeds("prediction", auth({ granted: ["polls"], broadcasterType: "" }))).toEqual({ permission: true, affiliate: false });
    // Not known yet stays quiet.
    expect(liveWidgetNeeds("prediction", auth({ granted: [], broadcasterType: null }))).toEqual({ permission: false, affiliate: true });
    // The hype train needs the alerts permission, and any channel can have one.
    expect(liveWidgetNeeds("hype-train", auth({ granted: ["polls"], broadcasterType: "" }))).toEqual({ permission: false, affiliate: true });
    expect(liveWidgetNeeds("hype-train", auth({ granted: ["alerts"] })).permission).toBe(true);
  });

  it("sums up the Hype Train alert as the mock-up does", () => {
    const list = (row: Record<string, unknown> | null) => ({ alerts: row ? [{ type: "hype-train", ...row }] : [] }) as unknown as AlertsList;
    expect(hypeAlertSummary(list({ enabled: true, sound: { name: "Whistle" } }))).toBe("Both on · Whistle");
    expect(hypeAlertSummary(list({ enabled: false, sound: null }))).toBe("Off · No sound");
    expect(hypeAlertSummary(list(null))).toBe("No Hype Train alert. Add it in Alerts.");
    expect(hypeAlertSummary(null)).toBe("Not known yet");
  });
});
