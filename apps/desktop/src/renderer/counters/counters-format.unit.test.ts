import { describe, expect, it } from "vitest";
import type { CounterView } from "@showsteward/protocol";
import { setClockStyle } from "../clock.js";
import {
  chatForms,
  counterRouteOf,
  lastText,
  panelLine,
  placeOf,
  readWhole,
  replyText,
  roleBadges,
  whereInLayouts,
  whereText,
  whoCanText,
} from "./counters-format.js";
import { studioRouteOf, studioTitle, STUDIO_SIDEBAR } from "../studio/studio-routes.js";

const at = new Date(2026, 11, 18, 21, 4).getTime();
const deaths: CounterView = {
  id: "deaths",
  name: "Deaths",
  label: "Deaths",
  value: 12,
  step: 1,
  min: 0,
  startAt: null,
  chat: { enabled: true, command: "deaths", changeBy: "moderators", askBy: "everyone", reply: "Deaths so far: {count}", waitSeconds: 5 },
  last: { kind: "add", delta: 1, to: 12, by: "PixelWarden", via: "chat", at },
  onStream: { position: "top-right", align: "center", fontSize: 96 },
  inCompact: true,
};

describe("counters words (S-27, S-28, D-27)", () => {
  it("says who changed a counter last, where it is and who may change it, as the mock-ups do", () => {
    setClockStyle("24h");
    expect(panelLine(deaths)).toEqual({ text: "Last: +1 by PixelWarden in chat, 21:04", offStream: false });
    expect(lastText({ kind: "subtract", delta: -3, to: 9, by: null, via: "hotkey", at })).toBe("Last: −3 from a hotkey, 21:04");
    expect(lastText({ kind: "set", delta: 8, to: 20, by: null, via: "window", at })).toBe("Last: Set to 20 by you, 21:04");
    expect(lastText({ kind: "reset", delta: -20, to: 0, by: null, via: "stream", at })).toBe("Last: Reset to 0 as the stream started, 21:04");
    expect(panelLine({ ...deaths, onStream: null })).toEqual({ text: "Not on stream", offStream: true });
    expect(whereText(deaths.onStream)).toBe('Top right of "ShowSteward Overlay", in every scene that has it.');
    // Decision 61: the layouts that have it, and where.
    expect(
      whereInLayouts(
        [
          { layout: "Gameplay", place: "top-right" },
          { layout: "Just Chatting", place: "top-left" },
        ],
        3,
      ),
    ).toBe("In 2 of your 3 overlay layouts: Gameplay, top right, and Just Chatting, top left.");
    expect(whereInLayouts([{ layout: "Main", place: "custom" }], 1)).toBe("In your overlay layout: Main, where you put it.");
    // The same place sums as the Core: a 538 × 226 box at top right of 1920 × 1080, and one moved by hand.
    expect(placeOf({ x: 1920 - 538 - 24, y: 24, width: 538, height: 226 }, { width: 1920, height: 1080 })).toBe("top-right");
    expect(placeOf({ x: 300, y: 24, width: 538, height: 226 }, { width: 1920, height: 1080 })).toBe("custom");
    expect(roleBadges("vips")).toEqual({ badges: ["vip", "mod"], words: null });
    expect(whoCanText("everyone")).toBe("Everyone");
    expect(chatForms("deaths", 1).map((f) => f.typed)).toEqual(["!deaths", "!deaths +", "!deaths -", "!deaths 20"]);
    expect(replyText("{label}: {count}, thanks {user} {{x}}", { count: 1250, user: "mossy_owl", label: "Deaths" })).toBe("Deaths: 1,250, thanks mossy_owl {x}");
    expect([readWhole(" 1,250 "), readWhole("−3"), readWhole("1.5"), readWhole("")]).toEqual([1250, -3, null, null]);
  });

  it("routes Studio › Counters and names the window after the counter", () => {
    expect(counterRouteOf("#counters")).toEqual({ page: "list" });
    expect(counterRouteOf("#counters/new")).toEqual({ page: "new" });
    expect(counterRouteOf("#counters/boss%20attempts")).toEqual({ page: "editor", id: "boss attempts" });
    expect(studioRouteOf("#counters/deaths")).toBe("counters");
    const lookups = { alertLabel: () => undefined, commandName: () => undefined, counterName: (id: string) => (id === "deaths" ? "Deaths" : undefined) };
    expect(studioTitle("#counters", lookups)).toBe("Studio · Counters");
    expect(studioTitle("#counters/deaths", lookups)).toBe("Studio · Counters · Deaths");
    expect(studioTitle("#counters/new", lookups)).toBe("Studio · Counters · New counter");
    const stream = STUDIO_SIDEBAR.find((g) => g.group === "Stream")?.entries.map((e) => e.label);
    expect(stream?.slice(stream.indexOf("Automation"), stream.indexOf("Queues") + 1)).toEqual(["Automation", "Counters", "Quotes", "Wheels", "Queues"]);
    // Decision record 58: the pages about running a stream are a group of their own.
    expect(STUDIO_SIDEBAR.find((g) => g.group === "Your show")?.entries.map((e) => e.label)).toEqual([
      "Running order",
      "Schedule",
      "Raid welcome",
      "Warnings",
      "Panic button",
      "Recaps",
    ]);
  });
});
