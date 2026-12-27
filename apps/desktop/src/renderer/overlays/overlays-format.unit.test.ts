import type { ChatPanelEntry, OverlayThemeSettings, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  botName,
  chatPreview,
  chosenWidget,
  leftOutWords,
  minutesToSeconds,
  numberRange,
  previewLook,
  shownAgo,
  spotWords,
  themeAccent,
  themeUsedToast,
  timeLeftWords,
  widgetName,
  widgetNames,
  widgetRoute,
  widgetRouteOf,
  withPatches,
} from "./overlays-format.js";

const line = (login: string, text: string, extra: Partial<ChatPanelEntry> = {}) => ({ user: { login }, text, ...extra }) as unknown as ChatPanelEntry;

describe("overlay screens' words and sums", () => {
  it("changes on their way show on top of what is saved, and one that fails takes only its own settings back", () => {
    const goal = { id: "goal", type: "goal", props: { label: "Nether fund", current: 35, counts: "donations" } } as unknown as PlayerWidget;
    const name = { n: 1, id: "goal", patch: { label: "Creeper fund" } };
    const off = { n: 2, id: "goal", patch: { counts: undefined } };
    expect(withPatches([goal], [name, off])[0]!.props).toEqual({ label: "Creeper fund", current: 35 });
    // The name was refused; a donation landed meanwhile.
    const moved = { ...goal, props: { ...goal.props, current: 40 } };
    expect(withPatches([moved], [off])[0]!.props).toEqual({ label: "Nether fund", current: 40 });
    expect(numberRange(3, 3600, true)).toBe("Type a whole number from 3 to 3,600.");
  });

  it("themes (S-O01): the accent in use, the preview look from the shared resolver, and the toast", () => {
    const settings: OverlayThemeSettings = { theme: "neon", tweaks: { neon: { accent: null, font: "rounded" }, cosy: { accent: "#123456", font: "theme" } } };
    expect(themeAccent(settings, "neon")).toBe("#39f3ff");
    expect(themeAccent(settings, "cosy")).toBe("#123456");
    expect(themeAccent(settings, "clean")).toBe("#ffffff");
    expect(previewLook(settings, [])).toEqual({ theme: "neon", accent: "#39f3ff", font: "rounded", own: null });
    expect(previewLook({ theme: "someone-elses", tweaks: {} }, [])).toEqual({ theme: "marquee", accent: "#ff5fa8", font: "theme", own: null });
    expect(themeUsedToast("cosy", null)).toEqual({ title: "Cosy is now your theme. It is live in OBS.", text: "Your layout and settings stay as they are." });
  });

  it("widgets (S-O03): names the streamer knows, routes, and the chat preview with what it left out", () => {
    const widgets = [
      { id: "fx", type: "animation-stage", props: { lane: "effects" } },
      { id: "goal", type: "goal", props: { label: "Nether fund" } },
      { id: "goal-2", type: "goal", props: { label: "Nether fund" } },
      { id: "chat", type: "chat", props: {} },
    ];
    expect([...widgetNames(widgets).values()]).toEqual(["Command and reward effects", "Goal: Nether fund", "Goal: Nether fund (2)", "Chat"]);
    // A counter is called by its name, never its id.
    expect(widgetName({ type: "counter", props: { counter: "deaths-7f2c" } })).toBe("Counter");
    expect(widgetName({ type: "counter", props: { counter: "deaths-7f2c", label: "Deaths" } })).toBe("Counter: Deaths");
    expect(widgetRouteOf(widgetRoute("goal 2"))).toEqual({ layout: null, id: "goal 2" });
    expect(widgetRouteOf(widgetRoute("goal 2", "brb"))).toEqual({ layout: "brb", id: "goal 2" });
    expect(widgetRouteOf(widgetRoute(null, "brb"))).toEqual({ layout: "brb", id: null });
    expect(widgetRouteOf("#widgets")).toEqual({ layout: null, id: null });
    expect(chosenWidget(widgets, "missing")?.id).toBe("chat");

    const preview = chatPreview(
      [
        line("alexplays", "hi"),
        line("nightbot", "Follow!"),
        line("mossy_owl", "!hype"),
        line("rook", "deleted", { deleted: true }),
        line("rook", "x"),
        line("deedee", "y"),
      ],
      { hideCommands: true, hiddenNames: ["NightBot"], maxLines: 2 },
    );
    expect(preview.shown.map((e) => e.text)).toEqual(["x", "y"]);
    expect(leftOutWords(preview)).toBe("2 messages were left out: 1 command (!hype) and 1 from nightbot.");
    expect(botName(" @StreamElements ")).toBe("streamelements");
    expect(botName("two words")).toBeNull();
  });

  it("chat highlight (S-O13): where its spot is and when it was shown", () => {
    const chat = { id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 540, layer: 0, visible: true, props: {} };
    const canvas = { width: 1920, height: 1080 };
    expect(spotWords({ x: 48, y: 230, width: 640, height: 240 }, [chat], canvas)).toBe("Top left, above Chat · 640 × 240 px. Move it changes it");
    expect(spotWords({ x: 48, y: 786, width: 640, height: 240 }, [], canvas)).toBe("Bottom left · 640 × 240 px. Move it changes it");
    expect([shownAgo(0, 30_000), shownAgo(0, 60_000), shownAgo(0, 180_000)]).toEqual(["shown just now", "shown 1 minute ago", "shown 3 minutes ago"]);
  });

  it("countdowns (S-O03): time left and minutes typed", () => {
    expect(timeLeftWords(270_000, 0)).toBe("4 minutes 30 seconds");
    expect(timeLeftWords(3_900_000, 0)).toBe("1 hour 5 minutes");
    expect(timeLeftWords(5, 10)).toBeNull();
    expect(minutesToSeconds("2.5", 3600)).toBe(150);
    expect(minutesToSeconds("90", 3600)).toBeNull();
  });
});
