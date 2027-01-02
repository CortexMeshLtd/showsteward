import type { ChatPanelEntry } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { comboEvent, putBackRow, overlayChatLine, recentChatEvents, startedWords, topRowsOf, type TopRow, whyRowStaysOut } from "./stream-widgets-format.js";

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
  it("a row's Undo puts back that row alone, between its neighbours, and keeps what was changed since", () => {
    const [cheerer, gifter, donation] = topRowsOf(undefined) as [TopRow, TopRow, TopRow];
    const order = ["top-cheerer", "top-gifter", "biggest-donation"];
    const kinds = (rows: readonly TopRow[]) => rows.map((r) => r.kind);
    // The other rows were given another label and another order meanwhile.
    const renamed = { ...cheerer, label: "Bit hero" };
    expect(putBackRow([renamed, donation], gifter, order)).toEqual([renamed, gifter, donation]);
    expect(kinds(putBackRow([donation, renamed], gifter, order))).toEqual(["biggest-donation", "top-cheerer", "top-gifter"]);
    expect(kinds(putBackRow([gifter], cheerer, order))).toEqual(["top-cheerer", "top-gifter"]);
    // Its kind is shown by another row by now, or there are three again: nothing is thrown out for it.
    expect(whyRowStaysOut([{ ...gifter, label: "Kindest" }], gifter)).toBe("Another row shows Top gifter now.");
    const donor: TopRow = { kind: "top-donor", label: "Top donor" };
    expect(whyRowStaysOut([cheerer, donation, donor], gifter)).toBe("There are three rows again, which is the most. Remove one first.");
    expect(whyRowStaysOut([cheerer, donation], gifter)).toBeNull();
  });

  it("says when the tops last started", () => {
    const now = new Date(2026, 11, 18, 21, 30).getTime();
    const hhmm = (at: number) => new Date(at).toTimeString().slice(0, 5);
    expect(startedWords(null, now, hhmm)).toBe("When you go live");
    expect(startedWords(new Date(2026, 11, 18, 19, 2).getTime(), now, hhmm)).toBe("When you go live. Last started today at 19:02");
    expect(startedWords(new Date(2026, 11, 17, 20, 0).getTime(), now, hhmm)).toBe("When you go live. Last started yesterday at 20:00");
    expect(startedWords(new Date(2026, 11, 3, 20, 0).getTime(), now, hhmm)).toBe("When you go live. Last started on 3 Dec at 20:00");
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
});
