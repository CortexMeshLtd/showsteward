import { drawnProps, type AlertsList, type PlayerLayout, type PlayerWidget, type TwitchAuthState, type TwitchSlotState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { hypeAlertSummary, liveWidgetNeeds, sampleFor } from "./live-widgets-format.js";
import { previewState } from "./preview-format.js";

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
const widget = (id: string, type: string, props: Record<string, unknown> = {}): PlayerWidget => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 600,
  height: 400,
  layer: 1,
  visible: true,
  props,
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
    const list = (row: Record<string, unknown> | null) => ({ set: "marquee", alerts: row ? [{ type: "hype-train", ...row }] : [] }) as unknown as AlertsList;
    expect(hypeAlertSummary(list({ enabled: true, animation: { name: "Marquee · Hype Train" }, sound: { name: "Whistle" } }))).toBe(
      "Both on · Marquee · Hype Train · Whistle",
    );
    expect(hypeAlertSummary(list({ enabled: false, animation: null, sound: null }))).toBe("Off · Marquee · No animation · No sound");
    expect(hypeAlertSummary(list(null))).toBe("No Hype Train alert. Add it in Alerts.");
    expect(hypeAlertSummary(null)).toBe("Not known yet");
    // A set of their own is called by its name, never its id.
    const own = { set: "set-3f9a", alerts: [{ type: "hype-train", enabled: true, animation: { name: "Choo choo" }, sound: null }] } as unknown as AlertsList;
    expect(hypeAlertSummary(own, [{ id: "set-3f9a", name: "Creeper party" }])).toBe("Both on · Creeper party · Choo choo · No sound");
    expect(hypeAlertSummary(own)).toBe("Both on · Choo choo · No sound");
  });

  it("fills the whole-overlay preview with the mock-up's samples, timed from now, unless the widget already has one", () => {
    const now = Date.UTC(2026, 11, 18, 20, 0);
    const layout: PlayerLayout = {
      canvas: { width: 1920, height: 1080 },
      widgets: [widget("p", "poll"), widget("q", "prediction"), widget("h", "hype-train"), widget("own", "poll", { poll: { id: "mine" } })],
    };
    const byId = new Map(previewState(layout, "clean", 0, false, null, now).layout.widgets.map((x) => [x.id, drawnProps(x)]));
    expect(byId.get("p")?.poll).toMatchObject({ question: "Where do we build next?", phase: "live", endsAt: now + 72_000 });
    expect(byId.get("q")?.prediction).toMatchObject({ phase: "open", locksAt: now + 48_000 });
    expect(byId.get("h")?.train).toMatchObject({ level: 3, progress: 1240, goal: 2000, endsAt: now + 222_000 });
    expect(byId.get("own")?.poll).toEqual({ id: "mine" });
    expect(Object.keys(sampleFor("hype-train", now))).toEqual(["train"]);
  });
});
