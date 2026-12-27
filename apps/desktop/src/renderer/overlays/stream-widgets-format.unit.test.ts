import type { ChatPanelEntry, PlayerTheme, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  addRow,
  changeRowKind,
  comboEvent,
  moveRow,
  overlayChatLine,
  recentChatEvents,
  sampleEventToast,
  startAgainWords,
  startedWords,
  topRowsOf,
  widgetPreviewState,
} from "./stream-widgets-format.js";

const entry = (key: string, at: number, extra: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key,
  messageIds: [],
  user: { id: `id-${key}`, login: `viewer_${key}`, displayName: `Viewer_${key}`, roles: [] },
  text: "hello Kappa",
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

describe("the stream widgets' Studio pages (S-O12, S-O14, S-O15)", () => {
  it("Top of the stream's rows: the three by default, three at most, a kind's label follows it, and moving stays inside", () => {
    const rows = topRowsOf(undefined);
    expect(rows.map((r) => r.label)).toEqual(["Top cheerer", "Top gifter", "Biggest donation"]);
    expect(addRow(rows)).toEqual(rows);
    expect(topRowsOf([{ kind: "top-donor", label: " " }, { kind: "nonsense" }, null])).toEqual([{ kind: "top-donor", label: "Top donor" }]);
    const two = rows.slice(0, 2);
    expect(addRow(two)[2]).toEqual({ kind: "biggest-donation", label: "Biggest donation" });
    const renamed = [{ kind: "top-cheerer" as const, label: "Bit hero" }, rows[1]!];
    expect(changeRowKind(renamed, 0, "biggest-cheer")[0]).toEqual({ kind: "biggest-cheer", label: "Bit hero" });
    expect(changeRowKind(renamed, 1, "top-donor")[1]).toEqual({ kind: "top-donor", label: "Top donor" });
    expect(moveRow(rows, 2, -1).map((r) => r.kind)).toEqual(["top-cheerer", "biggest-donation", "top-gifter"]);
    expect(moveRow(rows, 0, -1)).toEqual(rows);
    expect(moveRow(rows, 2, 1)).toEqual(rows);
  });

  it("words: when the tops last started, and what Add a sample event says", () => {
    const now = new Date(2026, 11, 18, 21, 30).getTime();
    const hhmm = (at: number) => new Date(at).toTimeString().slice(0, 5);
    expect(startedWords(null, now, hhmm)).toBe("When you go live");
    expect(startedWords(new Date(2026, 11, 18, 19, 2).getTime(), now, hhmm)).toBe("When you go live. Last started today at 19:02");
    expect(startedWords(new Date(2026, 11, 17, 20, 0).getTime(), now, hhmm)).toBe("When you go live. Last started yesterday at 20:00");
    expect(startedWords(new Date(2026, 11, 3, 20, 0).getTime(), now, hhmm)).toBe("When you go live. Last started on 3 Dec at 20:00");
    expect(startAgainWords(1, "nobody yet")).toMatch(/^The row goes back to "nobody yet", on stream as well\./);
    expect(startAgainWords(2, "nobody yet")).toMatch(/^Both rows go back/);
    expect(startAgainWords(3, "nobody yet")).toMatch(/^All three rows go back/);
    expect(startAgainWords(0, "nobody yet")).not.toContain("row");
    expect(sampleEventToast(0, "top")).toBe("A sample sub added to the top of the preview");
    expect(sampleEventToast(7, "bottom")).toBe("A sample cheer added to the bottom of the preview");
  });

  it("the emote wall's preview: the real chat of the last minute (emotes as pictures, never ShowSteward's own or tests), and the combo", () => {
    const now = 1_000_000;
    const withEmote = entry("a", now - 5_000, {
      display: {
        color: "",
        isAction: false,
        reply: null,
        fragments: [
          { type: "text", text: "hi " },
          { type: "emote", id: "25", text: "Kappa", animated: false },
        ],
      },
    });
    expect(overlayChatLine(withEmote)?.fragments).toEqual([{ text: "hi " }, { emote: "25", text: "Kappa" }]);
    expect(overlayChatLine(entry("b", now, { fromShowSteward: true }))).toBeNull();
    expect(overlayChatLine(entry("c", now, { test: true }))).toBeNull();
    expect(overlayChatLine(entry("e", now, { event: { kind: "follow", words: "followed" } }))).toBeNull();
    expect(overlayChatLine(entry("d", now, { deleted: true }))).toBeNull();
    expect(overlayChatLine(entry("e", now))?.fragments).toEqual([{ text: "hello Kappa" }]);
    const events = recentChatEvents([entry("old", now - 61_000), withEmote, entry("seen", now - 1_000), entry("new", now - 1_000)], now, new Set(["seen"]));
    expect(events.map((e) => (e.payload as { id: string }).id)).toEqual(["a", "new"]);
    const combo = [0, 1, 2].map((i) => comboEvent(i, 1, now).payload as { userId: string; fragments: unknown[] });
    expect(new Set(combo.map((c) => c.userId)).size).toBe(3);
    expect(combo[0]!.fragments).toEqual([{ emote: "creepHug", text: "creepHug" }]);
  });

  it("the page's preview: just this widget, placed on its small canvas, in the theme's look, with what the Core fills in", () => {
    const widget = {
      id: "events",
      type: "event-list",
      x: 1320,
      y: 8,
      width: 600,
      height: 470,
      layer: 6,
      visible: false,
      locked: true,
      props: { count: 3 },
    } as PlayerWidget;
    const theme = { look: "neon" } as unknown as PlayerTheme;
    const state = widgetPreviewState(widget, theme, { events: [] });
    expect(state.layout.canvas).toEqual({ width: 1152, height: 648 });
    expect(state.layout.widgets).toEqual([
      {
        id: "events",
        type: "event-list",
        x: 552,
        y: 8,
        width: 600,
        height: 470,
        layer: 1,
        visible: true,
        props: { count: 3 },
        live: { events: [], look: "neon" },
      },
    ]);
    expect(state.theme).toBe(theme);
  });
});
