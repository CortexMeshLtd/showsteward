/** S-55 Mod view's words (decision record 64): the levels table, each mod's line, last used, the relay and the panic question. */
import { MOD_TICK_INFO, MOD_TICKS, ticksOfLevel, type ModEntry, type ModTick } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { customLine, devicesLine, givesPanic, lastUsedWords, levelTable, relayDown, RELAY_CHIP, RELAY_DOWN_WORDS, TICK_PHRASES } from "./modview-format.js";

const mod = (more: Partial<ModEntry> = {}): ModEntry => ({
  userId: "1001",
  login: "pixelwarden",
  name: "PixelWarden",
  on: true,
  level: "helper",
  ticks: [],
  panicAllowed: false,
  lastUsedAt: null,
  takenAwayAt: null,
  notAModSince: null,
  ...more,
});
const HELPER = ticksOfLevel("helper");
const TRUSTED = ticksOfLevel("trusted");
const at = (y: number, m: number, d: number, h = 12): number => new Date(y, m - 1, d, h).getTime();

describe("the ready-made levels table", () => {
  it("has every tick once, as the protocol says, with no empty area", () => {
    const table = levelTable();
    const rows = table.flatMap((area) => area.rows);
    expect(rows).toHaveLength(MOD_TICKS.length);
    expect(new Set(rows.map((r) => r.tick))).toEqual(new Set(MOD_TICKS));
    for (const row of rows)
      expect(row).toMatchObject({ label: MOD_TICK_INFO[row.tick].label, helper: MOD_TICK_INFO[row.tick].helper, trusted: MOD_TICK_INFO[row.tick].trusted });
    expect(table.every((area) => area.rows.length > 0)).toBe(true);
    expect(table[0]?.label).toBe("Chat");
  });
});

describe("a Custom mod's line", () => {
  it("names three, then counts the rest", () => {
    const dropped = HELPER.slice(0, 4);
    expect(customLine(HELPER.slice(4))).toBe(`Helper, without ${TICK_PHRASES[dropped[0]!]}, ${TICK_PHRASES[dropped[1]!]} and 2 more`);
    expect(customLine([...HELPER, "viewers.yourNotes"])).toBe("Helper, plus seeing your notes");
  });
});

describe("each mod's line and last used", () => {
  it("says when they last used it in plain words", () => {
    const now = at(2026, 12, 22);
    expect(lastUsedWords(at(2026, 1, 1), true, now)).toBe("Now");
    expect(lastUsedWords(null, false, now)).toBe("Never");
    expect(lastUsedWords(at(2026, 12, 22, 1), false, now)).toBe("Today");
    expect(lastUsedWords(at(2026, 12, 21, 23), false, now)).toBe("Yesterday");
    expect(lastUsedWords(at(2026, 12, 19), false, now)).toBe("3 days ago");
    expect(lastUsedWords(at(2026, 11, 2), false, now)).toBe("2 Nov");
    expect(lastUsedWords(at(2025, 11, 2), false, now)).toBe("2 Nov 2025");
  });
});

describe("a mod's devices", () => {
  it("are only that mod's own", () => {
    const device = (userId: string, check: string) => ({ userId, check, kind: "phone" as const, lastSeenAt: 1 });
    expect(devicesLine([device("1001", "K7QM-2XRA-9F3T"), device("1002", "AAAA-BBBB-CCCC")], "1002")).toBe("Device: AAAA-BBBB-CCCC (phone)");
  });
});

describe("the relay and Twitch", () => {
  it("shows the relay's state only while on, and the banner only when it can't be reached", () => {
    expect(RELAY_CHIP.off).toBeNull();
    expect(RELAY_CHIP.connected).toEqual({ tone: "good", label: "Relay connected" });
    expect(relayDown({ on: true, relay: "connected", relayWords: null })).toBeNull();
    expect(relayDown({ on: false, relay: "unreachable", relayWords: null })).toBeNull();
    expect(relayDown({ on: true, relay: "unreachable", relayWords: null })?.text).toBe(RELAY_DOWN_WORDS);
    // The Core's own words, when it sent some (lesson 51).
    expect(relayDown({ on: true, relay: "refused", relayWords: "The relay said this channel is not allowed." })?.text).toBe(
      "The relay said this channel is not allowed.",
    );
  });
});

describe("the panic question", () => {
  const trustedWithout = TRUSTED.filter((t) => t !== "live.panic") as ModTick[];

  it("is asked when a change first lets a mod press the panic button", () => {
    expect(givesPanic(mod(), { level: "trusted", ticks: [] })).toBe(true);
    expect(givesPanic(mod({ level: "custom", ticks: trustedWithout }), { level: "custom", ticks: [...trustedWithout, "live.panic"] })).toBe(true);
  });
});
