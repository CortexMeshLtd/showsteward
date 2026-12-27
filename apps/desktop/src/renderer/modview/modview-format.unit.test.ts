/** S-55 Mod view's words (decision record 64): the levels table, each mod's line, last used, the relay and the panic question. */
import { MOD_TICK_INFO, MOD_TICKS, ticksOfLevel, type ModEntry, type ModHere, type ModTick } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  customLine,
  devicesLine,
  givesPanic,
  hereLine,
  lastUsedWords,
  levelTable,
  modLine,
  modsInOrder,
  readAgainWords,
  relayDown,
  RELAY_CHIP,
  RELAY_DOWN_WORDS,
  shownLink,
  TICK_PHRASES,
  twitchProblem,
} from "./modview-format.js";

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
const here = (device: ModHere["device"]): ModHere => ({ userId: "1001", login: "pixelwarden", name: "PixelWarden", level: "helper", device, since: 1 });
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

  it("has a few words for every tick", () => {
    for (const tick of MOD_TICKS) expect(TICK_PHRASES[tick]).toBeTruthy();
  });
});

describe("a Custom mod's line", () => {
  it("names what differs from the nearer level", () => {
    expect(customLine([...HELPER, "wheels.change"])).toBe("Helper, plus changing wheels");
    expect(customLine(TRUSTED.filter((t) => t !== "live.panic"))).toBe("Trusted, without the panic button");
    expect(customLine(HELPER)).toBe("The same as Helper");
    expect(customLine([])).toBe("Nothing ticked");
  });

  it("names three, then counts the rest", () => {
    const dropped = HELPER.slice(0, 4);
    expect(customLine(HELPER.slice(4))).toBe(`Helper, without ${TICK_PHRASES[dropped[0]!]}, ${TICK_PHRASES[dropped[1]!]} and 2 more`);
    expect(customLine([...HELPER, "viewers.yourNotes"])).toBe("Helper, plus seeing your notes");
  });
});

describe("each mod's line and last used", () => {
  it("says where they are here now", () => {
    expect(hereLine([])).toBeNull();
    expect(hereLine([here("phone")])).toBe("Here now, on a phone");
    expect(hereLine([here("computer"), here("phone")])).toBe("Here now, on a phone and on a computer");
    expect(hereLine([here("showsteward")])).toBe("Here now, in ShowSteward");
  });

  it("puts gone before here, here before off, and off before custom", () => {
    expect(modLine(mod({ notAModSince: 5 }), [here("phone")])).toEqual({ text: "Not a mod on Twitch any more", here: false });
    expect(modLine(mod(), [here("phone")])).toEqual({ text: "Here now, on a phone", here: true });
    expect(modLine(mod({ on: false }), [here("phone")])).toEqual({ text: "Not chosen", here: false });
    expect(modLine(mod({ level: "custom", ticks: [...HELPER, "wheels.change"] }), [])).toEqual({ text: "Helper, plus changing wheels", here: false });
    expect(modLine(mod(), [])).toBeNull();
  });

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

  it("lists Twitch's mods first and those no longer mods last, counting only Twitch's", () => {
    const gone = mod({ userId: "1", name: "kettle_kat", notAModSince: 3 });
    const kept = mod({ userId: "2", name: "Rookwood" });
    expect(modsInOrder([gone, kept]).map((m) => m.name)).toEqual(["Rookwood", "kettle_kat"]);
    expect(readAgainWords([gone, kept])).toBe("Read again from Twitch: 1 mod");
    expect(readAgainWords([kept, kept])).toBe("Read again from Twitch: 2 mods");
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

  it("shows the address without https, and says why Twitch can't give the list", () => {
    expect(shownLink("https://showsteward.com/mods/comedymonkey")).toBe("showsteward.com/mods/comedymonkey");
    expect(twitchProblem("ok")).toBeNull();
    for (const t of ["signed-out", "missing-scope", "unreachable"] as const) expect(twitchProblem(t)).toMatch(/Twitch/);
  });
});

describe("the panic question", () => {
  const trustedWithout = TRUSTED.filter((t) => t !== "live.panic") as ModTick[];

  it("is asked when a change first lets a mod press the panic button", () => {
    expect(givesPanic(mod(), { level: "trusted", ticks: [] })).toBe(true);
    expect(givesPanic(mod({ level: "custom", ticks: trustedWithout }), { level: "custom", ticks: [...trustedWithout, "live.panic"] })).toBe(true);
  });

  it("is not asked when they could already, the streamer said yes before, or the change doesn't give it", () => {
    expect(givesPanic(mod({ level: "trusted" }), { level: "custom", ticks: TRUSTED })).toBe(false);
    expect(givesPanic(mod({ panicAllowed: true }), { level: "trusted", ticks: [] })).toBe(false);
    expect(givesPanic(mod(), { level: "custom", ticks: [...HELPER, "wheels.change"] })).toBe(false);
  });
});

describe("S-55's device ids, to compare with the mod's page (15-mod-view-security.md)", () => {
  it("lists one mod's devices newest first, and nothing with none", () => {
    const devices = [
      { userId: "1001", check: "K7QM-2XRA-9F3T", kind: "phone" as const, lastSeenAt: 1 },
      { userId: "1002", check: "AAAA-BBBB-CCCC", kind: "computer" as const, lastSeenAt: 3 },
      { userId: "1001", check: "2B8C-HM4Q-T0VW", kind: "showsteward" as const, lastSeenAt: 2 },
    ];
    expect(devicesLine(devices, "1001")).toBe("Devices: 2B8C-HM4Q-T0VW (ShowSteward), K7QM-2XRA-9F3T (phone)");
    expect(devicesLine(devices, "1002")).toBe("Device: AAAA-BBBB-CCCC (computer)");
    expect(devicesLine(devices, "1003")).toBeNull();
    expect(devicesLine(undefined, "1001")).toBeNull();
  });
});
