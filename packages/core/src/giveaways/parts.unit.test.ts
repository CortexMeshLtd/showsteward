/**
 * Giveaways' smaller parts (decision 68): where the draw's numbers come from, the CSV export (lesson 152), one minute and
 * one person in chat's lines, and reading the saved giveaways back with one that can't be read left out on its own.
 */
import { GIVEAWAY_CSV_COLUMNS, giveawayChatLine, newGiveaway, type GiveawayHistoryRow } from "@showsteward/protocol";
import { afterAll, describe, expect, it, vi } from "vitest";
import { parseGiveaways, type KeptRun } from "./area.js";
import { csvCell, giveawaysCsv } from "./csv.js";
import { CRYPTO_DRAW } from "./draw.js";

/** What node:crypto was asked for. It answers with each number it may, in turn, so every run of this file is the same. */
const crypto = vi.hoisted(() => ({ asked: [] as [min: number, max: number][] }));
// Unit test files share their workers: another may have loaded these modules with the real part, or its own stand-in.
vi.hoisted(() => vi.resetModules());
afterAll(() => vi.resetModules());
vi.mock("node:crypto", async (original) => ({
  ...(await original<object>()),
  randomInt: (min: number, max: number) => min + ((crypto.asked.push([min, max]) - 1) % (max - min)),
}));

describe("the fair draw", () => {
  it("draws with node:crypto, never Math.random: its number as it comes, so every place is as likely, and never one outside the draw", () => {
    const counts = [0, 0, 0, 0, 0];
    const guessable = vi.spyOn(Math, "random");
    try {
      for (let i = 0; i < 50; i++) counts[CRYPTO_DRAW.index(5)]!++;
      expect(guessable).not.toHaveBeenCalled();
    } finally {
      guessable.mockRestore();
    }
    // Each pick is one number from node:crypto, out of exactly the five there are, with nothing done to it that would favour a place.
    expect(crypto.asked).toEqual(Array.from({ length: 50 }, () => [0, 5]));
    expect(counts).toEqual([10, 10, 10, 10, 10]);
    expect(() => CRYPTO_DRAW.index(0)).toThrow("There is nobody to draw from.");
    expect(crypto.asked).toHaveLength(50);
  });
});

describe("the CSV", () => {
  const row = (prize: string, extra: Partial<GiveawayHistoryRow> = {}): GiveawayHistoryRow => ({
    run: "gr-abcdef1",
    giveaway: "gv-abcdef1",
    prize,
    at: Date.UTC(2026, 11, 22, 21, 4),
    entered: 2,
    kind: "entries",
    winners: [],
    redrawn: [],
    outcome: "done",
    givenBack: null,
    by: "You",
    entrantsKept: true,
    pretend: false,
    ...extra,
  });

  it("has the columns, a row for each entrant with who won, and defuses what a spreadsheet would run", () => {
    const runs: KeptRun[] = [
      {
        row: row('=HYPERLINK("x")', { winners: [{ id: "1", login: "mossy_owl", name: "mossy_owl" }] }),
        entrants: [
          { user: { id: "1", login: "mossy_owl", name: "mossy_owl" }, via: "command", at: 0 },
          { user: { id: "2", login: "evil", name: "@SUM(A1)" }, via: "reward", at: 0 },
        ],
      },
      { row: row("Kept long ago", { winners: [{ id: "3", login: "rook", name: "Rookwood" }], entrantsKept: false }), entrants: null },
      { row: row("Pretend", { pretend: true }), entrants: [] },
    ];
    const { text, rows } = giveawaysCsv(runs);
    expect(rows).toBe(3);
    expect(text.startsWith("\uFEFF")).toBe(true);
    const lines = text.slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toBe(GIVEAWAY_CSV_COLUMNS.map((c) => `"${c}"`).join(","));
    expect(lines[1]).toContain(`"'=HYPERLINK(""x"")","mossy_owl","1","Chat command","Yes"`);
    expect(lines[2]).toContain(`"'@SUM(A1)","2","Channel point reward","No"`);
    expect(lines[3]).toContain(`"Kept long ago","Rookwood","3","","Yes"`);
    expect(text).not.toContain("Pretend");
    expect([csvCell("+1"), csvCell("-1"), csvCell("\tx"), csvCell("ok")]).toEqual([`"'+1"`, `"'-1"`, `"'\tx"`, `"ok"`]);
  });
});

describe("chat lines", () => {
  const values = { prize: "a key", word: "!join", minutes: "", seconds: "", count: "3", how: "", winner: "mossy_owl" };

  it("says one minute and one person as one, in the ready-made lines and the streamer's own", () => {
    const one = { ...values, minutes: "1", count: "1" };
    expect(giveawayChatLine({}, "friendly", "opening", one)).toContain(" Closes in 1 minute. ");
    expect(giveawayChatLine({}, "friendly", "reminder", one)).toBe("1 has entered for a key. Type !join to join them: 1 minute left.");
    expect(giveawayChatLine({ reminder: "{count} people have entered. {minutes} minutes!" }, "plain", "reminder", one)).toBe("1 person has entered. 1 minute!");
    // Only straight after the number, and only when it is one.
    expect(giveawayChatLine({ reminder: "Minutes left: {minutes}. The minutes fly." }, "plain", "reminder", one)).toBe("Minutes left: 1. The minutes fly.");
    expect(giveawayChatLine({}, "friendly", "reminder", { ...values, minutes: "21" })).toBe(
      "3 have entered for a key. Type !join to join them: 21 minutes left.",
    );
  });
});

describe("the saved giveaways on disk", () => {
  it("leaves out only a giveaway that can't be read, and fills what is missing from a new one's", () => {
    const good = newGiveaway("gv-good001", "Good", "A prize");
    const read = parseGiveaways({
      saved: [good, { id: "gv-bad0001", name: "", prize: 5 }, { id: "not-an-id" }, { id: "gv-old0001", name: "Old", prize: "Old prize" }],
      settings: { modCommands: false },
    });
    expect(read.saved.map((g) => g.id)).toEqual(["gv-good001", "gv-old0001"]);
    expect(read.saved[1]).toMatchObject({ enter: newGiveaway("x").enter, winners: newGiveaway("x").winners });
    expect(read.settings).toEqual({ modCommands: false, neverEnter: [], sharedChat: false });
  });
});
