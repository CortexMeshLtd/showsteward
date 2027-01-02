import { describe, expect, it } from "vitest";
import type { AnimationUsage, ChatCommandMessage, ThemeAlert } from "@showsteward/protocol";
import { rowsFor } from "./use-for-format.js";

const alert = (key: string, own: string, pick: string | null, more: Partial<ThemeAlert> = {}): ThemeAlert =>
  ({
    key,
    alert: key.split("/")[0],
    variation: key.includes("/") ? Number(key.split("/")[1]) : null,
    label: key,
    own,
    pick,
    pickGone: false,
    ...more,
  }) as ThemeAlert;
const command = (id: string, animation: string | null, reply: string): ChatCommandMessage =>
  ({ id, name: id, animation, reply, editable: true }) as unknown as ChatCommandMessage;
const usage = {
  uses: [],
  known: true,
  fits: [
    { where: "alert", id: "raid", name: "Raid", uses: ["own-raid"], fit: { blank: [], notShown: ["amount"] } },
    { where: "reward", id: "hydrate", name: "Hydrate", uses: ["hype"], fit: null },
    { where: "rule", id: "other", name: "Not about this one", uses: ["hype"], fit: null },
  ],
} as AnimationUsage;
const rows = rowsFor("burst", {
  usage,
  alerts: [
    alert("raid", "own-raid", null),
    alert("cheer", "own-cheer", "burst"),
    alert("cheer/7", "own-big", "gone", { pickGone: true }),
    alert("follow", "burst", null),
  ],
  commands: [command("hype", "burst", ""), command("mods", null, "Mods are…")],
  rewards: { rewards: [{ id: "t1", title: "Posture check", cost: 1, madeHere: false, paused: false, enabled: true, rule: null }], unavailable: null },
});
const row = (key: string) => rows.find((r) => r.key === key)!;

describe("Use this animation for", () => {
  it("lists what a theme's alerts, the commands and the rewards play now", () => {
    expect(rows.map((r) => r.key)).toEqual([
      "alert:raid",
      "alert:cheer",
      "alert:cheer/7",
      "alert:follow",
      "command:hype",
      "command:mods",
      "rule:hydrate",
      "twitch:t1",
    ]);
    expect(row("alert:cheer/7")).toMatchObject({ now: ["own-big"], target: { id: "cheer", variation: 1 } });
    expect(row("twitch:t1").outside).toBe(true);
    // A theme's own can't be taken off here: another has to be picked for the alert.
    expect(row("alert:follow").locked).not.toBeNull();
  });
});
