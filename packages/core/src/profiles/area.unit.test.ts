/** The settings area "profiles": what it accepts, and a whole backup's profiles held as the live rules are (decision 67). */
import { PROFILES_DEFAULTS, profilesSettingsSchema } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { defineArea, type AreaDefinition } from "../settings/index.js";
import { profilesArea, profilesArriving } from "./area.js";

type Loose = Record<string, unknown>;

describe("the profiles area (S-02)", () => {
  it("starts with Main in use, and refuses two profiles of one name or a profile in use that isn't listed", () => {
    expect(profilesArea.parse(PROFILES_DEFAULTS)).toEqual({
      profiles: [{ id: "main", name: "Main", createdAt: 0 }],
      inUse: "main",
      stored: {},
      switching: null,
    });
    const two = { ...PROFILES_DEFAULTS, profiles: [...PROFILES_DEFAULTS.profiles, { id: "p-1", name: "MAIN", createdAt: 1 }] };
    expect(profilesSettingsSchema.safeParse(two).success).toBe(false);
    expect(profilesSettingsSchema.safeParse({ ...PROFILES_DEFAULTS, inUse: "gone" }).success).toBe(false);
    expect(profilesSettingsSchema.safeParse({ ...PROFILES_DEFAULTS, profiles: [] }).success).toBe(false);
  });

  it("holds the rules, running orders and widget looks of each stored profile as they arrive from a whole backup, and leaves the rest", () => {
    const held = (name: string): AreaDefinition<unknown> =>
      defineArea<Loose>({ name, version: 1, defaults: {}, parse: (d) => d as Loose, forExport: (v) => ({ ...v, held: true }) });
    const plain = defineArea<Loose>({ name: "hotkeys", version: 1, defaults: {}, parse: (d) => d as Loose, forExport: (v) => ({ ...v, held: true }) });
    const defs = new Map<string, AreaDefinition<unknown>>([
      ["rules", held("rules")],
      ["shows", held("shows")],
      ["hotkeys", plain],
      // Whole, with its versions: its own way in from a backup (decision 72).
      ["widget-looks", { ...held("widget-looks"), fromBackup: (v) => ({ ...(v as Loose), heldAsBackup: true }) }],
    ]);
    const value = {
      ...PROFILES_DEFAULTS,
      profiles: [...PROFILES_DEFAULTS.profiles, { id: "p-1", name: "Charity weekend", createdAt: 1 }],
      stored: {
        "p-1": {
          rules: { schemaVersion: 1, data: { rules: [] } },
          shows: { schemaVersion: 1, data: { shows: [] } },
          hotkeys: { schemaVersion: 1, data: { keys: [] } },
          "widget-looks": { schemaVersion: 1, data: { looks: [] } },
        },
      },
    };
    const out = profilesArriving(value, defs) as typeof value;
    expect(out.stored["p-1"]?.rules.data).toEqual({ rules: [], held: true });
    expect(out.stored["p-1"]?.shows.data).toEqual({ shows: [], held: true });
    expect(out.stored["p-1"]?.hotkeys.data).toEqual({ keys: [] });
    expect(out.stored["p-1"]?.["widget-looks"].data).toEqual({ looks: [], heldAsBackup: true });
    expect(out.profiles).toEqual(value.profiles);
  });

  it("leaves out a stored profile's rules, running orders or looks that can't be read here, so none comes to life unheld later", () => {
    const area = (name: string): AreaDefinition<unknown> =>
      defineArea<Loose>({
        name,
        version: 1,
        defaults: {},
        parse: (d) => {
          if ((d as Loose).broken) throw new Error("broken");
          return d as Loose;
        },
        forExport: (v) => ({ ...v, held: true }),
      });
    const defs = new Map(["rules", "shows", "hotkeys"].map((name) => [name, area(name)] as const));
    const value = {
      ...PROFILES_DEFAULTS,
      stored: {
        "p-1": {
          rules: { schemaVersion: 2, data: { newer: true } },
          shows: { schemaVersion: 1, data: { broken: true } },
          "widget-looks": { schemaVersion: 1, data: { looks: [] } },
          hotkeys: { schemaVersion: 2, data: { keys: [] } },
        },
      },
    };
    const out = profilesArriving(value, defs) as typeof value;
    expect(out.stored["p-1"]).toEqual({ hotkeys: { schemaVersion: 2, data: { keys: [] } } });
  });
});
